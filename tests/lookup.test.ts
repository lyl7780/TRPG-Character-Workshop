import { it, expect } from "vitest";
import { type Lookup, type Mod } from "../src/contracts";
import { validate } from "../src/loader";
import { type Action, project, verifyDraft } from "../src/engine";
import { selection } from "../src/data";
import {
  verifyBackup,
  verifyCharacter,
  packCharacter,
  unpackCharacter,
} from "../src/backup";
import { branchIssues } from "../src/routes";
import { lookupPlan, lookupProblem, readsColumn } from "../src/lookup";
import { possibleTotals } from "../src/dice";
import { blankProject, starters, starterProject } from "../src/studio/start";
import {
  act,
  newTrial,
  remember,
  replay,
  type Trial,
} from "../src/studio/trial";
import {
  checkProject,
  compile,
  packProject,
  unpackProject,
} from "../src/studio/project";
import { distribute, installLookup, withKeys } from "../src/studio/lookup";
import { addRecord, newTable } from "../src/studio/records";
import { cardUses } from "../src/studio/cardDesign";

const sample = (name = "掷骰查表") =>
  starterProject(starters.find((s) => s.name === name)!);
const range: Lookup = {
  roll: "roadDie",
  mode: "range",
  from: "low",
  to: "high",
};
const order: Lookup = { roll: "roadDie", mode: "order" };
const exact: Lookup = { roll: "roadDie", mode: "exact", column: "high" };
const next: Action = { action: "exit", payload: { port: "confirm" } };
const roll: Action = { action: "roll.page", payload: {} };
const reroll: Action = { action: "reroll", payload: { target: "roadDie" } };
const named: Action = {
  action: "input.set",
  payload: { target: "name", value: "行舟" },
};
const go = (m: Mod, t: Trial, ...steps: Action[]) =>
  steps.reduce(
    (a, step) =>
      act(m, a, step, () => {
        throw Error("unexpected draw");
      }),
    t,
  );
const start = (m: Mod, faces: string) =>
  go(m, { ...newTrial(m), mode: "fixed", pending: faces }, named);
it("checks integer coverage, both endpoints, coincident keys and sparse dice support independent of row order", () => {
  const table = sample().def.tables.collections![0];
  const plan = (link: Lookup, expr: string) => lookupPlan(table, link, expr);
  expect(plan(order, "1d3").error).toBe("");
  expect(plan(order, "1d4").error).toContain("4 点");
  expect(plan(exact, "1d3*2").error).toBe("");
  expect(plan(exact, "1d6").error).toContain("1 点");
  expect(plan(range, "1d6").error).toBe("");
  expect(plan({ ...range, to: "low" }, "1d6").error).toContain("不同");
  expect(plan({ ...exact, column: "gift" }, "1d3").error).toContain("整数列");
  expect(plan(range, "2d6-1").error).not.toBe("");
  expect(possibleTotals("2d3kh1*1d2*2")).toEqual([2, 4, 6, 8, 12]);
  expect(possibleTotals("1d6*0")).toEqual([0]);
  expect(readsColumn(order, "low")).toBe(false);
  expect(readsColumn(range, "low")).toBe(true);
  expect(readsColumn(exact, "high")).toBe(true);
  table.rows.reverse();
  expect(plan(range, "1d6").spans[0].row.id).toBe("boat");
  expect(plan(order, "1d3").spans[0].row.id).toBe("path");
  table.rows[1].archived = true;
  expect(plan(range, "1d6").error).toContain("3 点");
  expect(plan(order, "1d2").spans[1].row.id).toBe("boat");
  delete table.rows[1].archived;
  const data = table.rows[1].values!;
  data.low = 2;
  expect(plan(range, "1d6").error).toContain("重叠");
  data.low = 5;
  expect(plan(range, "1d6").error).toContain("大于终点");
  delete data.low;
  expect(plan(range, "1d6").error).toContain("缺少");
  data.high = 2;
  expect(plan(exact, "1d3*2").error).toContain("重叠");
});
it("derives a single chosen record and its effects from the accepted roll, including replay, manual input rejection and forged backup detection", async () => {
  const p = sample();
  const { mod, bytes } = await compile(p);
  expect(mod.manifest.specVersion).toBe("0.2.9");
  const a = start(mod, "2 5");
  expect(a.draft.inputs.encounter).toBeUndefined();
  const before = go(mod, a, roll);
  expect(before.draft.inputs.encounter).toBe("boat");
  expect(before.draft.snapshot.values).toMatchObject({
    sail: 3,
    navigate: 1,
    encounter: "渡船",
  });
  for (const action of [
    { action: "choice.set", payload: { target: "encounter", value: "bridge" } },
    { action: "choice.clear", payload: { target: "encounter" } },
  ] as Action[])
    expect(() => go(mod, before, action)).toThrow("CHOICE_INVALID");
  const after = go(mod, before, reroll, next, next);
  expect(after.pending).toBe("");
  expect(after.draft.rolls).toHaveLength(2);
  expect(after.draft.inputs.encounter).toBe("path");
  expect(after.draft.snapshot.values).toMatchObject({
    sail: 1,
    navigate: 3,
    encounter: "石径",
    roadDie: 5,
  });
  verifyCharacter(mod, after.draft, true);
  await verifyBackup(
    unpackCharacter(packCharacter(after.draft, true, bytes)),
    bytes,
  );
  const forged = structuredClone(after.draft);
  forged.inputs.encounter = "boat";
  forged.snapshot = project(mod, forged);
  expect(() => verifyDraft(mod, forged)).toThrow("SAVE_LOOKUP_INVALID");
  const rows = p.def.tables.collections![0].rows;
  rows[1].values!.high = 5;
  rows[2].values!.low = 6;
  const updated = await compile(p);
  const test = replay(updated.mod, remember(mod, after));
  expect(test.issue).toBe("");
  expect(test.trial.draft.inputs.encounter).toBe("bridge");
  expect(test.trial.draft.snapshot.values).toMatchObject({
    sail: 1,
    navigate: 1,
    mend: 3,
  });
});
it("shares a die among multiple results, keeps the highest and makes no extra draws", async () => {
  const p = sample(),
    d = p.def;
  d.rules.roll.keep = "highest";
  installLookup(p, {
    name: "另一条结果",
    page: "road",
    table: d.tables.collections![0],
    link: range,
    formula: "",
    rerolls: 0,
    highest: false,
  });
  const field = d.model.fields.at(-1)!;
  const { mod } = await compile(unpackProject(packProject(p)));
  const t = go(
    mod,
    start(mod, "6 1"),
    { action: "roll", payload: { target: "roadDie" } },
    reroll,
  );
  expect(t.draft.inputs).toMatchObject({
    encounter: "path",
    [field.id]: "path",
  });
  expect(t.draft.snapshot.values.roadDie).toBe(6);
  expect(t.draft.rolls).toHaveLength(2);
  verifyDraft(mod, t.draft);
  expect(cardUses(d, { kind: "field", id: "roadDie" })).toContain(
    "掷骰查表 · 另一条结果",
  );
});
it("binds a branch selector in place and recomputes its route on reroll, rejecting sources that can be skipped", async () => {
  const p = sample("条件分支"),
    d = p.def;
  installLookup(p, {
    name: "旅行路线",
    page: "common",
    field: "path",
    table: d.tables.collections![0],
    link: { mode: "order", roll: "" },
    formula: "1d2",
    rerolls: 1,
    highest: false,
  });
  const f = selection(d, "path")!;
  const target = f.lookup!.roll;
  expect(d.pages[0].components.slice(-2)).toEqual([
    { type: "roll", bind: target },
    { type: "choice", bind: "path" },
  ]);
  const { mod } = await compile(p);
  const a = go(mod, start(mod, "1 2"), roll, next);
  expect(a.draft.node).toBe("high");
  const b = go(
    mod,
    a,
    { action: "exit", payload: { port: "back" } },
    { action: "reroll", payload: { target } },
    next,
  );
  expect(b.draft.node).toBe("low");
  expect(b.draft.inputs.path).toBe("river");
  verifyDraft(mod, b.draft);
  d.pages[1].components.push(d.pages[0].components.splice(1, 1)[0]);
  expect(
    branchIssues(d)
      .map((v) => v.message)
      .join(),
  ).toContain("查表来源");
  expect(() => validate(d)).toThrow();
});
it("builds an independent blank project, hides new integer keys and leaves original rows unchanged", async () => {
  const p = blankProject(),
    d = p.def,
    table = newTable(d, "条目");
  for (const label of ["春", "夏", "秋", "冬"]) addRecord(table, label);
  table.rows[1].archived = true;
  const assigned = distribute(table, 1, 6);
  expect(Object.values(assigned)).toEqual([
    ["1", "2"],
    ["3", "4"],
    ["5", "6"],
  ]);
  const sparse = distribute(table, 2, 6, [2, 4, 6]);
  const result = withKeys(table, [{ id: "high", label: "点数" }], sparse);
  expect(result.rows.map((r) => r.values?.high)).toEqual([2, undefined, 4, 6]);
  expect(result.columns[0].shown).toBe(false);
  expect(table.columns).toHaveLength(0);
  installLookup(p, {
    page: "",
    name: "季节",
    link: { ...exact, roll: "" },
    table: result,
    formula: "1d3*2",
    rerolls: 1,
    highest: false,
  });
  const copy = unpackProject(packProject(p));
  const { mod } = await compile(copy);
  const t = go(
    mod,
    { ...newTrial(mod), mode: "fixed", pending: "2" },
    roll,
    next,
  );
  expect(Object.values(t.draft.inputs)).toEqual([result.rows[2].id]);
  verifyCharacter(mod, t.draft, true);
});
it("guards lookup versions, stale references, multiple selection, optional dice and missing page sources in both author and player checks", () => {
  const p = sample(),
    d = p.def;
  d.model.sheet = undefined;
  d.manifest.specVersion = "0.2.8";
  expect(() => validate(d)).toThrow("specVersion");
  expect(() => packProject(p)).toThrow();
  d.manifest.specVersion = "0.2.9";
  const f = selection(d, "encounter")!;
  f.maxSelections = 2;
  expect(lookupProblem(d, f)).toContain("一条记录");
  delete f.maxSelections;
  d.model.fields[1].required = false;
  expect(checkProject(d)).toContain("必填");
  f.required = false;
  expect(lookupProblem(d, f)).toBe("");
  f.lookup!.roll = "missing";
  expect(() => validate(d)).toThrow("骰点来源");
  f.lookup = range;
  d.pages[1].components.push(d.pages[0].components.splice(1, 1)[0]);
  expect(branchIssues(d)[0]?.message).toContain("查表来源");
});
