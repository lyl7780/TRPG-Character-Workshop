import Ajv from "ajv";
import {
  rulesSchema,
  schemas,
  tableSchema,
  specVersions,
  usesTables,
} from "../contracts";
import { readArchive } from "../loader";
import { schemaProblem } from "../schemaProblem";
import { checkCanvas, type CanvasMeta } from "./canvasMeta";

// An unfinished project may have empty labels and temporarily invalid formulas.
// Keep structural checks, typed node/port definitions and archive paths intact.
const shape = JSON.parse(JSON.stringify(schemas));
shape.manifest.properties.id = { type: "string", maxLength: 100 };
shape.manifest.properties.version = { type: "string", maxLength: 64 };
shape.rules.properties.roll.properties.expression = {
  type: "string",
  maxLength: 64,
};
shape.rules.properties.extraRolls.items.properties.expression =
  shape.rules.properties.roll.properties.expression;
shape.pages.items.properties.components.minItems = 0;
shape.pages.minItems = 0;
shape.model.properties.fields.minItems = 0;
shape.flows.properties.nodes.minItems = 0;
for (const branch of shape.flows.properties.nodes.items.anyOf) {
  const out = branch.properties.out;
  if (out)
    for (const [key, value] of Object.entries(out.properties))
      if (out.required?.includes(key))
        out.properties[key] = { anyOf: [value, { const: "" }] };
}
shape.pdf.properties.bindings.minItems = 0;
const draftValidator = (parts: typeof shape) =>
  new Ajv({ ownProperties: true }).compile(
    JSON.parse(
      JSON.stringify(
        {
          type: "object",
          properties: parts,
          required: Object.keys(parts),
          additionalProperties: false,
        },
        (key, v) => (key === "minLength" ? undefined : v),
      ),
    ),
  );
// Keep an unfinished selection editable across autosave, undo and backup.
// The published rules schema and growthProblem still require a valid budget,
// positive costs and at least one active target.
const draftRules = JSON.parse(JSON.stringify(rulesSchema));
for (const rules of [shape.rules, draftRules]) {
  const plan = rules.properties.growth.properties;
  plan.targets.minItems = 0;
  plan.budget.minimum = 0;
  plan.targets.items.properties.cost.minimum = 0;
  plan.targets.items.properties.limit.minimum = 0;
}
export const validDraft = draftValidator(shape);
export const validCurrentDraft = draftValidator({
  ...shape,
  tables: tableSchema,
  rules: draftRules,
});

export class ProjectFileProblem extends Error {
  constructor(
    reason: string,
    readonly suggestion: string,
    readonly location = "",
  ) {
    super(reason);
  }
}
export type DraftFixes = string[];
type Obj = Record<string, unknown>;
function object(v: unknown): v is Obj {
  return !!v && typeof v === "object" && !Array.isArray(v);
}
function each(list: unknown, visit: (item: Obj, i: number) => void) {
  if (Array.isArray(list) && list.length <= 500)
    list.forEach((item, i) => {
      if (object(item)) visit(item, i);
    });
}
// Operate only on freshly parsed project data. Never walk arbitrary keys:
// matching flag names in a data row's custom values can be real booleans.
function omitDisabled(def: unknown, fixes: DraftFixes) {
  if (!object(def)) return;
  function omit(item: Obj, at: string, ...keys: string[]) {
    for (const key of keys) {
      if (item[key] !== false) continue;
      delete item[key];
      fixes.push("/def/" + at + "/" + key);
    }
  }
  each(def.pages, (page, i) =>
    each(page.components, (c, j) => {
      if (c.type === "input")
        omit(c, "pages/" + i + "/components/" + j, "wide");
    }),
  );
  if (object(def.model) && object(def.model.sheet))
    each(def.model.sheet.sections, (s, i) => {
      const path = "model/sheet/sections/" + i;
      omit(s, path, "wide", "hideEmpty", "details");
      each(s.items, (entry, j) => {
        if (entry.kind === "record" || entry.kind === "table")
          omit(entry, path + "/items/" + j, "signed");
      });
    });
  if (object(def.tables))
    each(def.tables.collections, (tab, i) => {
      const path = "tables/collections/" + i;
      omit(tab, path, "noAllocation");
      each(tab.rows, (row, j) => omit(row, path + "/rows/" + j, "archived"));
    });
}
const exportAgain = "请从原工程重新备份，保留完整的 .trpgproject 文件。";
export function projectArchive(data: Uint8Array, fixes?: DraftFixes) {
  const files = readArchive(data);
  if (!files["project.json"]) {
    if (files["manifest.json"])
      throw new ProjectFileProblem(
        "选中的文件含有 MOD 清单",
        "请使用原始 .trpgmod 规则包导入。",
        "manifest.json",
      );
    throw new ProjectFileProblem(
      "工程中缺少 project.json",
      exportAgain,
      "project.json",
    );
  }
  let input;
  try {
    input = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(files["project.json"]),
    );
  } catch {
    throw new ProjectFileProblem(
      "工程定义无法读取",
      "请使用 UTF-8 编码的有效 JSON，或从原工程重新备份。",
      "project.json",
    );
  }
  const current = input?.format === "tcw.project/2";
  if (!current && input?.format !== "tcw.project/1")
    throw new ProjectFileProblem(
      "无法识别工程格式",
      "支持 tcw.project/1 和 tcw.project/2。请核对来源，或使用创建此文件的工坊版本。",
      "project.json#/format",
    );
  const version = input.def?.manifest?.specVersion;
  if (typeof version === "string" && !specVersions.some((v) => v === version))
    throw new ProjectFileProblem(
      "无法识别此工程的规约版本",
      "本版最高支持 " +
        specVersions.at(-1) +
        "。请使用与工程匹配的工坊版本打开。",
      "project.json#/def/manifest/specVersion",
    );
  const mismatch = () =>
    new ProjectFileProblem(
      "工程格式与规约版本不匹配",
      "规约 0.2.4 起使用带自定义数据表的第二版工程格式。请从原工程重新备份。",
      "project.json#/def/manifest/specVersion",
    );
  if (typeof version === "string" && current !== usesTables(version))
    throw mismatch();
  const valid = current ? validCurrentDraft : validDraft;
  if (!valid(input.def)) {
    if (fixes) omitDisabled(input.def, fixes);
    if (!fixes || !fixes.length || !valid(input.def))
      throw schemaProblem(valid, input.def, "project.json", "/def");
  }
  if (!current && input.def.tables.collections) throw mismatch();
  const noPdf = input.def.pdf.mode === "none";
  const template = noPdf ? new Uint8Array() : files["template.pdf"];
  if (!template)
    throw new ProjectFileProblem(
      "工程声明了可填 PDF，但缺少模板",
      exportAgain,
      "template.pdf",
    );
  if (!noPdf && new TextDecoder().decode(template.slice(0, 5)) !== "%PDF-")
    throw new ProjectFileProblem(
      "工程中的模板缺少有效的 PDF 文件头",
      "请在原工程更换 PDF 模板并重新备份。",
      "template.pdf",
    );
  let canvas: CanvasMeta | undefined;
  if (files["canvas.json"]) {
    try {
      const raw = new TextDecoder("utf-8", { fatal: true }).decode(
        files["canvas.json"],
      );
      canvas = checkCanvas(JSON.parse(raw), input.def.flows.nodes);
    } catch (e) {
      throw new ProjectFileProblem(
        "无法保留流程分组与备注",
        (e instanceof Error && !(e instanceof SyntaxError)
          ? e.message + "。"
          : "") + exportAgain,
        "canvas.json",
      );
    }
  }
  const extra = Object.keys(files).find(
    (name) =>
      name !== "project.json" &&
      name !== "canvas.json" &&
      (noPdf || name !== "template.pdf"),
  );
  if (extra)
    throw new ProjectFileProblem(
      "工程包含编辑器无法保留的额外文件",
      exportAgain,
      extra,
    );
  return { current, input, template, canvas };
}
