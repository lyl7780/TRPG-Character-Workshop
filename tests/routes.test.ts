import { it, expect } from "vitest";
import { beginGrowth } from "../src/growth";
import { previewGrowth } from "../src/engine";
import {
  type Action,
  create,
  dispatch,
  editRoute,
  checkReview,
  problems,
  verifyDraft,
} from "../src/engine";
import { type Definition, type Mod } from "../src/contracts";
import {
  verifyCharacter,
  verifyBackup,
  unpackCharacter,
  packCharacter,
} from "../src/backup";
import { validate } from "../src/loader";
import { starterProject, starters } from "../src/studio/start";
import {
  addNode,
  arrange,
  checkProject,
  compile,
  packProject,
  unpackProject,
  inspectProject,
} from "../src/studio/project";
import { branchIssues, fieldsOnEveryRoute } from "../src/routes";
import { changes, editDraft } from "../src/revisions";
import { preset, projectFields, pdfFilename } from "../src/pdfPlan";
import {
  act,
  newTrial,
  remember,
  replay,
  type Trial,
} from "../src/studio/trial";
import { visibleSections } from "../src/characterSheet";

const sample = () =>
  starterProject(starters.find((s) => s.name === "条件分支")!);
const fork = (d: Definition) => d.flows.nodes.find((n) => n.type === "branch")!;
const next: Action = { action: "exit", payload: { port: "confirm" } };
const back: Action = { action: "exit", payload: { port: "back" } };
const roll: Action = { action: "roll.page", payload: {} };
const text = (target: string, value: string): Action => ({
  action: "input.set",
  payload: { target, value },
});
const choose = (value: string, target = "path"): Action => ({
  action: "choice.set",
  payload: { target, value },
});
const points: Action = {
  action: "allocation.set",
  payload: { pool: "riverPool", target: "rowBoat", amount: 2 },
};
const go = (m: Mod, t: Trial, ...steps: Action[]) =>
  steps.reduce(
    (trial, step) =>
      act(m, trial, step, () => {
        throw Error("unexpected die");
      }),
    t,
  );
const start = (m: Mod) =>
  go(
    m,
    { ...newTrial(m), mode: "fixed", pending: "4 6 7" },
    text("name", "溪桥"),
  );
const hill = (m: Mod) =>
  go(
    m,
    start(m),
    choose("hill"),
    next,
    text("hillNote", "旧松"),
    choose("rope", "tools"),
    roll,
  );
const river = (m: Mod) =>
  go(
    m,
    hill(m),
    back,
    choose("river"),
    next,
    text("channel", "云渡"),
    roll,
    points,
  );
it("switches, rejoins and returns to the active arm, retains locked rolls and suppresses old bonuses, inputs, costs and required checks", async () => {
  const p = sample();
  p.def.rules.pool.pricing = [{ from: 1, cost: 1 }];
  p.def.rules.validation.checks = [
    {
      id: "port",
      message: "请填写渡口",
      test: { type: "filled", source: "channel", expected: true },
    },
  ];
  p.def.rules.modifiers = [
    {
      id: "bonus",
      label: "水路训练",
      target: "rowBoat",
      pool: "riverPool",
      when: "remaining == 0",
      amount: "2",
    },
  ];
  const { mod, bytes } = await compile(p);
  const onHill = hill(mod);
  expect(problems(mod, onHill.draft)).toEqual([]);
  expect(onHill.draft.snapshot.values).toMatchObject({ climb: 13, rowBoat: 1 });
  const onRiver = river(mod);
  expect(onRiver.draft.snapshot.values).toMatchObject({
    climb: 1,
    rowBoat: 12,
    waterDie: 7,
    channel: "云渡",
  });
  expect(onRiver.draft.snapshot.values).not.toHaveProperty("tools");
  expect(onRiver.draft.snapshot.values).not.toHaveProperty("hillDie");
  expect(onRiver.draft.inputs.tools).toBe("rope");
  expect(editRoute(mod, onRiver.draft).map((s) => s.id)).toEqual([
    "begin",
    "low",
    "join",
  ]);
  expect(
    visibleSections(mod, mod.model.sheet!, onRiver.draft).map(
      (s) => s.section.id,
    ),
  ).toEqual(["water", "attributes"]);
  const resume = go(mod, onRiver, next, back);
  expect(resume.draft.node).toBe("low");
  verifyCharacter(mod, resume.draft, false);
  const switched = go(mod, resume, back, choose("hill"), next, next, next);
  expect(switched.draft.snapshot.values).toMatchObject({
    climb: 13,
    rowBoat: 1,
  });
  expect(switched.draft.snapshot.values).not.toHaveProperty("channel");
  expect(switched.draft.rolls).toEqual(onRiver.draft.rolls);
  expect(switched.draft.ledger).toEqual({ rowBoat: 2 });
  expect(
    remember(mod, switched).recording.expected.filter((r) =>
      r.key.startsWith("pool:"),
    ),
  ).toEqual([]);
  expect(switched.pending).toBe("");
  verifyCharacter(mod, switched.draft, true);
  const restored = unpackCharacter(packCharacter(switched.draft, true, bytes));
  await verifyBackup(restored, bytes);
  expect(restored.draft.rolls).toHaveLength(2);
  expect(changes(onRiver.draft, switched.draft, mod.rules)).toContainEqual({
    label: "操舟 · 训练点花费",
    before: 2,
    after: 0,
  });
  expect(replay(mod, remember(mod, switched))).toMatchObject({
    differences: [],
    issue: "",
  });
});
it("does not leak inactive choices, overrides or dice through PDF projections or turn a full export into a sharing preset", async () => {
  const { mod } = await compile(sample());
  const state = go(mod, river(mod), next, next).draft;
  mod.pdf.bindings = [
    { type: "text", field: "hero", source: "name" },
    { type: "checkbox", field: "rope", source: "tools", equals: "rope" },
    { type: "integer", field: "old", source: "hillDie" },
    { type: "text", field: "mark", source: "hillNote" },
    { type: "integer", field: "current", source: "waterDie" },
    { type: "integer", field: "climb", source: "climb" },
  ];
  const rows = projectFields(mod, state, {
    ...preset(mod),
    edits: new Map([["mark", "隐藏输入"]]),
  });
  expect(rows.map((r) => r.value)).toEqual(["溪桥", false, "", "", "7", "1"]);
  expect(rows.filter((r) => r.skipped)).toHaveLength(3);
  expect(rows.every((r) => !r.missing)).toBe(true);
  expect(pdfFilename(mod, rows, 2, state)).toMatch(/^溪桥-条件分支-V2/);
  mod.model.nameField = "hillNote";
  expect(pdfFilename(mod, [], 1, state)).not.toContain("旧松");
});
it("editing cannot jump into a dormant arm, and route or path tampering fails character verification", async () => {
  const { mod } = await compile(sample());
  const head = go(mod, hill(mod), next, next).draft;
  const edited = editDraft(mod, head);
  const jump = (target: string) =>
    dispatch(
      mod,
      edited,
      {
        action: "edit.jump",
        payload: { target },
        draftId: edited.draftId,
        expectedRevision: edited.revision,
        actionId: "jump",
      },
      () => 1,
      true,
    );
  expect(() => jump("low")).toThrow("当前流程");
  expect(jump("high").draft.path).toEqual(["begin", "fork", "high"]);
  const forged = structuredClone(head);
  forged.path = ["begin", "fork", "low", "join", "finish"];
  expect(() => verifyCharacter(mod, forged, true)).toThrow();
  const altered = structuredClone(head);
  altered.snapshot.route!.fields.push("waterDie");
  expect(() => verifyDraft(mod, altered)).toThrow("SAVE_SNAPSHOT_INVALID");
  const waiting = structuredClone(head);
  waiting.path = ["begin", "fork"];
  waiting.node = "fork";
  expect(() => verifyDraft(mod, waiting)).toThrow("FLOW_WAIT_STALE");
});
it("resolves a numerical branch using exactly the available prefix; a downstream contribution cannot change its own route", async () => {
  const p = sample();
  fork(p.def).when = { type: "record", source: "climb", op: "lte", value: 1 };
  const { mod } = await compile(p);
  const final = go(mod, hill(mod), next, next);
  expect(final.draft.snapshot.values.climb).toBe(13);
  expect(final.draft.snapshot.route?.nodes).toEqual([
    "begin",
    "fork",
    "high",
    "join",
    "finish",
  ]);
  verifyCharacter(mod, final.draft, true);
  const modified = structuredClone(mod);
  fork(modified).when = { type: "record", source: "climb", op: "gt", value: 1 };
  expect(replay(modified, remember(mod, final)).issue).toContain("流程出口");
});
it("blocks a growth change that would switch a numerical branch and hide an existing path", async () => {
  const p = sample();
  p.def.manifest.specVersion = "0.2.24";
  p.def.rules.growth = {
    label: "阅历",
    budget: 1,
    targets: [{ record: "climb", cost: 1 }],
  };
  fork(p.def).when = { type: "record", source: "climb", op: "lte", value: 1 };
  const { mod } = await compile(p);
  const head = go(mod, hill(mod), next, next).draft;
  const initial = beginGrowth(mod, head);
  const pending = dispatch(
    mod,
    initial,
    {
      action: "growth.set",
      payload: { target: "climb", amount: 1 },
      draftId: head.draftId,
      actionId: "grow",
      expectedRevision: initial.revision,
    },
    () => 1,
    true,
  ).draft;
  const nextDraft = previewGrowth(mod, pending);
  expect(nextDraft.issues.join()).toContain("切换车卡路线");
  expect(nextDraft.draft.snapshot.route?.nodes).toContain("low");
  expect(() =>
    dispatch(
      mod,
      pending,
      {
        action: "growth.commit",
        payload: {},
        draftId: head.draftId,
        actionId: "confirm",
        expectedRevision: pending.revision,
      },
      () => 1,
      true,
    ),
  ).toThrow("切换车卡路线");
  expect(pending.snapshot).toEqual(head.snapshot);
  verifyCharacter(mod, head, true);
  verifyCharacter(mod, pending, false);
});
it("revisits the common page when a reused control on a later screen redirects a previously taken branch", async () => {
  const p = sample();
  p.def.pages
    .find((page) => page.id === "review")!
    .components.push({ type: "choice", bind: "path" });
  const { mod } = await compile(p);
  const before = go(mod, hill(mod), next);
  const after = go(mod, before, choose("river"));
  expect(after.draft.node).toBe("begin");
  expect(after.draft.path).toEqual(["begin"]);
  expect(after.draft.rolls).toEqual(before.draft.rolls);
  expect(go(mod, after, next).draft.node).toBe("low");
  verifyCharacter(mod, after.draft, false);
});
it("diagnoses invalid paths, unavailable sources and cycles on the other arm as well as the primary arm", async () => {
  const p = sample();
  const d = p.def;
  const node = fork(d);
  const low = d.flows.nodes.find((n) => n.id === "low")!;
  if (low.type !== "page") throw Error();
  low.out.confirm = "fork";
  expect(branchIssues(d)[0]).toMatchObject({
    node: "fork",
    message: expect.stringContaining("循环"),
  });
  expect(() => validate(d)).toThrow("循环");
  low.out.confirm = "join";
  node.out.no = "high";
  expect(checkProject(d)).toContain("不同的目标");
  node.out.no = "low";
  node.when = { type: "roll", source: "waterDie", op: "gt", value: 1 };
  expect(checkProject(d)).toContain("每条路径");
  node.when = { type: "filled", source: "name", expected: true };
  d.rules.pool.budgetRoll = { target: "hillDie", multiplier: 1 };
  expect(
    inspectProject(d).some(
      (i) => i.node === "low" && i.message.includes("预算来源"),
    ),
  ).toBe(true);
  delete d.rules.pool.budgetRoll;
  expect(checkProject(d)).toBe("");
  const layout = arrange(d);
  expect(layout.high.x).toBe(layout.low.x);
  expect(layout.high.y).not.toBe(layout.low.y);
  expect(layout.join.x).toBeGreaterThan(layout.low.x);
  d.manifest.specVersion = "0.2.7";
  delete d.model.sheet;
  expect(() => validate(d)).toThrow("specVersion");
  d.manifest.specVersion = "0.2.8";
  addNode(p, "branch", "draft");
  const incomplete = unpackProject(packProject(p));
  expect(incomplete.def.flows.nodes.at(-1)).toMatchObject({
    type: "branch",
    out: { yes: "", no: "" },
  });
  await expect(compile(incomplete)).rejects.toThrow();
});
it("can repair a mandatory allocation even if the join has no authored back link", async () => {
  const p = sample();
  const join = p.def.flows.nodes.find((n) => n.id === "join");
  if (join?.type !== "page") throw Error();
  delete join.out.back;
  const { mod } = await compile(p);
  const state = go(
    mod,
    hill(mod),
    back,
    choose("river"),
    next,
    text("channel", "云渡"),
    roll,
    next,
  );
  const review = checkReview(mod, state.draft)!;
  expect(review.pending).toEqual(["请分配剩余的 2 点训练点"]);
  expect(review.steps.map((step) => step.id)).toEqual(["begin", "low"]);
  expect(() =>
    go(mod, state, { action: "check.return", payload: { target: "high" } }),
  ).toThrow("已访问");
  const result = go(
    mod,
    state,
    { action: "check.return", payload: { target: "low" } },
    points,
    next,
    next,
  );
  verifyCharacter(mod, result.draft, true);
  expect(result.draft.snapshot.values.rowBoat).toBe(10);
});
it("checks the intersection of field sources across joined routes and separate completion nodes", () => {
  const d = sample().def;
  expect(fieldsOnEveryRoute(d)).toEqual(new Set(["name", "path"]));
  const join = d.pages.find((p) => p.id === "review")!;
  join.components.push({ type: "input", bind: "hillNote" });
  expect(fieldsOnEveryRoute(d)).toEqual(new Set(["name", "path", "hillNote"]));
  d.flows.nodes.push({ type: "end", id: "second", result: "created" });
  const low = d.flows.nodes.find((n) => n.id === "low");
  if (low?.type !== "page") throw Error();
  low.out.confirm = "second";
  expect(fieldsOnEveryRoute(d)).toEqual(new Set(["name", "path"]));
  d.pages
    .find((p) => p.id === "cross")!
    .components.push({ type: "input", bind: "hillNote" });
  expect(fieldsOnEveryRoute(d)).toEqual(new Set(["name", "path", "hillNote"]));
});
it("keeps unbranched save projections unchanged", async () => {
  const { mod } = await compile(starterProject(starters[0]));
  expect(create(mod, "unchanged").snapshot).not.toHaveProperty("route");
});
