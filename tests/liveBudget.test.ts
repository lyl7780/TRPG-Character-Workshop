import { expect, it, describe } from "vitest";
import {
  compile,
  fromMod,
  packProject,
  unpackProject,
  checkProject,
} from "../src/studio/project";
import { starterProject } from "../src/studio/start";
import templates from "../templates/studio.json" with { type: "json" };
import { pointSources } from "../examples/author/pointSources";
import { type Mod } from "../src/contracts";
import {
  act,
  newTrial,
  type Trial,
  remember,
  replay,
} from "../src/studio/trial";
import { problems, verifyDraft, checkReview, type Action } from "../src/engine";
import { balance, fundedBudget, poolRules } from "../src/mechanics";
import { poolBounds, allocationAdvice } from "../src/limits";
import { selection } from "../src/data";
import { branchIssues } from "../src/routes";
import { addChargePool } from "../src/studio/components";
import { bindTable, rowUses, tableUses } from "../src/studio/records";
import { cardUses } from "../src/studio/cardDesign";
import {
  projectIndex,
  rowKey,
  searchProject,
} from "../src/studio/projectIndex";
import { capture, playCase } from "../src/studio/trialCases";
import { packCases, unpackCases } from "../src/studio/caseArchive";
import { inspectBudget } from "../src/sourceReport";
import { visibleSections } from "../src/characterSheet";
import { packCharacter, unpackCharacter, verifyBackup } from "../src/backup";
import { testValue } from "../src/characterTests";
import { validate } from "../src/loader";
const sample = () => starterProject(templates.liveBudget);
const go = (m: Mod, t: Trial, ...actions: Action[]) =>
  actions.reduce(
    (s, a) =>
      act(m, s, a, () => {
        throw Error("unexpected roll");
      }),
    t,
  );
const next: Action = { action: "exit", payload: { port: "confirm" } };
const back: Action = { action: "exit", payload: { port: "back" } };
const roll: Action = { action: "roll", payload: { target: "inspiration" } };
const again: Action = { action: "reroll", payload: { target: "inspiration" } };
const choose = (value: string, target = "role"): Action => ({
  action: "choice.set",
  payload: { target, value },
});
const pay = (
  amount: number,
  target = "investigate",
  pool = "training",
): Action => ({ action: "allocation.set", payload: { pool, target, amount } });
const name: Action = {
  action: "input.set",
  payload: { target: "name", value: "闻潮" },
};
const start = (m: Mod, pending = "5 4 1 1") =>
  go(
    m,
    { ...newTrial(m), pending, mode: "fixed" },
    name,
    choose("observer"),
    roll,
    next,
  );
const spend = (m: Mod) => go(m, start(m), pay(5), pay(39, "note"));
const restore = async (m: Mod, bytes: Uint8Array, t: Trial, final = false) => {
  verifyDraft(m, t.draft);
  const backup = unpackCharacter(packCharacter(t.draft, final, bytes));
  await verifyBackup(backup, bytes);
  return { ...t, draft: backup.draft };
};
describe("Final value budgets and live allocation bounds", () => {
  it("keeps the original roll-based 240 and chooses the enhanced 260 only on explicit opt-in", async () => {
    const p = pointSources();
    const first = (await compile(p)).mod;
    const run = (m: Mod) =>
      go(
        m,
        { ...newTrial(m), mode: "fixed", pending: "60 55" },
        name,
        { action: "roll", payload: { target: "raw" } },
        choose("raise", "check"),
        pay(2, "reading"),
      );
    expect(run(first).draft.snapshot.remaining).toBe(238);
    const pool = p.def.rules.pool;
    delete pool.budgetRoll;
    pool.budgetRecords = [{ record: "edu", multiplier: 4 }];
    expect(() => packProject(p)).toThrow();
    p.def.manifest.specVersion = "0.2.21";
    const { mod, bytes } = await compile(unpackProject(packProject(p)));
    expect((await fromMod(bytes)).def.rules).toEqual(mod.rules);
    const t = run(mod);
    expect(inspectBudget(mod, t.draft, pool)).toMatchObject({
      budget: 260,
      remaining: 258,
      records: [{ record: "edu", total: 65 }],
    });
    expect(
      visibleSections(mod, mod.model.sheet!, t.draft).at(-1)?.values[0].meter,
    ).toEqual({ remaining: 258, budget: 260 });
    expect(
      go(mod, t, { action: "reroll", payload: { target: "raw" } }).draft
        .snapshot.remaining,
    ).toBe(238);
    await restore(mod, bytes, t);
    pool.budgetRecords = [{ record: "calculated", multiplier: 1 }];
    const derived = (await compile(p)).mod;
    expect(run(derived).draft.snapshot.remaining).toBe(258);
  });
  it("restores a deficit, permits incremental refunds, and replays purchases against their original inputs", async () => {
    const { mod: m, bytes } = await compile(sample());
    expect(m.manifest.specVersion).toBe("0.2.21");
    const t = spend(m);
    expect(t.draft.snapshot.values).toMatchObject({
      insight: 11,
      investigate: 7,
      note: 40,
    });
    expect(t.draft.snapshot.remaining).toBe(0);
    const shifted = go(m, t, back, choose("scribe"), next);
    expect(shifted.draft.ledger).toEqual(t.draft.ledger);
    expect(shifted.draft.snapshot.remaining).toBe(-8);
    expect(problems(m, shifted.draft).join(" ")).toMatch(
      /退回 8 点.*调查.*超出上限 3/,
    );
    expect(problems(m, shifted.draft).join(" ")).not.toContain("剩余的 -");
    expect(() => go(m, shifted, pay(40, "note"))).toThrow("POOL_INSUFFICIENT");
    const review = go(m, shifted, next);
    expect(() => go(m, review, next)).toThrow("退回 8");
    expect(checkReview(m, review.draft)?.steps.map((s) => s.id)).toContain(
      "step1",
    );
    const partial = go(
      m,
      await restore(m, bytes, review),
      { action: "check.return", payload: { target: "step1" } },
      pay(4),
    );
    expect(partial.draft.snapshot.remaining).toBe(-7);
    const fixed = go(
      m,
      await restore(m, bytes, partial),
      pay(2),
      pay(34, "note"),
      next,
      next,
    );
    expect(fixed.draft.snapshot.remaining).toBe(0);
    expect(fixed.draft.rolls).toHaveLength(1);
    expect(fixed.draft.purchases?.map((p) => p.budgetAtPurchase)).toEqual([
      44, 44, 36, 36, 36,
    ]);
    await restore(m, bytes, fixed, true);
    const corrupt = structuredClone(fixed.draft);
    corrupt.choiceChanges![0].rows = ["scribe"];
    expect(() => verifyDraft(m, corrupt)).toThrow("SAVE_PURCHASE_INVALID");
    const altered = structuredClone(fixed.draft);
    altered.purchases![0].budgetAtPurchase = 36;
    expect(() => verifyDraft(m, altered)).toThrow("SAVE_PURCHASE_INVALID");
  });
  it("retains a single applied roll after a smaller reroll, a refund and a choice reversal", async () => {
    const { mod: m, bytes } = await compile(sample());
    const reduced = go(m, spend(m), back, again, next);
    expect(reduced.draft.snapshot.remaining).toBe(-28);
    expect(reduced.draft.rolls.map((r) => r.total)).toEqual([9, 2]);
    const corrected = go(
      m,
      await restore(m, bytes, reduced),
      pay(11, "note"),
      back,
      choose("scribe"),
      choose("observer"),
      next,
      next,
      next,
    );
    expect(corrected.draft.snapshot.remaining).toBe(0);
    await restore(m, bytes, corrected, true);
  });
  it("applies a floor to each eligible row and can raise a static cap under a previous selection", async () => {
    const p = sample();
    const pool = p.def.rules.pool;
    pool.targets = [
      { skill: "investigate", max: 3 },
      { skill: "note", min: 2 },
    ];
    const { mod: m } = await compile(p);
    const t = start(m);
    expect(problems(m, t.draft).join(" ")).toMatch(
      /调查.*下限 2.*记录.*下限 2/,
    );
    expect(() => go(m, t, pay(6))).toThrow("ALLOCATION_LIMIT");
    expect(go(m, t, pay(5)).draft.ledger.investigate).toBe(5);
    const lowered = go(m, t, back, choose("scribe"), next);
    expect(() => go(m, lowered, pay(3))).toThrow("ALLOCATION_LIMIT");
    expect(poolBounds(m, pool, lowered.draft)("investigate")).toMatchObject({
      min: 0,
      max: 2,
    });
  });
  it("allows actual zero, waits for an unrolled source and shows invalid budgets without issuing points", async () => {
    const p = sample();
    p.def.rules.roll.expression = "1d6*0";
    p.def.rules.effects[0].add = -1;
    const { mod: m } = await compile(p);
    const d = newTrial(m).draft;
    const test = {
      type: "remaining",
      source: "training",
      op: "eq",
      value: 0,
    } as const;
    const readings = (t: Trial) =>
      remember(m, t)
        .recording.expected.filter((r) => r.key.startsWith("pool:training"))
        .map((r) => r.value);
    expect(readings(newTrial(m))).toEqual(["待掷骰", "待掷骰"]);
    expect(testValue(m, d, test)).toBeUndefined();
    const bad = start(m);
    expect(problems(m, bad.draft).join(" ")).toContain("超出 0 至 10000");
    expect(readings(bad)).toEqual(["预算异常", "预算异常"]);
    expect(() => go(m, bad, pay(1))).toThrow();
    const zero = go(m, bad, back, choose("scribe"), next);
    expect(testValue(m, zero.draft, test)).toBe(0);
    expect(inspectBudget(m, zero.draft, m.rules.pool).budget).toBe(0);
    expect(readings(zero)).toEqual([0, 0]);
  });
  it("rejects missing sources, invalid ranges, self-funding and indirect cycles before publishing", () => {
    const p = sample(),
      d = p.def,
      pool = d.rules.pool;
    const invalid = (part: Partial<typeof pool>, match: RegExp) => {
      const copy = structuredClone(d);
      Object.assign(copy.rules.pool, part);
      expect(checkProject(copy)).toMatch(match);
      expect(() => validate(copy)).toThrow();
    };
    invalid({ budgetRecords: [{ record: "gone", multiplier: 1 }] }, /失效/);
    invalid({ budgetRecords: [{ record: "note", multiplier: 1 }] }, /循环/);
    invalid(
      { budgetRecords: [...pool.budgetRecords!, ...pool.budgetRecords!] },
      /一次/,
    );
    invalid({ limits: [{ table: "study", min: 5, max: 2 }] }, /下限/);
    invalid({ limits: [{ table: "missing", min: 1 }] }, /失效/);
    invalid(
      {
        limits: [
          {
            record: "note",
            max: 0,
            when: {
              source: "role",
              row: "missing",
              table: "posts",
              expected: true,
            },
          },
        ],
      },
      /失效/,
    );
    d.rules.modifiers = [
      {
        id: "self",
        target: "insight",
        label: "循环",
        when: "1==1",
        amount: "remaining",
      },
    ];
    expect(checkProject(d)).toContain("循环");
    d.rules.modifiers[0].sourceRecord = "investigate";
    d.rules.modifiers[0].amount = "source";
    expect(checkProject(d)).toContain("循环");
  });
  it("keeps linked prices, grouped charges, and refunds consistent when the payer itself loses funding", async () => {
    const p = sample(),
      d = p.def;
    const owner = d.rules.pool;
    owner.budget = 20;
    delete owner.budgetRecords;
    d.rules.validation.spendAll = false;
    owner.pricing = [
      { from: 1, cost: 1 },
      { from: 3, cost: 2 },
    ];
    addChargePool(d, owner.id, "行程", 0);
    const payer = d.rules.extraPools![0];
    payer.budgetRecords = [{ record: "insight", multiplier: 1 }];
    Object.assign(owner.jointCosts![0], {
      cost: 2,
      unit: { size: 2, rounding: "ceil" },
    });
    const { mod: m, bytes } = await compile(p);
    const t = go(m, start(m), pay(5), pay(4, "note"));
    expect(t.draft.snapshot.pools?.map((p) => p.remaining)).toEqual([6, 1]);
    const changed = go(m, t, back, choose("scribe"), next);
    expect(problems(m, changed.draft).join(" ")).toMatch(
      /超出上限 3 级.*行程.*退回 1 点/,
    );
    const one = go(m, changed, pay(4));
    expect(one.draft.snapshot.pools?.map((p) => p.remaining)).toEqual([8, 1]);
    const fixed = go(m, await restore(m, bytes, one), pay(2), next, next);
    expect(fixed.draft.snapshot.pools?.map((p) => p.remaining)).toEqual([
      12, 3,
    ]);
    expect(
      fixed.draft.purchases?.map((e) => [e.delta, e.charges?.[0].delta]),
    ).toEqual([
      [8, 6],
      [6, 4],
      [-2, -2],
      [-4, -2],
    ]);
    await restore(m, bytes, fixed, true);
  });
  it("tracks upstream purchases and formula reads of the live balance regardless of table order", async () => {
    const p = sample(),
      d = p.def,
      pool = d.rules.pool;
    const source = d.tables.collections!.find((t) => t.id === "traits")!;
    delete source.noAllocation;
    source.rows.unshift({
      id: "balanceScore",
      name: "可用值",
      description: "",
      base: 0,
    });
    d.rules.extraPools = [
      {
        id: "prep",
        label: "筹备",
        budget: 4,
        spendAll: false,
        table: "traits",
        targets: [{ skill: "insight" }],
      },
    ];
    d.pages[0].components.push({ type: "pool", bind: "prep" });
    d.rules.modifiers = [
      {
        id: "show",
        label: "剩余",
        target: "balanceScore",
        when: "1==1",
        amount: "remaining",
      },
    ];
    d.rules.validation.spendAll = false;
    const { mod: m, bytes } = await compile(p);
    const t = go(
      m,
      start(m),
      back,
      pay(3, "insight", "prep"),
      next,
      pay(4),
      pay(48, "note"),
    );
    expect(t.draft.snapshot.values).toMatchObject({
      insight: 14,
      balanceScore: 4,
    });
    const shifted = go(m, t, back, pay(0, "insight", "prep"), next);
    expect(shifted.draft.snapshot.values.balanceScore).toBe(-8);
    const fixed = go(
      m,
      await restore(m, bytes, shifted),
      pay(40, "note"),
      next,
      next,
    );
    expect(
      testValue(m, fixed.draft, {
        type: "remaining",
        source: pool.id,
        op: "eq",
        value: 0,
      }),
    ).toBe(0);
    expect(fixed.draft.purchases?.map((v) => v.budgetAtPurchase)).toEqual([
      undefined,
      56,
      56,
      undefined,
      44,
    ]);
    await restore(m, bytes, fixed, true);
    d.rules.extraPools[0].budgetRecords = [
      { record: "balanceScore", multiplier: 1 },
    ];
    expect(checkProject(d)).toContain("循环");
  });
  it("honours both a raw die and several final records without counting a repeated roll as a second result", async () => {
    const p = sample(),
      d = p.def,
      pool = d.rules.pool;
    d.tables
      .collections!.find((t) => t.id === "traits")!
      .rows.push({ id: "focus", name: "专注", description: "", base: 2 });
    pool.budget = 1;
    pool.budgetRoll = { target: "inspiration", multiplier: 2 };
    pool.budgetRecords!.push({ record: "focus", multiplier: 3 });
    const { mod: m, bytes } = await compile(p);
    const fresh = newTrial(m).draft;
    expect(
      fundedBudget(m.rules, pool, [], fresh.snapshot.values),
    ).toBeUndefined();
    expect(inspectBudget(m, fresh, pool).missing).toEqual(["灵感骰点"]);
    const t = go(m, start(m), pay(5), pay(55, "note"));
    expect(balance(m.rules, t.draft, pool)).toBe(9);
    const changed = go(m, t, back, again, next);
    expect(inspectBudget(m, changed.draft, pool)).toMatchObject({
      budget: 27,
      remaining: -33,
    });
    await restore(m, bytes, go(m, changed, pay(22, "note"), next, next), true);
  });
  it("intersects matching multi-select limits, handles explicit zero and detects incompatible bounds in either order", async () => {
    const p = sample(),
      d = p.def,
      pool = d.rules.pool;
    const f = selection(d, "role")!;
    f.maxSelections = 2;
    const limits = pool.limits!;
    limits[2].max = 1;
    limits.push({
      record: "note",
      max: 0,
      when: { source: "role", table: "posts", row: "scribe", expected: false },
    });
    d.rules.validation.spendAll = false;
    const { mod: m, bytes } = await compile(p);
    const t = start(m);
    expect(() => go(m, t, pay(1, "note"))).toThrow("ALLOCATION_LIMIT");
    const both = go(m, t, pay(2), back, choose("scribe"), next);
    expect(problems(m, both.draft).join(" ")).toContain("下限 2 高于上限 1");
    const check = () => poolBounds(d, pool, both.draft)("investigate");
    expect(check()).toMatchObject({ min: 2, max: 1 });
    limits.reverse();
    expect(check()).toMatchObject({ min: 2, max: 1 });
    const corrected = go(
      m,
      await restore(m, bytes, both),
      pay(1),
      back,
      choose("observer"),
      next,
      pay(3, "note"),
      next,
      next,
    );
    expect(corrected.draft.choiceChanges?.map((e) => e.rows)).toEqual([
      ["observer"],
      ["observer", "scribe"],
      ["scribe"],
    ]);
    await restore(m, bytes, corrected, true);
  });
  it("replays automatic lookup and deck decisions at the right time without recording manual choices", async () => {
    for (const mode of ["lookup", "deck"]) {
      const p = sample(),
        d = p.def;
      const role = selection(d, "role")!;
      const lookup = mode === "lookup";
      if (lookup) {
        d.rules.roll.expression = "1d2";
        role.lookup = { mode: "order", roll: "inspiration" };
      } else role.deck = { scope: "table", empty: "stop", redraws: 1 };
      const { mod: m, bytes } = await compile(p);
      const fresh: Trial = {
        ...newTrial(m),
        pending: lookup ? "1 2" : "1 5 4 1",
        mode: "fixed",
      };
      const selected = lookup
        ? go(m, fresh, name, roll)
        : go(
            m,
            fresh,
            name,
            { action: "deck.draw", payload: { target: "role" } },
            roll,
          );
      expect(selected.draft.inputs.role).toBe("observer");
      const first = go(
        m,
        selected,
        next,
        pay(5),
        pay(lookup ? 7 : 39, "note"),
        back,
      );
      const changed = go(
        m,
        first,
        lookup ? again : { action: "deck.redraw", payload: { target: "role" } },
        next,
      );
      expect(changed.draft.inputs.role).toBe("scribe");
      expect(changed.draft.choiceChanges).toBeUndefined();
      expect(changed.draft.snapshot.remaining).toBe(lookup ? -4 : -8);
      const done = go(
        m,
        await restore(m, bytes, changed),
        pay(2),
        pay(lookup ? 6 : 34, "note"),
        next,
        next,
      );
      expect(done.draft.purchases?.map((p) => p.budgetAtPurchase)).toEqual(
        lookup ? [12, 12, 8, 8] : [44, 44, 36, 36],
      );
      await restore(m, bytes, done, true);
    }
  });
  it("pauses a live account off route and reuses its original roll and purchase on return", async () => {
    const p = starterProject(templates.branchJourney),
      d = p.def;
    d.manifest.specVersion = "0.2.21";
    const pool = d.rules.pool;
    d.tables
      .collections!.find((t) => t.id === "abilities")!
      .rows.push({ id: "tide", name: "潮位", description: "", base: 0 });
    d.rules.extraRolls![0].skill = "tide";
    pool.budget = 0;
    pool.budgetRecords = [{ record: "tide", multiplier: 2 }];
    pool.limits = [
      {
        record: "rowBoat",
        min: 2,
        max: 6,
        when: { source: "path", table: "routes", row: "river", expected: true },
      },
    ];
    const { mod: m, bytes } = await compile(p);
    const takeRiver = choose("river", "path");
    const river = go(
      m,
      { ...newTrial(m), mode: "fixed", pending: "3 6 5" },
      name,
      takeRiver,
      next,
      { action: "input.set", payload: { target: "channel", value: "南岸" } },
      { action: "roll", payload: { target: "waterDie" } },
      pay(4, "rowBoat", "riverPool"),
    );
    expect(river.draft.snapshot.remaining).toBe(2);
    const hill = go(
      m,
      river,
      back,
      choose("hill", "path"),
      next,
      choose("rope", "tools"),
      { action: "input.set", payload: { target: "hillNote", value: "松林" } },
      { action: "roll", payload: { target: "hillDie" } },
    );
    expect(hill.draft.snapshot.values).toMatchObject({
      tide: 0,
      rowBoat: 1,
      climb: 14,
    });
    expect(problems(m, hill.draft)).toEqual([]);
    await restore(m, bytes, go(m, hill, next, next), true);
    const resumed = go(m, await restore(m, bytes, hill), back, takeRiver, next);
    expect(resumed.draft.snapshot.remaining).toBe(2);
    expect(resumed.draft.snapshot.values).toMatchObject({
      tide: 3,
      rowBoat: 5,
      climb: 1,
    });
    expect(resumed.draft.rolls).toHaveLength(2);
    const done = go(m, resumed, pay(6, "rowBoat", "riverPool"), next, next);
    await restore(m, bytes, done, true);
    pool.budgetRecords = [{ record: "climb", multiplier: 1 }];
    expect(
      branchIssues(d)
        .map((v) => v.message)
        .join(" "),
    ).toContain("山路骰点");
  });
  it("checks the total cost of minima, ceiling gaps, invalid final multipliers and placement before publication", async () => {
    const p = sample(),
      d = p.def,
      pool = d.rules.pool;
    delete pool.budgetRecords;
    pool.budget = 5;
    pool.pricing = [{ from: 1, cost: 2 }];
    pool.limits = [{ table: "study", min: 1, max: 4 }];
    expect(checkProject(d)).toContain("无法同时满足");
    d.rules.validation.spendAll = false;
    pool.budget = 3;
    expect(checkProject(d)).toContain("下限至少需要 4 点");
    pool.budget = 4;
    expect(checkProject(d)).toBe("");
    const { mod: m } = await compile(p);
    const t = go(m, start(m), pay(2));
    const advice = allocationAdvice(
      poolRules(m.rules)[0],
      t.draft.snapshot.skills.filter((r) => r.id !== "insight"),
      poolBounds(m, pool, t.draft),
      t.draft.ledger,
      0,
      [],
      false,
    );
    expect(advice).toContain("退回至少 2 点");
    pool.budgetRecords = [{ record: "insight", multiplier: 10000 }];
    expect(checkProject(d)).toContain("始终超出");
    pool.budgetRecords[0].multiplier = 1;
    const control = d.pages[0].components.pop()!;
    d.pages[2].components.unshift(control);
    expect(
      branchIssues(d)
        .map((i) => i.message)
        .join(" "),
    ).toContain("灵感骰点");
    expect(() => validate(d)).toThrow();
  });
  it("indexes and protects budget and range references under table and record edits", () => {
    const p = sample(),
      d = p.def;
    const table = (id: string) =>
      d.tables.collections!.find((t) => t.id === id)!;
    const post = table("posts");
    expect(rowUses(d, post, post.rows[1])).toContain("分配范围 · 研习点");
    expect(rowUses(d, table("traits"), table("traits").rows[0])).toContain(
      "最终值预算 · 研习点",
    );
    expect(tableUses(d, table("study"))).toContain("分配范围 · 研习点");
    expect(cardUses(d, { kind: "field", id: "role" })).toContain(
      "分配范围 · 研习点",
    );
    bindTable(d, "role", "study");
    expect(selection(d, "role")?.table).toBe("posts");
    const index = projectIndex(p);
    expect(
      index.uses.get(rowKey("posts", "scribe"))?.get("pool:training")?.reason,
    ).toContain("上下限条件");
    expect(
      index.uses.get(rowKey("traits", "insight"))?.get("pool:training")?.reason,
    ).toContain("最终值预算");
    expect(
      searchProject(index, "最终值预算").some(
        (item) => item.key === "pool:training",
      ),
    ).toBe(true);
  });
  it("round trips stopped cases, compares live budget readings and flags a newly rejected purchase", async () => {
    const p = sample(),
      d = p.def;
    const { mod: m } = await compile(p);
    const trial = go(m, spend(m), back, choose("scribe"), next);
    const sampleCase = capture(m, trial, "改选后的欠点");
    const files = packCases([sampleCase], m.lock.id);
    const [data] = unpackCases(files, m.lock.id);
    const replayed = await playCase(
      m,
      { ...data, id: sampleCase.id },
      new AbortController().signal,
    );
    expect(replayed.issue).toBe("");
    expect(replayed.differences).toEqual([]);
    expect(replayed.trial.draft.snapshot.remaining).toBe(-8);
    const saved = remember(m, trial);
    d.rules.pool.budgetRecords![0].multiplier = 5;
    const revised = replay((await compile(p)).mod, saved);
    expect(revised.differences).toContainEqual({
      label: "研习点 · 预算",
      before: 36,
      after: 45,
    });
    d.rules.pool.limits![1].max = 4;
    expect(replay((await compile(p)).mod, saved).issue).toMatch(/第.*步/);
  });
});
