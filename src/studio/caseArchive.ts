import Ajv from "ajv";
import { Type as T } from "@sinclair/typebox";
import { strToU8, zipSync } from "fflate";
import {
  checkRequest,
  schemas,
  maxCallDepth,
  generationProof,
} from "../contracts";
import { readArchive } from "../loader";
import {
  checkBook,
  maxCases,
  maxCaseBytes,
  nameLimit,
  maxSteps,
  type TrialCase,
  type CaseData,
} from "./trialCases";

const object = <P extends Parameters<typeof T.Object>[0]>(props: P) =>
  T.Object(props, { additionalProperties: false });
const { id, version } = schemas.manifest.properties;
const mode = T.Union(
  ["random", "fixed", "low", "high"].map((v) => T.Literal(v)),
);
const position = T.Integer({ minimum: 1, maximum: 500_000_000 });
const blockAction = object({
  action: T.Literal("trial.block"),
  payload: object({
    reason: T.String({ minLength: 1, maxLength: 4000 }),
    probe: T.Union([
      object({ kind: T.Literal("advance") }),
      object({ kind: T.Literal("reroll"), target: id }),
      object({
        kind: T.Literal("choice"),
        target: id,
        row: id,
        table: T.Optional(id),
      }),
      object({
        kind: T.Literal("rank"),
        target: id,
        row: id,
        table: T.Optional(id),
        amount: T.Integer({ minimum: 0, maximum: 10000 }),
      }),
      object({ kind: T.Literal("redraw"), target: id, table: id }),
      object({ kind: T.Literal("swap"), target: id, table: id, row: id }),
    ]),
  }),
});
const step = object({
  node: id,
  table: T.Optional(id),
  mode,
  path: T.Array(id, { maxItems: 120 }),
  callPath: T.Optional(
    T.Array(
      T.String({
        pattern:
          "^[a-zA-Z][a-zA-Z0-9_.-]{0,79}:[0-9]{1,3}:(input|choice|pool|call):[a-zA-Z][a-zA-Z0-9_.-]{0,79}$",
      }),
      { minItems: 1, maxItems: maxCallDepth },
    ),
  ),
  generated: T.Optional(
    T.Array(generationProof, { minItems: 1, maxItems: 120 }),
  ),
  hand: T.Optional(
    object({
      round: T.Integer({ minimum: 1, maximum: 120 * 21 }),
      rows: T.Array(id, { maxItems: 120 }),
      weighted: T.Optional(T.Literal(true)),
    }),
  ),
  action: object({
    action: T.String(),
    payload: T.Object({}, { additionalProperties: true }),
  }),
  draws: T.Array(object({ sides: position, face: position }), {
    maxItems: 12000,
  }),
  groups: T.Array(
    object({
      id,
      target: id,
      record: T.Optional(id),
      pair: T.Optional(
        T.Array(T.Union([id, T.Null()]), { minItems: 2, maxItems: 2 }),
      ),
      count: T.Integer({ minimum: 0, maximum: 100 }),
    }),
    { maxItems: 120 },
  ),
});
const trace = object({
  steps: T.Array(step, { minItems: 1, maxItems: maxSteps }),
  mode,
  pending: T.String({ maxLength: 1_000_000 }),
  node: id,
  finished: T.Boolean(),
  expected: T.Array(
    object({
      key: T.String({
        pattern: "^(value|pool):[a-zA-Z][a-zA-Z0-9_.:-]*$",
        maxLength: 200,
      }),
      label: T.String({ minLength: 1, maxLength: 2100 }),
      value: T.Union([T.Integer(), T.String({ maxLength: 100000 })]),
    }),
    { maxItems: 100000 },
  ),
});
const schema = object({
  format: T.Union([T.Literal("tcw.trials/1"), T.Literal("tcw.trials/2")]),
  modId: id,
  cases: T.Array(
    object({
      name: T.String({ minLength: 1, maxLength: nameLimit }),
      lock: object({
        id,
        version,
        digest: T.String({ pattern: "^[0-9a-f]{64}$" }),
      }),
      saved: T.Integer({ minimum: 0, maximum: 8_640_000_000_000_000 }),
      recording: trace,
    }),
    { minItems: 1, maxItems: maxCases },
  ),
});
type Archive = {
  format: "tcw.trials/1" | "tcw.trials/2";
  modId: string;
  cases: CaseData[];
};
function archiveFormat(cases: CaseData[]) {
  return cases.some((c) =>
    c.recording.steps.some((s) => s.action.action === "trial.block"),
  )
    ? "tcw.trials/2"
    : "tcw.trials/1";
}
const validator = new Ajv({ ownProperties: true });
const valid = validator.compile<Archive>(schema);
const validId = validator.compile<string>(id);
const validBlock = validator.compile(blockAction);
const invalid = "案例文件内容无效，请使用 Studio 单独导出的 .trpgtests 文件。";
function validate(data: unknown, modId: string) {
  if (!valid(data) || archiveFormat(data.cases) !== data.format)
    throw Error(invalid);
  // The package identifier can be edited within one local project. Bind this
  // export to the current package without rewriting the original observations.
  if (data.modId !== modId)
    throw Error("案例属于另一个规则包。请先打开原工程或导入它的工程备份。");
  for (const c of data.cases) {
    if (
      !c.name.trim() ||
      new Set(c.recording.expected.map((e) => e.key)).size !==
        c.recording.expected.length
    )
      throw Error(invalid);
    for (const step of c.recording.steps) {
      if (step.action.action === "trial.block") {
        if (
          !validBlock(step.action) ||
          step.draws.length ||
          step.groups.length ||
          step.path.length ||
          step.table !== undefined ||
          step.generated ||
          step.hand
        )
          throw Error(invalid);
        continue;
      }
      // Use the same payload schema as the player. Imported steps are never
      // dispatched during import and cannot perform formal-character edits.
      if (
        (step.action.action === "choice.generate") !==
          (step.generated !== undefined) ||
        step.action.action === "edit.jump" ||
        step.action.action.startsWith("growth.") ||
        !checkRequest({
          ...step.action,
          draftId: "trial",
          actionId: "test",
          expectedRevision: 0,
        }) ||
        step.draws.some((v) => v.face > v.sides)
      )
        throw Error(invalid);
    }
  }
  return data.cases;
}
export function packCases(items: TrialCase[], modId: string) {
  checkBook(items);
  if (!items.length) throw Error("请先保存一个案例。");
  const body = JSON.stringify({
    format: archiveFormat(items),
    modId,
    cases: items.map(({ name, saved, lock, recording }) => ({
      name,
      saved,
      lock,
      recording,
    })),
  });
  validate(JSON.parse(body), modId);
  return zipSync({ "trials.json": strToU8(body) });
}
// A draft under repair may not compile, or its package ID may have been
// temporarily cleared. Keep all original locks. Use a known package ID for
// the envelope only and tell the author which project can open the file.
export function packSavedCases(items: TrialCase[], draftId?: string) {
  if (!items.length) throw Error("请先保存一个案例。");
  if (validId(draftId))
    return {
      bytes: packCases(items, draftId),
      modId: draftId,
      fallback: false,
    };
  const modId = items.reduce((a, b) => (a.saved > b.saved ? a : b)).lock.id;
  return { bytes: packCases(items, modId), modId, fallback: true };
}
export function unpackCases(bytes: Uint8Array, modId: string) {
  let data: unknown;
  try {
    const files = readArchive(bytes);
    const raw = files["trials.json"];
    if (!raw || Object.keys(files).length !== 1 || raw.length > maxCaseBytes)
      throw Error(invalid);
    data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  } catch {
    throw Error(invalid);
  }
  return validate(data, modId);
}
