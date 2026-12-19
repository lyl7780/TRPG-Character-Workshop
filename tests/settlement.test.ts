import { it, expect, vi } from "vitest";
import type { Mod } from "../src/contracts";
import {
  type Action,
  type Draft,
  type Request,
  dispatch,
  verifyDraft,
  project,
  problems,
} from "../src/engine";
import {
  budgetRange,
  budgetFor,
  fundedBudget,
  possibleBudgets,
  account,
  poolRules,
  rerollProblem,
  paymentSources,
  balance,
  rollRules,
} from "../src/mechanics";
import { buyingLimit, paidFrom } from "../src/settlement";
import { testValue } from "../src/characterTests";
import { visibleSections } from "../src/characterSheet";
import { branchIssues } from "../src/routes";
import { validate } from "../src/loader";
import { starterProject, starters } from "../src/studio/start";
import {
  compile,
  packProject,
  unpackProject,
  fromMod,
  checkProject,
} from "../src/studio/project";
import {
  type Trial,
  act,
  newTrial,
  replay,
  remember,
} from "../src/studio/trial";
import { addChargePool, removeDefinition } from "../src/studio/components";
import { changes, editDraft } from "../src/revisions";
import {
  verifyBackup,
  verifyCharacter,
  packCharacter,
  unpackCharacter,
} from "../src/backup";

const sample = (name = "联合购点") =>
  starterProject(starters.find((s) => s.name === name)!);
const next: Action = { action: "exit", payload: { port: "confirm" } };
const back: Action = { action: "exit", payload: { port: "back" } };
const page: Action = { action: "roll.page", payload: {} };
const first: Action = { action: "roll", payload: { target: "prepDie" } };
const again = (target = "practiceDie"): Action => ({
  action: "reroll",
  payload: { target },
});
const buy = (amount: number, target = "repair", pool = "study"): Action => ({
  action: "allocation.set",
  payload: { amount, pool, target },
});
const go = (m: Mod, t: Trial, ...steps: Action[]) =>
  steps.reduce(
    (v, a) =>
      act(m, v, a, () => {
        throw Error("unexpected draw");
      }),
    t,
  );
const start = (m: Mod, pending = "2 5 1") =>
  go(
    m,
    { ...newTrial(m), mode: "fixed", pending },
    { action: "input.set", payload: { target: "name", value: "澄霁" } },
  );
const request = (d: Draft, a: Action): Request => ({
  ...a,
  actionId: crypto.randomUUID(),
  draftId: d.draftId,
  expectedRevision: d.revision,
});
const balances = (m: Mod, d: Draft) =>
  poolRules(m.rules).map((p) => balance(m.rules, d, p));

it("combines only adopted rolls, distinguishes missing and zero totals and restores the rules from both author formats", async () => {
  const p = sample(),
    d = p.def;
  expect(d.manifest.specVersion).toBe("0.2.10");
  const copy = unpackProject(packProject(p));
  expect(copy.def.rules).toEqual(d.rules);
  const { mod, bytes } = await compile(copy);
  expect((await fromMod(bytes)).def.rules).toEqual(mod.rules);
  const { rules } = mod;
  expect(budgetRange(rules, rules.pool)).toEqual({
    min: 4,
    max: 15,
    error: "",
  });
  const partial = go(mod, start(mod), first);
  expect(fundedBudget(rules, rules.pool, partial.draft.rolls)).toBeUndefined();
  expect(
    testValue(mod, partial.draft, {
      type: "remaining",
      source: "study",
      op: "eq",
      value: 0,
    }),
  ).toBeUndefined();
  expect(
    visibleSections(mod, mod.model.sheet!, partial.draft)[2].values[0].empty,
  ).toBe(true);
  const both = go(mod, partial, page, next);
  expect(budgetFor(rules, rules.pool, both.draft.rolls)).toBe(10);
  expect(both.draft.rolls.map((v) => v.revision)).toEqual([2, 3]);
  verifyDraft(mod, both.draft);
  d.rules.roll.expression = "1d4*0";
  const zero = (await compile(p)).mod;
  const ready = go(zero, start(zero), page, next);
  expect(fundedBudget(zero.rules, zero.rules.pool, ready.draft.rolls)).toBe(6);
  expect(ready.draft.rolls[0].total).toBe(0);
  verifyDraft(zero, ready.draft);
});
it("convolves sparse outcomes exactly and validates every spend-all budget including middle totals and the 10000 point bound", async () => {
  const p = sample(),
    { rules } = p.def,
    pool = rules.pool;
  delete pool.jointCosts;
  delete pool.pricing;
  delete rules.extraPools;
  p.def.pages[1].components.pop();
  delete p.def.model.sheet;
  rules.validation.spendAll = true;
  pool.budget = 0;
  rules.roll.expression = "1d2*1";
  rules.extraRolls![0].expression = "1d3*4";
  expect(possibleBudgets(rules, pool)).toEqual([6, 8, 10, 12, 14, 16]);
  pool.pricing = [{ from: 1, cost: 2 }];
  expect(checkProject(p.def)).toBe("");
  pool.extraBudgetRolls![0].multiplier = 2;
  expect(possibleBudgets(rules, pool)).toEqual([10, 12, 18, 20, 26, 28]);
  pool.pricing = [{ from: 1, cost: 5 }];
  expect(checkProject(p.def)).toContain("12 点时无法用完");
  pool.extraBudgetRolls![0].multiplier = 833;
  expect(budgetRange(rules, pool).max).toBe(10000);
  expect(possibleBudgets(rules, pool).at(-1)).toBe(10000);
  pool.extraBudgetRolls![0].multiplier++;
  expect(checkProject(p.def)).toContain("超过 10000");
  expect(possibleBudgets(rules, pool)).toEqual([]);
});
it("bounds buys by every purse, rejects an unaffordable secondary charge atomically and makes retries idempotent", async () => {
  const { mod } = await compile(sample());
  const t = go(mod, start(mod), page, next);
  const original = structuredClone(t.draft);
  const dice = vi.fn(() => 1);
  const pool = poolRules(mod.rules)[0];
  expect(
    buyingLimit(pool, 10, 0, 10, paymentSources(mod.rules, t.draft, pool)),
  ).toBe(5);
  expect(() => dispatch(mod, t.draft, request(t.draft, buy(6)), dice)).toThrow(
    "材料」还差 1 点",
  );
  expect(t.draft).toEqual(original);
  const order = request(t.draft, buy(5));
  const a = dispatch(mod, t.draft, order, dice);
  expect(dispatch(mod, a.draft, order, dice).draft).toBe(a.draft);
  expect(a.draft.purchases).toHaveLength(1);
  expect(a.draft.purchases![0]).toMatchObject({
    pool: "study",
    from: 0,
    to: 5,
    delta: 8,
    charges: [{ pool: "supply", delta: 5 }],
  });
  expect(balances(mod, a.draft)).toEqual([2, 0]);
  expect(account(mod.rules, a.draft, "supply")).toEqual({});
  expect(a.draft.snapshot.values.repair).toBe(7);
  expect(() =>
    dispatch(mod, a.draft, request(a.draft, buy(1, "forge")), dice),
  ).toThrow("还差 1 点");
  expect(dice).not.toHaveBeenCalled();
  verifyDraft(mod, a.draft);
});
it("guards only the die being rerolled, refunds each payer and replays the original sequence across a character edit", async () => {
  const { mod, bytes } = await compile(sample());
  const t = go(mod, start(mod), page, next, buy(5), back);
  const [prep, practice] = rollRules(mod.rules);
  expect(rerollProblem(mod.rules, t.draft, prep)).toBe("");
  expect(rerollProblem(mod.rules, t.draft, practice)).toContain(
    "至少退回 2 点",
  );
  const dice = vi.fn(() => 1);
  expect(() => dispatch(mod, t.draft, request(t.draft, again()), dice)).toThrow(
    "至少退回 2 点",
  );
  expect(dice).not.toHaveBeenCalled();
  const alt = go(mod, t, again("prepDie"));
  expect(balances(mod, alt.draft)).toEqual([0, 0]);
  verifyDraft(mod, alt.draft);
  const finished = go(mod, t, next, buy(4), back, again(), next, next, next);
  expect(finished.draft.purchases![1]).toMatchObject({
    delta: -2,
    charges: [{ pool: "supply", delta: -1 }],
  });
  expect(balances(mod, finished.draft)).toEqual([0, 1]);
  expect(finished.draft.snapshot.values.repair).toBe(6);
  verifyCharacter(mod, finished.draft, true);
  await verifyBackup(
    unpackCharacter(packCharacter(finished.draft, true, bytes)),
    bytes,
  );
  const edited = go(
    mod,
    { ...newTrial(mod), draft: editDraft(mod, finished.draft) },
    next,
    buy(2),
    next,
    next,
  );
  expect(balances(mod, edited.draft)).toEqual([4, 3]);
  expect(edited.draft.snapshot.values.repair).toBe(3);
  expect(changes(finished.draft, edited.draft, mod.rules)).toContainEqual({
    label: "修补 · 材料花费",
    before: 4,
    after: 2,
  });
  verifyCharacter(mod, edited.draft, true);
});
it("combines direct spending, rank charges and actual paid-cost charges without compounding or awarding a second rank", async () => {
  const p = sample(),
    { rules } = p.def,
    materials = rules.extraPools![0];
  materials.budget = 10;
  materials.targets = [{ skill: "forge" }];
  rules.extraPools!.push({
    id: "coin",
    label: "货币",
    budget: 15,
    spendAll: false,
    targets: [],
  });
  p.def.pages[1].components.push({ type: "pool", bind: "coin" });
  rules.pool.jointCosts!.push({ pool: "coin", basis: "paid", cost: 2 });
  // A charge paid by the material pool must not cause a third charge.
  materials.jointCosts = [{ pool: "coin", basis: "rank", cost: 1 }];
  rules.modifiers!.push({
    id: "materials",
    target: "repair",
    label: "用料",
    pool: "supply",
    when: "paid >= 4 and spent == 0",
    amount: "2",
  });
  const { mod } = await compile(p);
  const t = go(mod, start(mod), page, next, buy(2, "forge", "supply"), buy(4));
  expect(balances(mod, t.draft)).toEqual([4, 4, 1]);
  expect(paidFrom(mod.rules, t.draft, materials, "repair")).toBe(4);
  expect(t.draft.snapshot.values).toMatchObject({ repair: 8, forge: 3 });
  expect(t.draft.purchases?.at(-1)?.charges).toEqual([
    { pool: "supply", delta: 4 },
    { pool: "coin", delta: 12 },
  ]);
  expect(() => go(mod, t, buy(5))).toThrow("货币」还差 3 点");
  const lower = go(mod, t, buy(1));
  expect(balances(mod, lower.draft)).toEqual([9, 7, 11]);
  expect(lower.draft.purchases?.at(-1)?.charges).toEqual([
    { pool: "supply", delta: -3 },
    { pool: "coin", delta: -10 },
  ]);
  expect(lower.draft.snapshot.values).toMatchObject({ repair: 2, forge: 3 });
  verifyDraft(mod, lower.draft);
  const clear = go(mod, lower, buy(0), buy(0, "forge", "supply"));
  expect(balances(mod, clear.draft)).toEqual([10, 10, 15]);
  verifyDraft(mod, clear.draft);
});
it("rejects forged cost shares, missing purchases, overdrafts, out-of-order dice and cross-version annotations", async () => {
  const { mod } = await compile(sample());
  const t = go(
    mod,
    start(mod),
    page,
    next,
    buy(5),
    buy(4),
    back,
    again(),
    next,
    next,
    next,
  );
  const bad: ((d: Draft) => unknown)[] = [
    (d) => delete d.purchases![0].charges,
    (d) => (d.purchases![1].charges![0].delta = -2),
    (d) => (d.purchases![0].charges![0].pool = "study"),
    (d) => (d.purchases![1].actionId = d.purchases![0].actionId),
    (d) => (d.purchases![0].revision = d.rolls[0].revision!),
    (d) => (d.purchases![1].sourceAttempt = 1),
    (d) => delete d.rolls[0].revision,
    (d) => (d.rolls[2].revision = d.purchases![0].revision),
    (d) => (d.rolls[2].revision = d.rolls[1].revision!),
    (d) => delete d.purchases,
    (d) => {
      d.ledger.repair = 2;
      d.snapshot = project(mod, d);
    },
    (d) => {
      const [a, b] = d.purchases!;
      a.to = b.from = 6;
      a.delta = 10;
      b.delta = -4;
      a.charges![0].delta = 6;
      b.charges![0].delta = -2;
    },
  ];
  for (const change of bad) {
    const copy = structuredClone(t.draft);
    change(copy);
    expect(() => verifyDraft(mod, copy)).toThrow("SAVE_PURCHASE_INVALID");
  }
  const legacy = (await compile(sample("掷骰查表"))).mod;
  const { draft } = go(legacy, start(legacy), page);
  expect(draft.rolls[0].revision).toBeUndefined();
  draft.rolls[0].revision = 2;
  expect(() => verifyDraft(legacy, draft)).toThrow("SAVE_PURCHASE_INVALID");
});
it("detects an unsafe past reroll even if the final result and balance are valid, but honors keep-highest", async () => {
  const p = sample();
  const { mod } = await compile(p);
  const t = go(
    mod,
    start(mod, "2 5 6"),
    page,
    next,
    buy(5),
    buy(4),
    back,
    again(),
  );
  const copy = structuredClone(t.draft);
  copy.purchases![1].revision = copy.rolls[2].revision! + 1;
  copy.revision++;
  expect(() => verifyDraft(mod, copy)).toThrow("SAVE_PURCHASE_INVALID");
  p.def.rules.extraRolls![0].keep = "highest";
  const high = (await compile(p)).mod;
  const kept = go(high, start(high), page, next, buy(5), back, again());
  expect(balances(high, kept.draft)).toEqual([2, 0]);
  verifyDraft(high, kept.draft);
});
it("includes secondary-only expenditure in a shared die's worst-case check and in trial change reports", async () => {
  const p = sample(),
    supply = p.def.rules.extraPools![0];
  supply.budget = 0;
  supply.budgetRoll = { target: "practiceDie", multiplier: 1 };
  const { mod } = await compile(p);
  const t = go(mod, start(mod), page, next, buy(3));
  expect(rerollProblem(mod.rules, t.draft, mod.rules.extraRolls![0])).toContain(
    "材料」至少退回 2 点",
  );
  expect(balances(mod, t.draft)).toEqual([6, 2]);
  const previous = remember(mod, t);
  p.def.rules.pool.jointCosts![0].basis = "paid";
  const change = replay((await compile(p)).mod, previous);
  expect(change.issue).toBe("");
  expect(change.differences).toContainEqual({
    label: "材料 · 修补花费",
    before: 3,
    after: 4,
  });
  p.def.rules.pool.jointCosts![0].cost = 2;
  expect(replay((await compile(p)).mod, previous).issue).toContain("还差 3 点");
});
it("rejects older specs and invalid, duplicate, early and optional links and protects sources when unplaced", () => {
  const p = sample(),
    d = p.def,
    study = d.rules.pool;
  d.manifest.specVersion = "0.2.9";
  expect(() => validate(d)).toThrow("specVersion");
  expect(() => packProject(p)).toThrow();
  d.manifest.specVersion = "0.2.10";
  const secondary = study.extraBudgetRolls![0];
  secondary.target = "prepDie";
  expect(checkProject(d)).toContain("只能添加一次");
  secondary.target = "practiceDie";
  d.model.fields[2].required = false;
  expect(checkProject(d)).toContain("必填掷骰");
  d.model.fields[2].required = true;
  const link = study.jointCosts![0];
  link.pool = "study";
  expect(checkProject(d)).toContain("重复扣费");
  link.pool = "missing";
  expect(() => validate(d)).toThrow("找不到");
  link.pool = "supply";
  study.jointCosts!.push({ ...link });
  expect(checkProject(d)).toContain("不能重复");
  study.jointCosts!.pop();
  const c = d.pages[0].components.pop()!;
  d.pages[2].components.push(c);
  expect(checkProject(d)).toContain("同页或之前");
  d.pages[2].components.pop();
  removeDefinition(d, c);
  expect(d.model.fields.find((f) => f.id === "practiceDie")).toBeDefined();
  d.pages[0].components.push(c);
  d.pages[1].components.pop();
  removeDefinition(d, { type: "pool", bind: "supply" });
  expect(poolRules(d.rules)).toHaveLength(2);
});
it("allows linked balances on separate pages of the same path and rejects charges that could outlive their branch", async () => {
  const p = sample("条件分支"),
    d = p.def;
  d.manifest.specVersion = "0.2.10";
  d.rules.validation.spendAll = false;
  d.rules.pool.jointCosts = [{ pool: "toolsPool", basis: "rank", cost: 1 }];
  d.rules.extraPools = [
    { id: "toolsPool", label: "工具", budget: 2, targets: [], spendAll: false },
  ];
  d.pages[3].components.push({ type: "pool", bind: "toolsPool" });
  expect(
    branchIssues(d)
      .map((v) => v.message)
      .join(),
  ).toContain("完成路线");
  expect(() => validate(d)).toThrow();
  d.pages[2].components.push(d.pages[3].components.pop()!);
  expect(branchIssues(d)).toEqual([]);
  const { mod } = await compile(p);
  const river = go(
    mod,
    start(mod, "3"),
    { action: "choice.set", payload: { target: "path", value: "river" } },
    next,
    page,
    buy(1, "rowBoat", "riverPool"),
  );
  expect(
    river.draft.snapshot.pools?.find((v) => v.id === "toolsPool")?.remaining,
  ).toBe(1);
  const hill = go(
    mod,
    river,
    back,
    { action: "choice.set", payload: { target: "path", value: "hill" } },
    next,
  );
  expect(hill.draft.snapshot.route?.pools).toEqual([]);
  expect(hill.draft.snapshot.values.rowBoat).toBe(1);
  verifyDraft(mod, hill.draft);
  const againRiver = go(
    mod,
    hill,
    back,
    { action: "choice.set", payload: { target: "path", value: "river" } },
    next,
  );
  expect(balances(mod, againRiver.draft)[1]).toBe(1);
  verifyDraft(mod, againRiver.draft);
  const flat = sample();
  flat.def.pages[2].components.push(flat.def.pages[1].components.pop()!);
  await compile(flat);
});
it("prevents unreachable mandatory charges while respecting correlation when two pools use the same die", async () => {
  const p = sample(),
    d = p.def,
    supply = d.rules.extraPools![0];
  delete d.rules.pool.pricing;
  d.rules.validation.spendAll = true;
  expect(checkProject(d)).toContain("联合扣费");
  supply.budget = d.rules.pool.budget;
  supply.budgetRoll = { ...d.rules.pool.budgetRoll! };
  supply.extraBudgetRolls = structuredClone(d.rules.pool.extraBudgetRolls!);
  supply.spendAll = true;
  expect(checkProject(d)).toBe("");
  const { mod } = await compile(p);
  const t = go(mod, start(mod), page, next, buy(10));
  expect(problems(mod, t.draft)).toEqual([]);
  verifyDraft(mod, t.draft);
  d.rules.validation.spendAll = false;
  d.rules.pool.jointCosts![0].cost = 2;
  expect(checkProject(d)).toContain("无法用完");
});
it("mirrors fee-only pools onto reused pages and identifies shortages across price tiers before export", async () => {
  const p = sample("分段购点"),
    d = p.def;
  d.pages[0].components.push({ type: "pool", bind: "study" });
  addChargePool(d, "study", "耗材", 4);
  const extra = d.rules.extraPools![0];
  expect(extra).toMatchObject({
    label: "耗材",
    budget: 4,
    targets: [],
    spendAll: false,
  });
  for (const pg of d.pages)
    expect(pg.components.slice(-2)).toEqual([
      { type: "pool", bind: "study" },
      { type: "pool", bind: extra.id },
    ]);
  expect(checkProject(d)).toContain("至少需要 5 点");
  extra.budget = 5;
  await compile(p);
  const q = sample();
  q.def.rules.extraPools![0].spendAll = true;
  expect(checkProject(q.def)).toContain("无法用完");
});
it("accepts a multi-die check only when every source is available, including the secondary payer, even with split steps", async () => {
  const p = sample(),
    d = p.def;
  const materials = d.rules.extraPools![0];
  delete d.rules.pool.extraBudgetRolls;
  materials.budgetRoll = { target: "practiceDie", multiplier: 1 };
  d.pages[2].components.unshift(
    d.pages[0].components.pop()!,
    d.pages[1].components.pop()!,
  );
  expect(
    branchIssues(d)
      .map((i) => i.message)
      .join(),
  ).toContain("还需先掷出");
  d.pages[1].components.push(d.pages[2].components.shift()!);
  const { mod } = await compile(p);
  const t = go(mod, start(mod), first, next);
  expect(() => go(mod, t, buy(1))).toThrow("材料");
  expect(t.draft.purchases).toBeUndefined();
  const funded = go(mod, t, page, buy(1));
  expect(balances(mod, funded.draft)).toEqual([4, 9]);
  verifyDraft(mod, funded.draft);
});
