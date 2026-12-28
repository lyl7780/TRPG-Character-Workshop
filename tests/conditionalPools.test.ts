import { describe, it, expect } from "vitest";
import templates from "../templates/studio.json" with { type: "json" };
import { starterProject } from "../src/studio/start";
import {
  compile,
  packProject,
  unpackProject,
  fromMod,
  checkProject,
} from "../src/studio/project";
import type { Mod } from "../src/contracts";
import {
  act,
  newTrial,
  type Trial,
  remember,
  replay,
} from "../src/studio/trial";
import {
  dispatch,
  problems,
  verifyDraft,
  checkReview,
  type Draft,
  type Action,
} from "../src/engine";
import { packCharacter, unpackCharacter, verifyBackup } from "../src/backup";
import { activePools, inspectBudget } from "../src/sourceReport";
import { visibleSections } from "../src/characterSheet";
import { changes } from "../src/revisions";
import { reviewBindings, projectFields, preset } from "../src/pdfPlan";
import { templateFields } from "../src/pdf";
import { expedition } from "../examples/cases/mechanisms";
import { poolRules } from "../src/mechanics";
import { poolPauses, gateFields } from "../src/poolActivation";
import { matchesTest, failedChecks, testValue } from "../src/characterTests";
import { numericValue } from "../src/conditionValues";
import { selection } from "../src/data";
import { branchIssues, mandatorySources } from "../src/routes";
import { rowUses, bindTable, tableUses } from "../src/studio/records";
import { cardUses } from "../src/studio/cardDesign";
import {
  projectIndex,
  rowKey,
  searchProject,
} from "../src/studio/projectIndex";
import { capture, playCase } from "../src/studio/trialCases";
import { packCases, unpackCases } from "../src/studio/caseArchive";

const sample = () => starterProject(templates.conditionalPools);
const go = (m: Mod, t: Trial, ...a: Action[]) =>
  a.reduce(
    (state, action) =>
      act(m, state, action, () => {
        throw Error("Unexpected roll");
      }),
    t,
  );
const name: Action = {
  action: "input.set",
  payload: { target: "name", value: "归舟" },
};
const role = (value: string, target = "role"): Action => ({
  action: "choice.set",
  payload: { target, value },
});
const observer = role("observer"),
  scribe = role("scribe");
const next: Action = { action: "exit", payload: { port: "confirm" } };
const back: Action = { action: "exit", payload: { port: "back" } };
const pay = (pool: string, amount: number, target = "survey"): Action => ({
  action: "allocation.set",
  payload: { pool, target, amount },
});
const release = (pool = "special"): Action => ({
  action: "allocation.release",
  payload: { pool },
});
const setup = (m: Mod, split = false) =>
  go(
    m,
    newTrial(m),
    name,
    observer,
    next,
    pay("general", 2),
    ...(split
      ? [pay("special", 2), pay("special", 1, "note")]
      : [pay("special", 3)]),
  );
const switched = (m: Mod) => go(m, setup(m, true), back, scribe, next);
const fix = (m: Mod, t: Trial) =>
  go(m, t, release(), pay("office", 1, "note"), next, next);
const restore = async (m: Mod, bytes: Uint8Array, t: Trial, final = false) => {
  verifyDraft(m, t.draft);
  const backup = unpackCharacter(packCharacter(t.draft, final, bytes));
  await verifyBackup(backup, bytes);
  return { ...t, draft: backup.draft };
};
const hours = (m: Mod, t: Trial) =>
  inspectBudget(
    m,
    t.draft,
    poolRules(m.rules).find((p) => p.id === "hours")!,
  );
describe("Choice-controlled funding", () => {
  it("preserves a shared target, suspends only one grant and resumes without buying again", async () => {
    const p = sample();
    const { mod: m, bytes } = await compile(unpackProject(packProject(p)));
    expect(m.manifest.specVersion).toBe("0.2.22");
    expect((await fromMod(bytes)).def.rules).toEqual(m.rules);
    const a = setup(m);
    expect(a.draft.snapshot.values.survey).toBe(15);
    expect(problems(m, a.draft)).toEqual([]);
    expect(activePools(m, a.draft).map((v) => v.id)).toEqual([
      "general",
      "special",
      "hours",
    ]);
    const b = go(m, a, back, scribe);
    expect(b.draft.snapshot.values.survey).toBe(12);
    expect(b.draft.snapshot.suspended).toEqual(["special"]);
    expect(b.draft.allocations).toEqual(a.draft.allocations);
    expect(b.draft.ledger).toEqual({ survey: 2 });
    expect(hours(m, b)).toMatchObject({ held: 4, paid: 0, remaining: 0 });
    expect(problems(m, b.draft).join(" ")).toMatch(
      /专修点.*暂停.*3 点.*文书点/,
    );
    expect(() => go(m, b, release())).toThrow(/分配页面/);
    const returned = go(
      m,
      await restore(m, bytes, b),
      observer,
      next,
      next,
      next,
    );
    expect(returned.draft.snapshot).toEqual(a.draft.snapshot);
    expect(returned.draft.purchases).toEqual(a.draft.purchases);
    expect(returned.draft.choiceChanges?.map((c) => c.rows)).toEqual([
      ["observer"],
      ["scribe"],
      ["observer"],
    ]);
    expect(hours(m, returned).held).toBe(0);
    await restore(m, bytes, returned, true);
  });
  it("reserves per-item ceil charges, blocks spending twice and releases the whole group atomically", async () => {
    const { mod: m, bytes } = await compile(sample());
    const a = switched(m);
    expect(a.draft.snapshot.values).toMatchObject({ survey: 12, note: 5 });
    expect(() => go(m, a, pay("office", 1, "note"))).toThrow(/工时.*还差 2/);
    expect(() => go(m, a, pay("special", 1))).toThrow("已暂停");
    expect(() => go(m, a, release("general"))).toThrow(/已暂停/);
    const review = go(m, a, next);
    expect(checkReview(m, review.draft)?.steps.map((s) => s.id)).toContain(
      "step1",
    );
    expect(() => go(m, review, next)).toThrow(/请恢复前置选择/);
    const pending = go(m, await restore(m, bytes, review), {
      action: "check.return",
      payload: { target: "step1" },
    });
    const released = go(m, pending, release());
    expect(hours(m, released)).toMatchObject({ remaining: 4, held: 0 });
    const rows = released.draft.purchases!.slice(-2);
    expect(rows.map((r) => [r.target, r.delta, r.charges![0].delta])).toEqual([
      ["note", -1, -2],
      ["survey", -2, -2],
    ]);
    expect(rows[0].actionId).toBe(rows[1].actionId);
    expect(
      rows.every((r) => r.release && r.revision === pending.draft.revision + 1),
    ).toBe(true);
    expect(() => go(m, released, release())).toThrow("没有待退回");
    expect(released.draft.ledger).toEqual(a.draft.ledger);
    const done = go(
      m,
      await restore(m, bytes, released),
      pay("office", 1, "note"),
      next,
      next,
    );
    expect(done.draft.snapshot.values).toMatchObject({ survey: 12, note: 6 });
    expect(hours(m, done).remaining).toBe(2);
    expect(
      visibleSections(m, m.model.sheet!, done.draft)
        .at(-1)
        ?.values.map((v) => v.pool),
    ).toEqual(["general", "office", "hours"]);
    const diff = changes(setup(m).draft, done.draft, m.rules);
    expect(diff).toContainEqual({
      label: "专修点 · 状态",
      before: "启用",
      after: "暂停",
    });
    expect(diff).toContainEqual({
      label: "勘察 · 最终值",
      before: 15,
      after: 12,
    });
    await restore(m, bytes, done, true);
  });
  it("retries do not refund twice and tampering with an intermediate release or its activating choice fails", async () => {
    const { mod: m } = await compile(sample());
    const a = switched(m).draft;
    const req = {
      ...release(),
      actionId: "give-back",
      expectedRevision: a.revision,
      draftId: a.draftId,
    };
    const once = dispatch(m, a, req, () => 1);
    const retry = dispatch(m, once.draft, req, () => 1);
    expect(retry).toEqual(once);
    expect(() =>
      dispatch(m, a, { ...req, expectedRevision: 0 }, () => 1),
    ).toThrow("SAVE_REV_CONFLICT");
    expect(a.allocations?.special).toEqual({ survey: 2, note: 1 });
    const done = fix(m, switched(m)).draft;
    verifyDraft(m, done);
    const attacks: ((copy: Draft) => unknown)[] = [
      (d) => d.purchases!.splice(3, 1),
      (d) => d.purchases![4].revision--,
      (d) => (d.purchases![4].actionId = "another"),
      (d) => (d.purchases![3].target = "survey"),
      (d) => d.purchases![3].charges![0].delta++,
      (d) => d.purchases![3].delta++,
      (d) => delete d.purchases![4].release,
      (d) => (d.purchases![0].release = true),
      (d) => (d.choiceChanges![0].rows = ["scribe"]),
      (d) => (d.choiceChanges![1].revision = d.purchases![3].revision),
    ];
    for (const attack of attacks) {
      const copy = structuredClone(done);
      attack(copy);
      expect(() => verifyDraft(m, copy)).toThrow("SAVE_PURCHASE_INVALID");
    }
    const other = structuredClone(done);
    delete other.snapshot.suspended;
    expect(() => verifyDraft(m, other)).toThrow("SAVE_SNAPSHOT_INVALID");
    const fake = structuredClone(a);
    fake.node = "finish";
    fake.path.push("step2", "finish");
    expect(() => verifyDraft(m, fake)).toThrow();
  });
  it("skips dormant requirements, bonus formulas and zero comparisons while keeping present sources", async () => {
    const p = sample(),
      d = p.def;
    const test = {
      type: "remaining" as const,
      source: "special",
      op: "eq" as const,
      value: 0,
    };
    d.rules.modifiers = [
      {
        id: "spent",
        pool: "special",
        target: "survey",
        label: "专修",
        when: "remaining == 0",
        amount: "spent",
      },
      {
        id: "effort",
        pool: "hours",
        target: "note",
        label: "工时",
        when: "paid > 0",
        amount: "paid",
      },
    ];
    d.rules.validation.checks = [
      { id: "money", test: { ...test, op: "gt" }, message: "需有剩余" },
    ];
    const { mod: m } = await compile(p);
    const a = setup(m, true);
    expect(a.draft.snapshot.values).toMatchObject({ survey: 16, note: 8 });
    expect(matchesTest(m, a.draft, test)).toBe(true);
    expect(failedChecks(m, a.draft)).toHaveLength(1);
    const b = go(m, a, back, scribe, next);
    expect(b.draft.snapshot.values).toMatchObject({ survey: 12, note: 5 });
    expect(testValue(m, b.draft, test)).toBeUndefined();
    expect(
      numericValue(m, b.draft, b.draft.snapshot.values, test),
    ).toBeUndefined();
    expect(matchesTest(m, b.draft, { ...test, op: "ne" })).toBe(false);
    expect(failedChecks(m, b.draft)).toEqual([]);
    const done = fix(m, b);
    expect(done.draft.snapshot.values.note).toBe(8);
    verifyDraft(m, done.draft);
  });
  it("handles an inverted condition on the primary pool with a disabled zero-input route", async () => {
    const p = sample(),
      d = p.def;
    d.rules.pool.activeWhen = {
      source: "role",
      table: "posts",
      row: "scribe",
      expected: false,
    };
    const { mod: m, bytes } = await compile(p);
    const a = go(m, setup(m), back, scribe, next);
    expect(a.draft.snapshot.suspended).toEqual(["general", "special"]);
    expect(a.draft.snapshot.values.survey).toBe(10);
    expect(problems(m, a.draft).join(" ")).toContain("通用点");
    const done = fix(m, go(m, a, release("general")));
    expect(done.draft.ledger.survey).toBe(0);
    expect(done.draft.snapshot.values.survey).toBe(10);
    await restore(m, bytes, done, true);
  });
  it("follows payer chains, including a cycle, without creating recursive charges", async () => {
    const p = sample(),
      d = p.def,
      [special, office, hours] = d.rules.extraPools!;
    hours.activeWhen = special.activeWhen;
    delete special.activeWhen;
    delete office.activeWhen;
    office.spendAll = false;
    delete office.targets;
    d.rules.pool.jointCosts = [{ pool: "special", basis: "rank", cost: 1 }];
    hours.jointCosts = [{ pool: "general", basis: "paid", cost: 1 }];
    expect([...gateFields(d.rules, d.rules.pool)]).toEqual(["role"]);
    expect(
      [...poolPauses(d.rules, { inputs: { role: "scribe" } }).keys()].sort(),
    ).toEqual(["general", "hours", "office", "special"]);
    expect(poolPauses(d.rules, { inputs: { role: "observer" } }).size).toBe(0);
    expect(mandatorySources(d)?.pools.size).toBe(0);
    delete hours.jointCosts;
    const { mod: m, bytes } = await compile(p);
    const a = go(
      m,
      newTrial(m),
      name,
      observer,
      next,
      pay("general", 2),
      pay("special", 1),
      back,
      scribe,
      next,
    );
    expect(a.draft.snapshot.values.survey).toBe(10);
    expect(problems(m, a.draft)).toHaveLength(2);
    const done = go(
      m,
      await restore(m, bytes, a),
      release("general"),
      release(),
      next,
      next,
    );
    expect(activePools(m, done.draft)).toHaveLength(0);
    await restore(m, bytes, done, true);
  });
  it("re-evaluates other final-value budgets from active contributions and keeps the existing debt", async () => {
    const p = sample(),
      d = p.def;
    const extra = d.rules.extraPools!;
    extra.push({
      id: "follow",
      label: "衍生点",
      budget: 0,
      budgetRecords: [{ record: "survey", multiplier: 2 }],
      targets: [{ skill: "note" }],
      spendAll: false,
    });
    d.pages[1].components.push({ type: "pool", bind: "follow" });
    const { mod: m, bytes } = await compile(p);
    const a = go(m, setup(m), pay("follow", 30, "note"), back, scribe, next);
    expect(a.draft.snapshot.pools?.at(-1)?.remaining).toBe(-6);
    expect(problems(m, a.draft).join(" ")).toContain("还需退回 6 点");
    const done = fix(
      m,
      go(m, await restore(m, bytes, a), pay("follow", 24, "note")),
    );
    expect(done.draft.snapshot.pools?.at(-1)?.remaining).toBe(0);
    await restore(m, bytes, done, true);
  });
  it("applies a choice gate originating from a deck and restores all draws in order", async () => {
    const p = sample(),
      d = p.def;
    selection(d, "role")!.deck = { scope: "table", empty: "stop", redraws: 1 };
    const { mod: m, bytes } = await compile(p);
    const a = go(
      m,
      { ...newTrial(m), pending: "1 1", mode: "fixed" },
      name,
      { action: "deck.draw", payload: { target: "role" } },
      next,
      pay("general", 2),
      pay("special", 3),
      back,
      { action: "deck.redraw", payload: { target: "role" } },
      next,
    );
    expect(a.draft.snapshot.suspended).toEqual(["special"]);
    expect(a.draft.choiceChanges).toBeUndefined();
    expect(a.draft.draws).toHaveLength(2);
    await restore(m, bytes, fix(m, await restore(m, bytes, a)), true);
  });
  it("retains stable references and prevents stale tables, invalid routes, circular dependencies and schema downgrades", () => {
    const p = sample(),
      d = p.def;
    expect(checkProject(d)).toBe("");
    const table = d.tables.collections![0];
    const label = "点数池启用条件 · 专修点";
    expect(rowUses(d, table, table.rows[0])).toContain(label);
    expect(tableUses(d, table)).toContain(label);
    expect(cardUses(d, { kind: "field", id: "role" })).toContain(label);
    bindTable(d, "role", "study");
    expect(selection(d, "role")?.table).toBe("posts");
    const index = projectIndex(p);
    expect(
      index.uses.get(rowKey("posts", "observer"))?.get("pool:special")?.reason,
    ).toContain("点数池启用条件");
    expect(
      searchProject(index, "启用条件").some((r) => r.key === "pool:special"),
    ).toBe(true);
    d.manifest.specVersion = "0.2.21";
    expect(() => packProject(p)).toThrow();
    d.manifest.specVersion = "0.2.22";
    const original = d.rules.extraPools![0].activeWhen!;
    original.table = "missing";
    expect(checkProject(d)).toMatch(/启用条件.*失效/);
    original.table = "posts";
    table.rows[0].archived = true;
    expect(checkProject(d)).toMatch(/启用条件.*归档/);
    delete table.rows[0].archived;
    d.pages[2].components.push(d.pages[0].components.pop()!);
    expect(
      branchIssues(d)
        .map((i) => i.message)
        .join(" "),
    ).toMatch(/启用条件.*随行岗位/);
    d.pages[0].components.push(d.pages[2].components.pop()!);
    selection(d, "role")!.thresholds = [
      {
        test: { type: "record", source: "survey", op: "gte", value: 10 },
        rows: ["observer"],
      },
    ];
    expect(checkProject(d)).toMatch(/循环/);
  });
  it("distinguishes empty PDF fields from active zeroes and refuses required conditional bindings", async () => {
    const { project: p } = expedition();
    const fields = await templateFields(p.template);
    const d = p.def;
    for (const row of fields) row.required = row.name === "special_remaining";
    expect(reviewBindings(fields, d.pdf.bindings, d).issue).toMatch(
      /必填字段.*special_remaining/,
    );
    for (const row of fields) row.required = row.name === "general_remaining";
    expect(reviewBindings(fields, d.pdf.bindings, d).issue).toBe("");
    const { mod: m } = await compile(p);
    const before = setup(m);
    const paused = go(m, before, back, scribe, next);
    const show = (t: Trial, id: string) =>
      projectFields(m, t.draft, preset(m)).find((v) => v.field === id);
    expect(show(before, "special_remaining")).toMatchObject({
      included: true,
      value: "0",
    });
    expect(show(paused, "special_remaining")).toMatchObject({
      included: false,
      skipped: true,
      value: "",
      missing: false,
    });
    expect(show(paused, "hours_paid")?.value).toBe("0");
    expect(show(paused, "hours_remaining")?.value).toBe("0");
    expect(show(fix(m, paused), "hours_remaining")?.value).toBe("2");
  });
  it("reverses tiered prices and floor shares by item, with no dependence on step count", async () => {
    const p = sample(),
      [buyer, , payer] = p.def.rules.extraPools!;
    buyer.pricing = [
      { from: 1, cost: 1 },
      { from: 3, cost: 3 },
    ];
    buyer.budget = 6;
    buyer.jointCosts = [
      {
        pool: "hours",
        basis: "paid",
        cost: 2,
        unit: { size: 3, rounding: "floor" },
      },
    ];
    payer.budget = 4;
    const { mod: m, bytes } = await compile(p);
    const start = go(m, newTrial(m), name, observer, next, pay("general", 2));
    for (const first of [[], [pay("special", 1), pay("special", 2)]]) {
      const a = go(
        m,
        start,
        ...first,
        pay("special", 3),
        pay("special", 1, "note"),
        back,
        scribe,
        next,
      );
      expect(hours(m, a)).toMatchObject({ remaining: 2, paid: 0, held: 2 });
      const b = go(m, a, release());
      expect(
        b.draft.purchases
          ?.slice(-2)
          .map((r) => [r.delta, r.charges?.[0].delta]),
      ).toEqual([
        [-1, 0],
        [-5, -2],
      ]);
      expect(hours(m, b)).toMatchObject({ remaining: 4, held: 0 });
      await restore(
        m,
        bytes,
        go(m, b, pay("office", 1, "note"), next, next),
        true,
      );
    }
  });
  it("uses the qualified choice instead of a suspended raw pick when a prerequisite changes", async () => {
    const p = sample(),
      d = p.def;
    const f = selection(d, "role")!;
    d.model.fields.push({
      id: "permit",
      type: "choice",
      label: "许可",
      table: "posts",
      required: true,
    });
    f.prerequisites = [
      {
        rows: ["observer"],
        source: "permit",
        table: "posts",
        options: ["observer"],
        match: "any",
      },
    ];
    d.pages[0].components.unshift({ type: "choice", bind: "permit" });
    const { mod: m, bytes } = await compile(p);
    const allow = role("observer", "permit");
    const before = go(
      m,
      newTrial(m),
      name,
      allow,
      observer,
      next,
      pay("general", 2),
      pay("special", 3),
      back,
    );
    const paused = go(m, before, role("scribe", "permit"));
    expect(paused.draft.inputs.role).toBe("observer");
    expect(paused.draft.snapshot.values.role).toBeUndefined();
    expect(paused.draft.snapshot.values.survey).toBe(12);
    const done = go(
      m,
      await restore(m, bytes, paused),
      allow,
      next,
      next,
      next,
    );
    expect(done.draft.snapshot.values.survey).toBe(15);
    await restore(m, bytes, done, true);
  });
  it("rejects contradictory gate chains but permits compatible multiple selections", () => {
    const p = sample(),
      d = p.def;
    const [special, office, hours] = d.rules.extraPools!;
    hours.activeWhen = structuredClone(special.activeWhen);
    expect(checkProject(d)).toMatch(/启用条件互相冲突/);
    const f = selection(d, "role")!;
    f.maxSelections = 2;
    expect(checkProject(d)).toBe("");
    f.exclusive = [{ rows: ["observer", "scribe"], label: "择一" }];
    expect(checkProject(d)).toMatch(/启用条件互相冲突/);
    delete f.exclusive;
    hours.activeWhen = { ...office.activeWhen!, expected: false };
    expect(checkProject(d)).toMatch(/启用条件互相冲突/);
  });
  it("never takes a remaining-equals-zero branch on a suspended pool", async () => {
    const p = sample(),
      d = p.def;
    d.flows.nodes = [
      {
        id: "step0",
        type: "page",
        page: "identity",
        out: { confirm: "step1" },
      },
      {
        id: "step1",
        type: "page",
        page: "train",
        out: { back: "step0", confirm: "fork" },
      },
      {
        id: "fork",
        type: "branch",
        title: "用完专修点",
        when: { type: "remaining", source: "special", op: "eq", value: 0 },
        out: { yes: "full", no: "step2" },
      },
      {
        id: "full",
        type: "notice",
        title: "专修完成",
        body: "专修点已全部投入",
        out: { back: "step1", confirm: "step2" },
      },
      {
        id: "step2",
        type: "page",
        page: "review",
        out: { back: "step1", confirm: "finish" },
      },
      { id: "finish", type: "end", result: "created" },
    ];
    const { mod: m, bytes } = await compile(p);
    const done = go(m, setup(m), next, next, next);
    expect(done.draft.snapshot.route?.nodes).toContain("full");
    await restore(m, bytes, done, true);
    const changed = fix(m, switched(m));
    expect(changed.draft.snapshot.route?.nodes).not.toContain("full");
    await restore(m, bytes, changed, true);
  });
  it("replays saved cases through the exact action group and flags a changed gate", async () => {
    const p = sample();
    const { mod: m } = await compile(p);
    const done = fix(m, switched(m));
    const c = capture(m, done, "转岗后退回");
    const [data] = unpackCases(packCases([c], m.lock.id), m.lock.id);
    const result = await playCase(
      m,
      { ...data, id: c.id },
      new AbortController().signal,
    );
    expect(result.issue).toBe("");
    expect(result.differences).toEqual([]);
    expect(result.trial.draft.snapshot).toEqual(done.draft.snapshot);
    const saved = remember(m, done);
    delete p.def.rules.extraPools![0].activeWhen;
    expect(replay((await compile(p)).mod, saved).issue).toMatch(/第.*步/);
  });
});
