import { it, expect } from "vitest";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import {
  survey,
  carving,
  learning,
  twin,
  letters,
  scenarios,
} from "../examples/cases/matrix";
import {
  addBlockCheck,
  act,
  newTrial,
  recordTrial,
  replaySteps,
  fixedFaces,
  type Trial,
} from "../src/studio/trial";
import { inspectProbe, probeGroups, proposal } from "../src/studio/blockChecks";
import {
  caseReport,
  blockSteps,
  capture,
  mergeCases,
  playCase,
  verdict,
  playSuite,
  classify,
  type Verdict,
} from "../src/studio/trialCases";
import {
  unpackCases,
  packCases,
  packSavedCases,
} from "../src/studio/caseArchive";
import { packProject, unpackProject, compile } from "../src/studio/project";
import { bill } from "../src/pricing";
import { checkRequest } from "../src/contracts";
import { selection } from "../src/data";

const signal = () => new AbortController().signal;
const envelope = (bytes: Uint8Array) =>
  JSON.parse(strFromU8(unzipSync(bytes)["trials.json"]));
const archive = (o: unknown) =>
  zipSync({ "trials.json": strToU8(JSON.stringify(o)) });
it.each(scenarios.map((f) => [f.name, f] as const))(
  "%s · a real positive route, an expected refusal and a revision that allows it",
  async (_name, make) => {
    const { project, mod, cases, stop, revised } = await make();
    const restored = (await compile(unpackProject(packProject(project)))).mod;
    expect(restored.lock).toEqual(mod.lock);
    const packed = packCases(cases, mod.lock.id);
    expect(envelope(packed).format).toBe("tcw.trials/2");
    const items = mergeCases([], unpackCases(packed, mod.lock.id)).items;
    expect(items.map((c) => c.name)).toEqual(cases.map((c) => c.name));
    const passed: Verdict[] = [];
    await playSuite(restored, items, signal(), (_, v) => {
      passed.push(v);
    });
    expect(passed.map(classify)).toEqual(items.map(() => "一致"));
    const changed = await playCase(revised, items[stop], signal());
    expect(changed.issue).toMatch(/预期拦截.*已允许/);
    expect(changed.trial.steps).toHaveLength(
      blockSteps(items[stop])[0].number - 1,
    );
    expect(changed.differences).toEqual([]);
    expect(
      changed.trial.steps.every((s) => s.action.action !== "trial.block"),
    ).toBe(true);
    const prefix = structuredClone(items[stop]);
    prefix.recording.steps = prefix.recording.steps.slice(
      0,
      blockSteps(prefix)[0].number - 1,
    );
    prefix.recording.node = changed.trial.draft.node;
    prefix.recording.finished = false;
    const before = await playCase(revised, prefix, signal());
    expect(before.issue).toBe("");
    expect(changed.trial.draft.revision).toBe(before.trial.draft.revision);
    expect(changed.trial.draft.snapshot).toEqual(before.trial.draft.snapshot);
    expect(changed.trace).toEqual(before.trace);
  },
);
it("a refusal can be the first step, stays separate from the player protocol and does not invent coverage", async () => {
  const { mod } = await carving();
  const t: Trial = { ...newTrial(mod), mode: "fixed", pending: "7  8" };
  const snapshot = structuredClone(t);
  const blocked = addBlockCheck(mod, t, { kind: "advance" });
  expect(t).toEqual(snapshot);
  expect(blocked.draft).toBe(t.draft);
  const c = capture(mod, blocked, "姓名必填");
  const review = await playCase(mod, c, signal());
  const iterator = replaySteps(mod, recordTrial(mod, t));
  const initial = iterator.next();
  if (!initial.done) throw Error("意外的步骤");
  expect(review.trace).toEqual(initial.value.trace);
  expect(review.trial.pending).toBe(t.pending);
  expect(review.trial.draft.revision).toEqual(t.draft.revision);
  expect(
    checkRequest({
      ...c.recording.steps[0].action,
      draftId: "p",
      actionId: "a",
      expectedRevision: 0,
    }),
  ).toBe(false);
  expect(fixedFaces(review.trial.steps)).toEqual(fixedFaces([]));
  const filled = act(
    mod,
    review.trial,
    { action: "input.set", payload: { target: "name", value: "溪" } },
    () => 1,
  );
  expect(inspectProbe(mod, filled.draft, { kind: "advance" })).toMatchObject({
    state: "allowed",
  });
  expect(() => addBlockCheck(mod, filled, { kind: "advance" })).toThrow(/允许/);
  expect(
    (await playCase(mod, capture(mod, filled, "填写后"), signal())).issue,
  ).toBe("");
});
it("a hidden grant preserves independent points, and a capped growth gain keeps its check and price", async () => {
  const { growth, items } = await survey();
  const changed = items[3][1].draft;
  expect(changed.ledger).toEqual({ survey: 2 });
  expect(changed.snapshot.suspended).toEqual(["special"]);
  expect(changed.snapshot.values.survey).toBe(12);
  expect(growth.original.snapshot.values.survey).toBe(15);
  expect(growth.failed.snapshot.values.survey).toBe(15);
  expect(growth.completed.advances).toMatchObject([
    {
      session: "踏过山口",
      entries: [
        {
          paid: 1,
          amount: 2,
          check: {
            threshold: 15,
            test: { faces: [76] },
            reward: { faces: [4] },
          },
        },
      ],
    },
  ]);
  expect(growth.original.advances).toBeUndefined();
});
it("refunds the last price tier first and rounds each payer from its own basis", async () => {
  const { mod, items } = await carving();
  expect(bill(mod.rules.pool, 4, 1)).toEqual([
    { start: 3, end: 4, cost: 2 },
    { start: 2, end: 2, cost: 1 },
  ]);
  expect(
    items[0][1].draft.purchases?.map((p) => [
      p.delta,
      ...p.charges!.map((v) => v.delta),
    ]),
  ).toEqual([
    [6, 2, 2],
    [-5, -2, -1],
    [6, 2, 2],
  ]);
  const fresh = newTrial(mod);
  const groups = probeGroups(mod, fresh.draft).filter((g) => g.kind === "rank");
  expect(groups.map((g) => g.target)).toEqual(["study"]);
  expect(groups[0].options?.map((r) => r.id)).toEqual(["carve", "inlay"]);
  for (const amount of [-1, 1.2, 10001, NaN, undefined])
    expect(proposal(groups[0], "carve", amount)).toBeUndefined();
  const rank = proposal(groups[0], "carve", 1)!;
  expect(inspectProbe(mod, fresh.draft, rank).state).toBe("allowed");
  expect(
    inspectProbe(mod, fresh.draft, {
      kind: "rank",
      target: "study",
      table: "other",
      row: "carve",
      amount: 12,
    }).state,
  ).toBe("missing");
});
it("does not count a hidden or moved row as a rejected choice", async () => {
  const { mod, cases, stop } = await learning();
  const replacement = structuredClone(mod);
  const field = selection(replacement, "advanced")!;
  field.table = "different";
  const attempt = blockSteps(cases[stop])[0].check.probe;
  expect(attempt.kind).toBe("choice");
  const original = await playCase(mod, cases[stop], signal());
  expect(inspectProbe(replacement, original.trial.draft, attempt).state).toBe(
    "missing",
  );
  const stale = structuredClone(cases[stop]);
  const s = stale.recording.steps.at(-1)!;
  if (
    s.action.action !== "trial.block" ||
    s.action.payload.probe.kind !== "choice"
  )
    throw Error();
  s.action.payload.probe.row = "archived";
  const result = await playCase(mod, stale, signal());
  expect(result.issue).toContain("无法复查");
  expect(result.trial.draft.snapshot.values).toEqual(
    original.trial.draft.snapshot.values,
  );
});
it("preserves tagged dice, hand, next faces, receipts and trace on either side of an attempted swap", async () => {
  const { mod, items, cases, revised, stop } = await twin();
  const control = await playCase(mod, cases[0], signal());
  const result = await playCase(mod, cases[stop], signal());
  expect(result.trace).toEqual(control.trace);
  expect(result.trial.draft.snapshot).toEqual(control.trial.draft.snapshot);
  expect(Object.keys(result.trial.draft.receipts)).toHaveLength(
    Object.keys(control.trial.draft.receipts).length,
  );
  expect(result.trial.steps[5].draws).toHaveLength(0);
  expect(result.trial.steps[6].draws.map((d) => d.face)).toEqual([3, 2]);
  expect(result.trial.draft.snapshot.values).toMatchObject({
    dawn: 7,
    dusk: 7,
    pairTotal: 14,
    sign: "交辉",
    accent: "青金",
  });
  const allowed = await playCase(revised, cases[stop], signal());
  expect(allowed.trial.pending).toBe("3 2");
  expect(allowed.trial.draft.draws).toHaveLength(3);
  const saved = structuredClone(allowed.trial);
  const probe = blockSteps(cases[stop])[0].check.probe;
  expect(inspectProbe(revised, allowed.trial.draft, probe).state).toBe(
    "allowed",
  );
  expect(allowed.trial).toEqual(saved);
  const now = await playCase(revised, cases[2], signal());
  expect(now.issue).toMatch(/原因改变.*没有可用.*只允许单张/);
  expect(now.trial.pending).toBe(items[2][1].pending);
});
it("requires the same subflow stack, distinguishes unreached checks and stops at the changed check", async () => {
  const { mod, cases, stop, revised, items } = await letters();
  const changed = structuredClone(cases[stop]);
  const last = changed.recording.steps.at(-1)!;
  expect(last.callPath).toEqual(["write:2:input:reply"]);
  delete last.callPath;
  expect((await playCase(mod, changed, signal())).issue).toContain(
    "子流程位置已改变",
  );
  const twice = addBlockCheck(mod, items[stop][1], { kind: "advance" });
  const c = capture(mod, twice, "未到达的检查");
  const report = (v?: Verdict) =>
    JSON.parse(
      strFromU8(caseReport(mod, [c], v ? new Map([[c.id, v]]) : new Map())),
    ).cases[0].blocks.map((v: { passed: boolean | null }) => v.passed);
  expect(report()).toEqual([null, null]);
  expect(report(verdict(await playCase(mod, c, signal())))).toEqual([
    true,
    true,
  ]);
  expect(report(verdict(await playCase(revised, c, signal())))).toEqual([
    false,
    null,
  ]);
});
it("exports /1 when no guard is present and rejects invalid /2 probes, phantom actions and supplied results", async () => {
  const { mod, cases, stop } = await carving();
  const id = mod.lock.id;
  const legacy = packCases(cases.slice(0, 2), id);
  expect(envelope(legacy).format).toBe("tcw.trials/1");
  expect(unpackCases(legacy, id)).toHaveLength(2);
  const saved = packSavedCases([cases[stop]], "");
  expect(saved.fallback).toBe(true);
  const doc = envelope(saved.bytes);
  const step = doc.cases[0].recording.steps.at(-1);
  expect(step.action.action).toBe("trial.block");
  expect(() =>
    unpackCases(archive({ ...doc, format: "tcw.trials/1" }), id),
  ).toThrow(/无效/);
  expect(() =>
    unpackCases(archive({ ...envelope(legacy), format: "tcw.trials/2" }), id),
  ).toThrow(/无效/);
  for (const overrides of [
    { draws: [{ sides: 6, face: 2 }] },
    { path: ["page"] },
    { table: "craft" },
    { hand: { round: 1, rows: [] } },
    {
      action: {
        action: "trial.block",
        payload: { ...step.action.payload, reason: "" },
      },
    },
    ...[
      { amount: 10001 },
      { amount: -1 },
      { target: "bad id" },
      { kind: "growth.commit" },
      { allow: true },
      { revision: 0 },
    ].map((p) => ({
      action: {
        action: "trial.block",
        payload: {
          ...step.action.payload,
          probe: { ...step.action.payload.probe, ...p },
        },
      },
    })),
  ]) {
    const bad = structuredClone(doc);
    Object.assign(bad.cases[0].recording.steps.at(-1), overrides);
    expect(() => unpackCases(archive(bad), id)).toThrow(/无效/);
  }
  expect(() => unpackCases(saved.bytes, "other")).toThrow();
});
