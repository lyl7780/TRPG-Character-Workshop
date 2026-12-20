import { expect, it } from "vitest";
import { type Definition, type Mod, type NumericTest } from "../src/contracts";
import { selection, sourceTable } from "../src/data";
import { validate } from "../src/loader";
import {
  type Action,
  project,
  verifyDraft,
  downstreamChoiceIssue,
} from "../src/engine";
import { activeChoices, choiceStatus } from "../src/choiceGroups";
import {
  numberInputs,
  thresholdStatus,
  type Threshold,
} from "../src/thresholds";
import { thresholdProblem } from "../src/thresholdChecks";
import { matchesTest } from "../src/characterTests";
import { branchIssues } from "../src/routes";
import {
  checkProject,
  compile,
  fromMod,
  packProject,
  unpackProject,
} from "../src/studio/project";
import { cardUses } from "../src/studio/cardDesign";
import { rowUses, optionUses, bindTable } from "../src/studio/records";
import {
  newTrial,
  act,
  remember,
  replay,
  type Trial,
} from "../src/studio/trial";
import { projectFields, preset } from "../src/pdfPlan";
import { starterProject, starters } from "../src/studio/start";
import { releaseChanges } from "../src/studio/releaseChanges";

const sample = (name = "数值门槛") =>
  starterProject(starters.find((s) => s.name === name)!);
const talents = (d: Definition) => selection(d, "talents")!;
const choose = (value: string, target = "talents"): Action => ({
  action: "choice.set",
  payload: { target, value },
});
const next: Action = { action: "exit", payload: { port: "confirm" } };
const back: Action = { action: "exit", payload: { port: "back" } };
const clear: Action = {
  action: "choice.clear",
  payload: { target: "talents", pausedOnly: true },
};
const named: Action = {
  action: "input.set",
  payload: { target: "name", value: "清野" },
};
const roll: Action = { action: "roll", payload: { target: "check" } };
const again: Action = { action: "reroll", payload: { target: "check" } };
const spend = (amount: number): Action => ({
  action: "allocation.set",
  payload: { pool: "training", target: "force", amount },
});
const play = (m: Mod, t: Trial, ...actions: Action[]) =>
  actions.reduce(
    (trial, action) =>
      act(m, trial, action, () => {
        throw Error("unexpected draw");
      }),
    t,
  );
const begin = (m: Mod, pending = "5 2") =>
  play(m, { ...newTrial(m), mode: "fixed", pending }, named);
const path = (m: Mod, amount = 3, pending = "5 2") =>
  play(m, begin(m, pending), roll, spend(amount), next);
const gate = (
  type: NumericTest["type"],
  source: string,
  op: NumericTest["op"],
  value: number,
  rows = ["lift"],
): Threshold => ({ rows, test: { type, source, op, value } });
const stat = (op: NumericTest["op"], value: number, rows?: string[]) =>
  gate("record", "force", op, value, rows);
const die = (op: NumericTest["op"], value: number, rows?: string[]) =>
  gate("roll", "check", op, value, rows);
const left = (op: NumericTest["op"], value: number, rows?: string[]) =>
  gate("remaining", "training", op, value, rows);

it("round-trips numerical choice limits and distinguishes them in installed version changes", async () => {
  const p = sample(),
    d = p.def;
  expect(d.manifest.specVersion).toBe("0.2.14");
  expect(sample("前置条件").def.manifest.specVersion).toBe("0.2.13");
  const copy = unpackProject(packProject(p));
  expect(talents(copy.def).thresholds).toEqual(talents(d).thresholds);
  const { mod, bytes } = await compile(copy);
  expect(talents((await fromMod(bytes)).def).thresholds).toEqual(
    talents(mod).thresholds,
  );
  const old = structuredClone(mod);
  delete talents(old).thresholds;
  expect(releaseChanges(old, mod)).toEqual([
    expect.objectContaining({ group: "字段", detail: "数值门槛已调整" }),
  ]);
  d.manifest.specVersion = "0.2.13";
  expect(() => validate(d)).toThrow(/specVersion/);
  expect(() => packProject(p)).toThrow();
  delete talents(d).thresholds;
  expect(() => validate(d)).not.toThrow();
});
it("validates referenced controls, integer bounds, duplicate rows and contradictory limits", () => {
  const d = sample().def,
    f = talents(d);
  for (const [rules, message] of [
    [[], /保留/],
    [[stat("gte", 3, [])], /请选择受限/],
    [[stat("eq", 13, ["lift", "lift"])], /重复/],
    [[stat("eq", 13, ["gone"])], /失效/],
    [[{ ...stat("eq", 13), hint: "   " }], /提示/],
    [[stat("gt", 1.1)], /整数/],
    [[stat("lt", 1e9 + 1)], /整数/],
    [[gate("record", "missing", "gt", 2)], /数值项已失效/],
    [[gate("roll", "name", "gte", 1)], /骰点来源已失效/],
    [[gate("remaining", "check", "gte", 1)], /点数池已失效/],
    [[stat("gte", 13), stat("lt", 13)], /无法同时/],
    [[stat("gt", 11), stat("ne", 12), stat("lt", 13)], /无法同时/],
    [[stat("ne", 13), stat("eq", 13)], /无法同时/],
    [[stat("gte", 10, ["lift", "camp"]), stat("gte", 10, ["camp"])], /重复/],
    [[left("gt", 4)], /无法同时/],
    [[left("lt", 0)], /无法同时/],
    [[die("gt", 6)], /可达到/],
  ] as [Threshold[], RegExp][]) {
    f.thresholds = rules;
    expect(thresholdProblem(d, f)).toMatch(message);
    expect(() => validate(d)).toThrow();
  }
  f.thresholds = [left("gt", 0)];
  d.rules.validation.spendAll = true;
  expect(checkProject(d)).toMatch(/必须用完/);
});
it("retains numeric and row references until the list is explicitly rebound", () => {
  const d = sample().def,
    t = sourceTable(d, "talents")!,
    stats = d.tables.collections!.find((x) => x.id === "stats")!;
  const label = "数值门槛 · 野外技艺";
  for (const to of [
    { kind: "record", id: "force" },
    { kind: "field", id: "check" },
    { kind: "pool", id: "training" },
  ] as const)
    expect(cardUses(d, to)).toContain(label);
  expect(rowUses(d, t, t.rows[0])).toContain(label);
  expect(rowUses(d, stats, stats.rows[0])).toContain(label);
  expect(optionUses(d, "talents")).toContain("数值门槛");
  bindTable(d, "talents", "");
  expect(talents(d).thresholds).toBeUndefined();
  expect(cardUses(d, { kind: "record", id: "force" })).not.toContain(label);
});
it("does not count a skill's own bonus or lose the original order on refunds, replay and PDF preview", async () => {
  const { mod } = await compile(sample());
  const t = path(mod);
  expect(() => play(mod, t, choose("calm"))).toThrow(/余额/);
  const a = play(mod, t, choose("lift"), choose("look"));
  expect(a.draft.snapshot.values).toMatchObject({
    force: 14,
    sense: 3,
    talents: "负重、远望",
    check: 5,
  });
  const b = play(mod, a, back, spend(2), next);
  expect(b.draft.picks?.talents).toEqual(["lift", "look"]);
  expect(b.draft.snapshot.values).toMatchObject({
    force: 12,
    sense: 3,
    talents: "远望",
  });
  const status = choiceStatus(mod, b.draft, talents(mod))!;
  expect(status.paused).toEqual(["lift"]);
  expect(status.blocked.get("lift")).toContain("选前 12");
  expect(status.reason("calm")).toContain("暂停项");
  expect(() => play(mod, b, next)).toThrow(/已暂停/);
  expect(() => play(mod, b, choose("calm"))).toThrow(/暂停项/);
  const test = {
    type: "option",
    source: "talents",
    row: "lift",
    table: "arts",
    expected: true,
  } as const;
  expect(matchesTest(mod, b.draft, test)).toBe(false);
  verifyDraft(mod, b.draft);
  const fixed = play(mod, b, back, spend(3), next, next, next);
  expect(fixed.draft.snapshot.values).toMatchObject(a.draft.snapshot.values);
  expect(matchesTest(mod, fixed.draft, test)).toBe(true);
  expect(replay(mod, remember(mod, fixed)).differences).toEqual([]);
  const changed = play(mod, b, clear, choose("calm"), next, next);
  verifyDraft(mod, changed.draft);
  expect(changed.draft.snapshot.values).toMatchObject({
    talents: "远望、留力",
    force: 12,
    sense: 4,
  });
  const fake = structuredClone(changed.draft);
  fake.picks!.talents = ["lift", "look"];
  fake.snapshot = project(mod, fake);
  expect(() => verifyDraft(mod, fake)).toThrow("SAVE_INPUT_INVALID");
  mod.pdf.bindings = [
    { type: "text", field: "Learned", source: "talents" },
    { type: "checkbox", field: "Lift", source: "talents", equals: "lift" },
    { type: "integer", field: "Score", source: "force" },
  ];
  const fields = (trial: Trial) =>
    projectFields(mod, trial.draft, preset(mod)).map((r) => r.value);
  expect(fields(b)).toEqual(["远望", false, "12"]);
  expect(fields(fixed)).toEqual(["负重、远望", true, "14"]);
  expect(fields(changed)).toEqual(["远望、留力", false, "12"]);
});
it("applies comparisons to the adopted roll and waits on an unrolled die even for ≠", async () => {
  const p = sample(),
    f = talents(p.def);
  f.thresholds = [die("ne", 0, ["camp"]), die("gte", 4, ["look"])];
  const { mod } = await compile(p);
  const blocked = (t: Trial) =>
    thresholdStatus(mod, talents(mod), t.draft)!.blocked;
  expect(blocked(begin(mod)).get("camp")).toContain("等待掷骰");
  const low = path(mod, 3, "2 6");
  expect(blocked(low).get("look")).toContain("当前 2");
  expect(() => play(mod, low, choose("look"))).toThrow(/旅途骰点/);
  expect(blocked(play(mod, low, back, again)).size).toBe(0);
  const high = play(mod, path(mod), choose("look"), back, again, next);
  expect(high.draft.snapshot.values).toMatchObject({
    talents: "远望",
    check: 5,
  });
  expect(high.draft.rolls.map((r) => r.total)).toEqual([5, 2]);
  delete p.def.rules.roll.keep;
  const { mod: latest } = await compile(p);
  const changed = play(latest, path(latest), choose("look"), back, again, next);
  expect(changed.draft.snapshot.values.talents).toBeUndefined();
  expect(changed.draft.snapshot.values.check).toBe(2);
  verifyDraft(latest, changed.draft);
});
it("checks every dice result and training allocation, including both edges of comparisons", async () => {
  const { mod } = await compile(sample());
  for (let face = 1; face <= 6; face++) {
    for (let n = 0; n <= 4; n++) {
      const trial = path(mod, n, String(face));
      const f = talents(mod);
      const status = choiceStatus(mod, trial.draft, f)!;
      const all = ["lift", "look", "calm", "walk", "camp"];
      const allowed = [n >= 3, face >= 4, n <= 2, true, true];
      for (let j = 0; j < all.length; j++) {
        expect(status.blocked.has(all[j])).toBe(!allowed[j]);
        if (!allowed[j])
          expect(() => play(mod, trial, choose(all[j]))).toThrow(/ ≥ /);
        for (let k = j + 1; k < all.length; k++) {
          if (!allowed[j] || !allowed[k]) continue;
          const end = play(
            mod,
            trial,
            choose(all[j]),
            choose(all[k]),
            next,
            next,
          );
          const pair = [all[j], all[k]];
          expect(end.draft.snapshot.values).toMatchObject({
            force: 10 + n + Number(pair.includes("lift")),
            sense:
              1 +
              2 * Number(pair.includes("look")) +
              Number(pair.includes("calm")),
            check: face,
          });
          expect(end.draft.snapshot.remaining).toBe(4 - n);
          verifyDraft(mod, end.draft);
        }
      }
    }
  }
});
it("reads choices from other lists and transitively resolves record formulas, but excludes all effects of this list", async () => {
  const p = sample(),
    d = p.def,
    f = talents(d);
  d.model.fields.push({
    id: "guide",
    type: "choice",
    table: "arts",
    label: "向导",
    required: true,
    thresholds: [die("gte", 4, ["camp"])],
  });
  d.pages[0].components.push({ type: "choice", bind: "guide" });
  d.rules.effects.push({
    field: "guide",
    source: "camp",
    target: "force",
    add: 1,
  });
  d.rules.modifiers = [
    {
      id: "path",
      label: "开路",
      target: "sense",
      sourceRecord: "force",
      when: "source >= 13",
      amount: "1",
    },
    {
      id: "routine",
      label: "习惯",
      target: "force",
      selected: { field: "talents", row: "walk" },
      when: "base >= 1",
      amount: "1",
    },
  ];
  f.thresholds = [gate("record", "sense", "gte", 2, ["look"])];
  expect([...numberInputs(d, f).fields]).toEqual(["guide"]);
  expect([...numberInputs(d, f).pools]).toEqual(["training"]);
  const { mod } = await compile(p);
  const before = play(
    mod,
    begin(mod),
    roll,
    spend(2),
    choose("walk", "guide"),
    next,
    choose("walk"),
  );
  expect(before.draft.snapshot.values).toMatchObject({ force: 13, sense: 2 });
  expect(() => play(mod, before, choose("look"))).toThrow(/察觉 ≥ 2 · 选前 1/);
  const ok = play(
    mod,
    before,
    back,
    choose("camp", "guide"),
    next,
    choose("look"),
  );
  expect(ok.draft.snapshot.values).toMatchObject({ force: 14, sense: 4 });
  const changed = play(mod, ok, back, choose("walk", "guide"));
  expect(changed.draft.snapshot.values.talents).toBe("稳步");
  const state = {
    ...ok.draft,
    rolls: [{ id: "journey", total: 2, faces: [2] }],
  };
  const active = activeChoices(mod, state);
  expect(active.inputs.guide).toBeUndefined();
  expect(active.picks?.talents).toEqual(["walk"]);
  expect(state.inputs.guide).toBe("camp");
  expect(state.picks?.talents).toEqual(["walk", "look"]);
  selection(d, "guide")!.prerequisites = [
    {
      source: "talents",
      table: "arts",
      rows: ["walk"],
      match: "any",
      options: ["look"],
    },
  ];
  expect(checkProject(d)).toMatch(/循环/);
});
it("tracks numeric dependencies via selected modifiers, dice, budget links and referenced rows on all paths", () => {
  const d = sample().def,
    f = talents(d);
  f.thresholds = [gate("record", "sense", "gt", 0)];
  d.rules.pool.budgetRoll = { target: "check", multiplier: 2 };
  d.rules.modifiers = [
    {
      id: "trail",
      label: "远行",
      target: "sense",
      sourceRecord: "force",
      when: "remaining >= 1",
      amount: "source + roll",
    },
  ];
  expect([...numberInputs(d, f).fields]).toEqual(["check"]);
  expect([...numberInputs(d, f).pools]).toEqual(["training"]);
  expect(branchIssues(d)).toEqual([]);
  const [a, b, c] = d.pages;
  b.components.push(...a.components.splice(1));
  expect(branchIssues(d)).toEqual([]);
  c.components.push(...b.components.splice(1));
  expect(
    branchIssues(d)
      .map((i) => i.message)
      .join(" "),
  ).toMatch(/缺少数值门槛来源.*旅途骰点.*训练点/);
  expect(() => validate(d)).toThrow(/缺少数值门槛来源/);
});
it("uses the price actually paid on each ledger, including joint charges and refunds", async () => {
  const p = sample(),
    d = p.def,
    f = talents(d);
  d.rules.pool.pricing = [
    { from: 1, cost: 1 },
    { from: 3, cost: 2 },
  ];
  d.rules.pool.jointCosts = [{ pool: "kits", cost: 2, basis: "paid" }];
  d.rules.extraPools = [
    { id: "kits", label: "补给", budget: 10, targets: [], spendAll: false },
  ];
  d.pages[0].components.push({ type: "pool", bind: "kits" });
  f.thresholds = [
    gate("remaining", "kits", "gte", 5, ["camp"]),
    left("gt", 0, ["walk"]),
  ];
  expect([...numberInputs(d, f).pools].sort()).toEqual(["kits", "training"]);
  const { mod } = await compile(p);
  const t = play(
    mod,
    path(mod, 2),
    choose("camp"),
    choose("walk"),
    back,
    spend(3),
    next,
  );
  const paused = choiceStatus(mod, t.draft, talents(mod))!;
  expect(paused.paused).toEqual(["camp", "walk"]);
  expect(paused.blocked.get("camp")).toContain("补给余额 ≥ 5 · 当前 2");
  expect(paused.blocked.get("walk")).toContain("训练点余额 > 0 · 当前 0");
  verifyDraft(mod, t.draft);
  const done = play(mod, t, back, spend(2), next, next, next);
  expect(done.draft.snapshot.values.talents).toBe("扎营、稳步");
  expect(replay(mod, remember(mod, done)).differences).toEqual([]);
});
it("distinguishes unresolved record and pool dice from an actual zero", async () => {
  const p = sample(),
    d = p.def,
    f = talents(d);
  d.rules.roll.expression = "1d6*0";
  d.rules.roll.skill = "force";
  d.rules.pool.budgetRoll = { target: "check", multiplier: 1 };
  f.thresholds = [
    stat("eq", 10),
    left("ne", 0, ["walk"]),
    die("eq", 0, ["look"]),
  ];
  const { mod } = await compile(p);
  const t = begin(mod),
    status = (trial: Trial) => thresholdStatus(mod, talents(mod), trial.draft)!;
  expect(status(t).blocked.get("lift")).toContain("先掷出");
  expect(status(t).blocked.get("walk")).toContain("等待掷骰");
  expect(status(t).blocked.get("look")).toContain("等待掷骰");
  const after = play(mod, t, roll);
  expect(status(after).blocked.size).toBe(0);
  expect(status(after).met.get("look")).toContain("当前 0");
});
it("tracks coexisting numeric limits, prerequisites, single-select protection and manual removal", async () => {
  const p = sample(),
    d = p.def,
    f = talents(d);
  delete f.minSelections;
  delete f.maxSelections;
  d.model.fields.push({
    id: "guide",
    type: "choice",
    table: "arts",
    label: "向导",
    required: true,
  });
  d.pages[0].components.push({ type: "choice", bind: "guide" });
  f.prerequisites = [
    {
      source: "guide",
      table: "arts",
      rows: ["lift"],
      match: "any",
      options: ["camp"],
    },
  ];
  const { mod } = await compile(p);
  const t = play(
    mod,
    begin(mod),
    roll,
    spend(3),
    choose("walk", "guide"),
    next,
  );
  expect(() => play(mod, t, choose("lift"))).toThrow(/向导/);
  const selected = play(
    mod,
    t,
    back,
    choose("camp", "guide"),
    next,
    choose("lift"),
  );
  expect(selected.draft.snapshot.values.force).toBe(14);
  const paused = play(mod, selected, back, spend(2), next);
  expect(paused.draft.inputs.talents).toBe("lift");
  expect(paused.draft.snapshot.values.talents).toBeUndefined();
  expect(() => play(mod, paused, choose("calm"))).toThrow(/移除暂停项/);
  const end = play(mod, paused, clear, choose("calm"), next, next);
  verifyDraft(mod, end.draft);
  expect(end.draft.inputs.talents).toBe("calm");
});
it("gives a capacity warning on the source page only after all controls have been shown", async () => {
  const p = sample(),
    d = p.def,
    f = talents(d);
  f.thresholds = [
    stat("gte", 13, ["lift", "look", "calm", "walk"]),
    die("gte", 1, ["walk"]),
  ];
  const { mod } = await compile(p);
  const t = play(mod, begin(mod), roll, spend(1));
  expect(downstreamChoiceIssue(mod, t.draft, "training", true)).toMatch(
    /当前最多可选 1 项.*选前 11/,
  );
  expect(() => play(mod, t, next)).toThrow(/当前最多可选/);
  const done = play(
    mod,
    t,
    spend(3),
    next,
    choose("walk"),
    choose("camp"),
    next,
    next,
  );
  verifyDraft(mod, done.draft);
  d.pages[1].components.push(d.pages[0].components.pop()!);
  const { mod: later } = await compile(p);
  const arrived = play(later, begin(later), roll, next);
  expect(choiceStatus(later, arrived.draft, talents(later))!.conflict).toMatch(
    /当前最多可选 1 项/,
  );
});
it("checks reachable results for compound tests, independent rolls and shared exclusive slots", () => {
  const d = sample().def,
    f = talents(d);
  d.rules.roll.expression = "1d3*2";
  f.thresholds = [die("eq", 3)];
  expect(thresholdProblem(d, f)).toMatch(/没有可达到/);
  f.thresholds = [die("gt", 2), die("lt", 4)];
  expect(thresholdProblem(d, f)).toMatch(/没有可同时满足/);
  f.thresholds = [die("ne", 4, ["lift", "look", "calm"])];
  expect(thresholdProblem(d, f)).toBe("");
  f.exclusive = [{ label: "行旅", rows: ["walk", "camp"] }];
  expect(checkProject(d)).toMatch(/掷出 4 点时无法选满/);
  delete f.exclusive;
  d.model.fields.push({
    type: "roll",
    id: "scout",
    label: "侦察骰",
    required: true,
  });
  d.rules.extraRolls = [{ id: "inspect", target: "scout", expression: "1d6" }];
  d.pages[0].components.push({ type: "roll", bind: "scout" });
  f.thresholds = [
    die("ne", 4, ["lift", "look"]),
    gate("roll", "scout", "gte", 2, ["walk", "camp"]),
  ];
  expect(checkProject(d)).toMatch(/旅途骰点.*4 点.*侦察骰.*1 点时无法选满/);
  f.thresholds[1].rows = ["walk"];
  expect(() => validate(d)).not.toThrow();
});
it("rejects impossible numeric limits using price tiers and ignores the gated list's own conditional bonuses", () => {
  const d = sample().def,
    f = talents(d);
  f.thresholds = [stat("gte", 15)];
  expect(thresholdProblem(d, f)).toMatch(/参考范围 10 至 14/);
  d.rules.pool.pricing = [{ from: 1, cost: 2 }];
  d.rules.modifiers = [
    {
      id: "liftBoost",
      label: "加值",
      target: "force",
      selected: { field: "talents", row: "lift" },
      when: "roll >= 1",
      amount: "10",
    },
  ];
  expect(thresholdProblem(d, f)).toMatch(/参考范围 10 至 12/);
  expect([...numberInputs(d, f).fields]).toEqual([]);
  delete d.rules.modifiers[0].selected;
  expect(thresholdProblem(d, f)).toBe("");
  expect([...numberInputs(d, f).fields]).toEqual(["check"]);
});
it("rejects a lookup destination, ignores archived sources and keeps valid rows in search order", () => {
  const d = sample().def,
    f = talents(d);
  f.lookup = { roll: "check", mode: "order" };
  expect(thresholdProblem(d, f)).toMatch(/查表/);
  delete f.lookup;
  const row = sourceTable(d, "talents")!.rows[0];
  row.archived = true;
  expect(thresholdProblem(d, f)).toMatch(/已归档/);
  delete row.archived;
  d.tables.collections!.find((t) => t.id === "stats")!.rows[0].archived = true;
  expect(thresholdProblem(d, f)).toMatch(/已归档/);
});
