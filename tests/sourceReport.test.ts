import { describe, expect, it } from "vitest";
import { pointSources } from "../examples/author/pointSources";
import { compile } from "../src/studio/project";
import { act, newTrial, type Trial } from "../src/studio/trial";
import { type Action, verifyDraft } from "../src/engine";
import { type Mod } from "../src/contracts";
import {
  activePools,
  formulaRoll,
  inspectBudget,
  limitText,
  visibleDraft,
} from "../src/sourceReport";
import { starterProject, starters } from "../src/studio/start";
import { poolRules } from "../src/mechanics";
import { visibleSections } from "../src/characterSheet";

const go = (mod: Mod, state: Trial, ...actions: Action[]) =>
  actions.reduce(
    (t, a) =>
      act(mod, t, a, () => {
        throw Error("unexpected random draw");
      }),
    state,
  );
const draw: Action = { action: "roll", payload: { target: "raw" } };
const reroll: Action = { action: "reroll", payload: { target: "raw" } };
const choose = (value: string, target = "check"): Action => ({
  action: "choice.set",
  payload: { target, value },
});
const pay: Action = {
  action: "allocation.set",
  payload: { pool: "training", target: "reading", amount: 2 },
};
const fixed = (mod: Mod, pending = "60 55"): Trial => ({
  ...newTrial(mod),
  mode: "fixed",
  pending,
});

describe("Read-only value sources", () => {
  it("separates the adopted roll from the enhanced total, spent points and cross-item computation", async () => {
    const { mod } = await compile(pointSources());
    const t = go(mod, fixed(mod), draw, choose("raise"), pay);
    const { draft: d } = t,
      before = structuredClone(d);
    const [pool] = activePools(mod, d);
    expect(inspectBudget(mod, d, pool)).toMatchObject({
      budget: 240,
      paid: 2,
      remaining: 238,
      inputs: [
        {
          target: "raw",
          total: 60,
          multiplier: 4,
          comparison: { record: "edu", value: 65 },
        },
      ],
    });
    expect(d.snapshot.values.calculated).toBe(260);
    expect(formulaRoll(mod, d, "result")).toBeUndefined();
    expect(
      visibleSections(mod, mod.model.sheet!, d).at(-1)?.values[0],
    ).toMatchObject({
      pool: "training",
      meter: { remaining: 238, budget: 240 },
    });
    expect(
      visibleSections(mod, mod.model.sheet!).at(-1)?.values[0],
    ).not.toHaveProperty("pool");
    expect(d).toEqual(before);
    verifyDraft(mod, d);
    const next = go(mod, t, reroll);
    expect(inspectBudget(mod, next.draft, pool)).toMatchObject({
      budget: 220,
      paid: 2,
      remaining: 218,
      inputs: [{ total: 55, comparison: { value: 60 } }],
    });
    expect(next.draft.snapshot.values.calculated).toBe(240);
    expect(d).toEqual(before);
  });
  it("explains an explicit roll operand and keeps the best adopted result after a worse reroll", async () => {
    const p = pointSources();
    p.def.rules.roll.keep = "highest";
    const rule = p.def.rules.modifiers![0];
    delete rule.sourceRecord;
    rule.amount = "roll * 4";
    const { mod } = await compile(p);
    const { draft } = go(mod, fixed(mod), draw, choose("raise"), reroll);
    expect(draft.rolls.map((r) => r.total)).toEqual([60, 55]);
    expect(draft.snapshot.values.calculated).toBe(240);
    expect(formulaRoll(mod, draft, "result")).toEqual({
      label: "初始骰点",
      total: 60,
    });
    expect(inspectBudget(mod, draft, mod.rules.pool)).toMatchObject({
      budget: 240,
      inputs: [{ total: 60, comparison: { value: 65 } }],
    });
  });
  it("differentiates no roll from a valid zero and allows fixed funding only when the die has been rolled", async () => {
    const p = pointSources();
    p.def.rules.roll.expression = "1d6*0";
    p.def.rules.pool.budget = 8;
    const { mod } = await compile(p);
    const t = fixed(mod, "1");
    expect(inspectBudget(mod, t.draft, mod.rules.pool)).toMatchObject({
      budget: undefined,
      remaining: undefined,
      inputs: [{ total: undefined, comparison: undefined }],
    });
    const { draft } = go(mod, t, draw, choose("raise"));
    expect(inspectBudget(mod, draft, mod.rules.pool)).toMatchObject({
      budget: 8,
      remaining: 8,
      inputs: [{ total: 0, comparison: { value: 5 } }],
    });
  });
  it("distinguishes an explicit zero cap, total allowed ranks and current affordability", async () => {
    const { mod } = await compile(pointSources());
    const [pool] = poolRules(mod.rules);
    expect(limitText(pool, "reading", 2, 3)).toBe(
      "本池上限 3 点 · 还可投 1 点",
    );
    expect(limitText(pool, "reading", 0)).toBe("本池上限 3 点");
    expect(
      limitText({ ...pool, pricing: [{ from: 1, cost: 4 }] }, "reading", 1, 2),
    ).toBe("本池上限 3 级 · 还可买 1 级");
    expect(
      limitText(
        { ...pool, targets: [{ skill: "reading", max: 0 }] },
        "reading",
        0,
        0,
      ),
    ).toBe("本池上限 0 点 · 还可投 0 点");
    expect(limitText({ ...pool, targets: undefined }, "reading", 0, 1)).toBe(
      "还可投 1 点",
    );
  });
  it("excludes a dormant branch and its purchases from the source view, restoring them on return", async () => {
    const p = starterProject(starters.find((s) => s.name === "条件分支")!);
    p.def.rules.pool.pricing = [{ from: 1, cost: 1 }];
    const { mod } = await compile(p);
    const next: Action = { action: "exit", payload: { port: "confirm" } },
      back: Action = { action: "exit", payload: { port: "back" } };
    const t = go(
      mod,
      fixed(mod, "7"),
      { action: "input.set", payload: { target: "name", value: "琉璃" } },
      choose("river", "path"),
      next,
      { action: "roll.page", payload: {} },
      {
        action: "allocation.set",
        payload: { pool: "riverPool", target: "rowBoat", amount: 2 },
      },
    );
    const [pool] = activePools(mod, t.draft);
    expect(inspectBudget(mod, t.draft, pool).paid).toBe(2);
    const hidden = go(mod, t, back, choose("hill", "path"));
    const view = visibleDraft(mod, hidden.draft);
    expect(activePools(mod, view)).toEqual([]);
    expect(view.ledger).toEqual({});
    expect(view.purchases).toEqual([]);
    expect(view.rolls).toEqual([]);
    expect(hidden.draft.purchases).toHaveLength(1);
    expect(hidden.draft.rolls).toHaveLength(1);
    const again = go(mod, hidden, choose("river", "path"), next);
    expect(inspectBudget(mod, visibleDraft(mod, again.draft), pool).paid).toBe(
      2,
    );
    expect(visibleDraft(mod, again.draft).purchases).toEqual(t.draft.purchases);
    verifyDraft(mod, again.draft);
  });
});
