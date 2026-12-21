import { it, expect, vi } from "vitest";
import { budgetRollTotals, evaluateDice } from "../src/dice";
import { firstUnspendable } from "../src/pricing";
import {
  balance,
  budgetFor,
  budgetRange,
  pageRolls,
  poolRules,
  possibleBudgets,
  rerollProblem,
  rollRules,
} from "../src/mechanics";
import {
  create,
  dispatch,
  verifyDraft,
  type Action,
  type Draft,
} from "../src/engine";
import { packCharacter, unpackCharacter, verifyBackup } from "../src/backup";
import { validate } from "../src/loader";
import { blankProject, starterProject, starters } from "../src/studio/start";
import { createRollSet, removeDefinition } from "../src/studio/components";
import { newTable, addRecord } from "../src/studio/records";
import { rollChoices } from "../src/studio/rollSet";
import {
  insertFormPage,
  compile,
  fromMod,
  checkProject,
  packProject,
  unpackProject,
  mainPath,
} from "../src/studio/project";
import { act, newTrial, remember, replay } from "../src/studio/trial";

const sample = () =>
  starterProject(starters.find((s) => s.name === "数值表掷骰")!);
const table = (table: string): Action => ({
  action: "roll.page",
  payload: { table },
});
const page: Action = { action: "roll.page", payload: {} };
const next: Action = { action: "exit", payload: { port: "confirm" } };
const back: Action = { action: "exit", payload: { port: "back" } };
const repeat: Action = {
  action: "reroll",
  payload: { target: "suppliesRoll" },
};
const purchase = (
  amount: number,
  pool = "training",
  target = "climb",
): Action => ({ action: "allocation.set", payload: { pool, target, amount } });
const name: Action = {
  action: "input.set",
  payload: { target: "name", value: "岚" },
};

it("builds a usable page in a blank project and inserts after an existing step without moving other nodes or losing back links", async () => {
  const p = blankProject();
  const a = newTable(p.def, "跋涉", "numbers"),
    b = newTable(p.def, "探访", "numbers");
  const x = addRecord(a, "标记"),
    y = addRecord(b, "标记"),
    hidden = addRecord(a, "已废弃");
  a.noAllocation = true;
  p.def.manifest.specVersion = "0.2.6";
  hidden.archived = true;
  expect(rollChoices(p.def, a.id).available.map((v) => v.id)).toEqual([x.id]);
  const pg = insertFormPage(p, "首掷");
  createRollSet(
    p.def,
    pg.id,
    [{ name: "标记骰点", skill: x.id, expression: "4d6kh3" }],
    "3d6",
    1,
    true,
  );
  expect(checkProject(p.def)).toBe("");
  expect(rollChoices(p.def, a.id)).toMatchObject({
    size: 1,
    available: [],
    bound: [
      { rule: { skill: x.id, expression: "4d6kh3" }, page: { id: pg.id } },
    ],
  });
  const start = p.def.flows.start;
  const last = insertFormPage(p, "尾页", start);
  last.components.push({ type: "summary" });
  const before = structuredClone(p.layout);
  const middle = insertFormPage(p, "次掷", start);
  createRollSet(
    p.def,
    middle.id,
    [{ name: "标记骰点", skill: y.id }],
    "2d6+6",
    0,
    false,
  );
  const path = mainPath(p.def);
  expect(path.map((n) => n.type)).toEqual(["page", "page", "page", "end"]);
  expect(path[2]).toMatchObject({ out: { back: path[1].id } });
  expect(p.layout).toMatchObject(before);
  expect(p.def.pages.map((pg) => pg.title)).toEqual(["首掷", "次掷", "尾页"]);
  expect(p.def.model.fields.map((f) => f.label)).toEqual([
    "标记骰点",
    "标记骰点 2",
  ]);
  const { mod } = await compile(p);
  const t = act(mod, { ...newTrial(mod), mode: "low" }, table(a.id));
  expect(t.draft.snapshot.values[x.id]).toBe(3);
  expect(t.draft.snapshot.values[y.id]).toBe(0);
  expect(() => act(mod, t, table(b.id))).toThrow("ROLL_LOCKED");
  const done = act(mod, act(mod, t, next), table(b.id));
  expect(done.draft.snapshot.values[y.id]).toBe(8);
  verifyDraft(mod, done.draft);
});

it("scopes first rolls to a table on the active page only, including retries, independent rolls and reused fields", async () => {
  const p = sample(),
    d = p.def;
  createRollSet(d, d.pages[0].id, [{ name: "未绑定" }], "1d4", 0, false);
  d.pages[1].components.push({ type: "roll", bind: "suppliesRoll" });
  const { mod } = await compile(p);
  const draw = vi.fn(() => 2);
  let state = create(mod, "journey");
  function req(action: Action) {
    return {
      ...action,
      draftId: state.draftId,
      actionId: "step-" + state.revision,
      expectedRevision: state.revision,
    };
  }
  const send = (a: Action) =>
    (state = dispatch(mod, state, req(a), draw).draft);
  for (const invalid of ["missing", "skills", "rations", "suppliesRoll"])
    expect(() => send(table(invalid))).toThrow("ROLL_LOCKED");
  expect(() => send(table(""))).toThrow("ACTION_INVALID");
  expect(draw).not.toHaveBeenCalled();
  const original = req(table("supplies"));
  send(table("supplies"));
  expect(state.rolls.map((r) => r.id)).toEqual(["pack", "tool"]);
  expect(dispatch(mod, state, original, draw).draft).toBe(state);
  expect(() =>
    dispatch(mod, state, { ...original, ...table("traits") }, draw),
  ).toThrow("ACTION_CONFLICT");
  expect(() => send(table("supplies"))).toThrow("ROLL_LOCKED");
  expect(draw).toHaveBeenCalledTimes(2);
  send({ action: "roll", payload: { target: "observeRoll" } });
  expect(
    pageRolls(mod, mod.pages[0], state.rolls).tables.map(
      (t) => t.pending.length,
    ),
  ).toEqual([1, 0]);
  send(table("traits"));
  expect(state.rolls.map((r) => r.id)).toEqual([
    "pack",
    "tool",
    "check",
    "hike",
  ]);
  send(page);
  expect(state.rolls).toHaveLength(5);
  expect(draw).toHaveBeenCalledTimes(9);
  send(name);
  send(next);
  expect(() => send(table("supplies"))).toThrow("ROLL_LOCKED");
  expect(() => send(table("traits"))).toThrow("ROLL_LOCKED");
  verifyDraft(mod, state);
});

it("never spends a fixed face on a partial table batch and detects changed targets on replay", async () => {
  const p = sample(),
    { mod } = await compile(p);
  const initial = { ...newTrial(mod), mode: "fixed" as const, pending: "4" };
  expect(() => act(mod, initial, table("supplies"))).toThrow("固定序列不足");
  expect(initial.pending).toBe("4");
  expect(initial.draft.rolls).toEqual([]);
  const t = act(mod, { ...initial, pending: "6 8 4 3" }, table("supplies"));
  expect(t.pending).toBe("4 3");
  expect(t.draft.snapshot.values.rations).toBe(7);
  expect(t.draft.snapshot.remaining).toBe(14);
  const old = remember(mod, t);
  p.def.rules.pool.budgetRoll!.multiplier = 3;
  const updated = replay((await compile(p)).mod, old);
  expect(updated.issue).toBe("");
  expect(updated.differences).toContainEqual({
    label: "历练点 · 预算",
    before: 14,
    after: 20,
  });
  const [, , first, second] = rollRules(p.def.rules);
  [first.skill, second.skill] = [second.skill, first.skill];
  const changed = replay((await compile(p)).mod, old);
  expect(changed.issue).toContain("掷骰项");
  expect(changed.trial.draft.rolls).toEqual([]);
  expect(changed.trial.pending).toBe("6 8 4 3");
});

it("finds exactly reachable totals for keep groups, sums and products without consuming any random faces", () => {
  const faces = [1, 2, 3, 4];
  const products = new Set<number>();
  for (const a of faces)
    for (const b of faces)
      for (const c of faces)
        for (const d of faces) {
          const input = [a, b, c, d];
          products.add(
            evaluateDice("2d4kh1*(1d4+1)+1d4", () => input.shift()!).total,
          );
        }
  expect(budgetRollTotals("2d4kh1*(1d4+1)+1d4")).toEqual(
    [...products].sort((a, b) => a - b),
  );
  expect(budgetRollTotals("4d6kl2")).toEqual(
    Array.from({ length: 11 }, (_, i) => i + 2),
  );
  expect(budgetRollTotals("d3*d3")).toEqual([1, 2, 3, 4, 6, 9]);
  expect(budgetRollTotals("0*(90d1000+99)+d2")).toEqual([1, 2]);
  expect(budgetRollTotals("10d1000").at(-1)).toBe(10000);
  expect(() => budgetRollTotals("11d1000")).toThrow("10000");
  expect(() => budgetRollTotals("1d6/2")).toThrow();
  expect(() => budgetRollTotals("1d6!")).toThrow();
  const draw = vi.fn(() => 1);
  expect(() => evaluateDice("1d6 +", draw)).toThrow();
  expect(draw).not.toHaveBeenCalled();
  expect(evaluateDice("-(d4+3)/2 - 2", draw).total).toBe(-4);
  const sequence = [6, 6, 2];
  expect(evaluateDice("d6!", () => sequence.shift()!).total).toBe(14);
});

it("checks spend-all feasibility for internal gaps as well as endpoints, without assuming a continuous roll range", async () => {
  const { def: d } = sample();
  const pool = d.rules.pool;
  pool.pricing = [{ from: 1, cost: 2 }];
  pool.budget = 0;
  pool.budgetRoll!.multiplier = 1;
  const roll = rollRules(d.rules).find((r) => r.target === "suppliesRoll")!;
  roll.expression = "1d3+1";
  expect(budgetRange(d.rules, pool)).toMatchObject({ min: 2, max: 4 });
  expect(checkProject(d)).toContain("预算为 3 点时无法用完");
  expect(() => validate(d)).toThrow("预算为 3 点时无法用完");
  roll.expression = "(2d6+6)*5";
  pool.pricing[0].cost = 5;
  expect(possibleBudgets(d.rules, pool)).toEqual([
    40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90,
  ]);
  expect(checkProject(d)).toBe("");
  pool.targets = [{ skill: "climb", max: 12 }];
  expect(checkProject(d)).toContain("预算为 65 点时无法用完");
  d.rules.validation.spendAll = false;
  expect(checkProject(d)).toBe("");
  pool.budgetRoll!.multiplier = 1000;
  expect(checkProject(d)).toContain("超过 10000");
  expect(
    firstUnspendable(
      { pricing: [{ from: 1, cost: 3 }] },
      [10000],
      [3, 6, 9999, 10000],
    ),
  ).toBe(10000);
  expect(firstUnspendable({}, [3, 4], [1, 3, 7, 10])).toBe(10);
});

it("keeps roll budgets versioned, required, placed upstream, and protected from dangling references", async () => {
  const p = sample(),
    d = p.def,
    pool = d.rules.pool;
  expect(d.manifest.specVersion).toBe("0.2.7");
  const { mod, bytes } = await compile(unpackProject(packProject(p)));
  expect(mod.rules.pool.budgetRoll).toEqual(pool.budgetRoll);
  expect((await fromMod(bytes)).def.rules.pool.budgetRoll).toEqual(
    pool.budgetRoll,
  );
  d.manifest.specVersion = "0.2.6";
  expect(() => validate(d)).toThrow("specVersion");
  expect(() => packProject(p)).toThrow();
  d.manifest.specVersion = "0.2.7";
  const link = pool.budgetRoll!;
  link.target = "rations";
  expect(checkProject(d)).toContain("有效的预算骰点");
  link.target = "suppliesRoll";
  const source = d.model.fields.find((f) => f.id === link.target)!;
  source.required = false;
  expect(checkProject(d)).toContain("必填掷骰");
  source.required = true;
  const components = d.pages[0].components;
  const [component] = components.splice(
    components.findIndex((c) => c.type === "roll" && c.bind === link.target),
    1,
  );
  removeDefinition(d, component);
  expect(d.model.fields).toContain(source);
  d.pages[2].components.push(component);
  expect(checkProject(d)).toContain("同页或之前");
  d.pages[0].components.push(component);
  expect(checkProject(d)).toBe("");
});

it("recalculates priced budgets, guards worst-case rerolls before drawing, and verifies historical budgets after a refund and backup", async () => {
  const p = sample(),
    pool = p.def.rules.pool;
  pool.pricing = [{ from: 1, cost: 2 }];
  const { mod, bytes } = await compile(p);
  const rule = rollRules(mod.rules).find((r) => r.target === "suppliesRoll")!;
  let state = create(mod, "priced");
  const draw = vi.fn(() => 6);
  function send(a: Action) {
    state = dispatch(
      mod,
      state,
      {
        ...a,
        draftId: state.draftId,
        actionId: "r" + state.revision,
        expectedRevision: state.revision,
      },
      draw,
    ).draft;
  }
  send(name);
  send(page);
  send(next);
  expect(state.snapshot.values.rations).toBe(7);
  expect(budgetFor(mod.rules, pool, state.rolls)).toBe(14);
  expect(() => send(purchase(8))).toThrow("POOL_INSUFFICIENT");
  send(purchase(6));
  expect(balance(mod.rules, state, pool)).toBe(2);
  send(back);
  const old = state;
  expect(rerollProblem(mod.rules, state, rule)).toContain("至少退回 8 点");
  draw.mockClear().mockReturnValue(1);
  expect(() => send(repeat)).toThrow("至少退回 8 点");
  expect(draw).not.toHaveBeenCalled();
  expect(state).toBe(old);
  send(next);
  send(purchase(1));
  send(back);
  send(repeat);
  send(next);
  expect(draw).toHaveBeenCalledTimes(1);
  expect(budgetFor(mod.rules, pool, state.rolls)).toBe(4);
  expect(state.snapshot.remaining).toBe(2);
  send(purchase(2));
  send(next);
  send(next);
  expect(state.purchases?.map((e) => [e.sourceAttempt, e.delta])).toEqual([
    [1, 12],
    [1, -10],
    [2, 2],
  ]);
  verifyDraft(mod, state);
  const copy = unpackCharacter(packCharacter(state, true, bytes));
  await verifyBackup(copy, bytes);
  expect(copy.draft.snapshot).toEqual(state.snapshot);
  for (const mutate of [
    (d: Draft) => delete d.purchases![0].sourceAttempt,
    (d: Draft) => (d.purchases![0].sourceAttempt = 2),
    (d: Draft) => (d.purchases![1].sourceAttempt = 2),
    (d: Draft) => (d.purchases![2].sourceAttempt = 3),
  ]) {
    const altered = structuredClone(copy.draft);
    mutate(altered);
    expect(() => verifyDraft(mod, altered)).toThrow("SAVE_PURCHASE_INVALID");
  }
});

it("uses the chosen result across multiple pools, including before the first roll and when the higher result is kept", async () => {
  const p = sample(),
    d = p.def;
  const rule = rollRules(d.rules).find((r) => r.target === "suppliesRoll")!;
  rule.keep = "highest";
  rule.rerolls = 2;
  d.rules.extraPools = [
    {
      ...structuredClone(d.rules.pool),
      label: "机动点",
      id: "flex",
      budget: 0,
      spendAll: false,
    },
  ];
  d.pages[0].components.push(
    { type: "pool", bind: "training" },
    { type: "pool", bind: "flex" },
  );
  const { mod } = await compile(p);
  let t = newTrial(mod);
  expect(t.draft.snapshot.pools?.map((p) => p.remaining)).toEqual([0, 0]);
  expect(() => act(mod, t, purchase(1))).toThrow("预算来源掷骰");
  t = act(mod, t, table("supplies"), () => 4);
  expect(t.draft.snapshot.pools?.map((p) => p.remaining)).toEqual([10, 8]);
  t = act(mod, t, purchase(10));
  t = act(mod, t, purchase(8, "flex"));
  expect(t.draft.snapshot.values.climb).toBe(18);
  t = act(mod, t, repeat, () => 1);
  expect(t.draft.snapshot.pools?.map((p) => p.remaining)).toEqual([0, 0]);
  t = act(mod, t, repeat, () => 6);
  expect(t.draft.snapshot.pools?.map((p) => p.remaining)).toEqual([4, 4]);
  expect(t.draft.snapshot.values.rations).toBe(7);
  verifyDraft(mod, t.draft);
  const altered = structuredClone(t.draft);
  altered.allocations!.flex.climb = 13;
  expect(() => verifyDraft(mod, altered)).toThrow("SAVE_ALLOCATION_INVALID");
  expect(poolRules(mod.rules)[1].budget).toBe(0);
});
