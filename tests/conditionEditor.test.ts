import { expect, it } from "vitest";
import { type Modifier, compileModifier } from "../src/formula";
import {
  simpleRule,
  writeSimple,
  describeSimple,
  operators,
  type Metric,
  type Simple,
  maxClauses,
} from "../src/studio/conditions";

const rule: Modifier = {
  id: "check",
  label: "检测",
  target: "n",
  when: "roll >= 8 and spent >= 2",
  amount: "2",
};
const inputs = {
  roll: 8,
  spent: 2,
  paid: 2,
  remaining: 3,
  bonus: -1,
  base: 4,
  source: 3,
};
const always = { ...rule, when: "1 == 1" };
it("supports an optional baseline and rounds negative differences down before scaling", () => {
  const source = {
    ...rule,
    when: "roll > 0",
    amount: "floor((roll - 7) / 3) * 2",
  };
  const draft = simpleRule(source)!;
  expect(draft.amount).toMatchObject({
    metric: "roll",
    baseline: "7",
    every: "3",
    rate: "2",
  });
  const calculated = compileModifier({
    ...always,
    ...writeSimple(always, draft),
  });
  expect(
    [0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 12, 13].map((roll) =>
      calculated({ ...inputs, roll }),
    ),
  ).toEqual([undefined, -4, -4, -2, -2, -2, 0, 0, 0, 2, 2, 4]);
  for (const baseline of ["-1", "2.5", ""]) {
    expect(() =>
      writeSimple(rule, {
        ...draft,
        amount: {
          type: "steps",
          metric: "roll",
          baseline,
          every: "2",
          rate: "1",
        },
      }),
    ).toThrow("基准值");
  }
});
const names = {
  roll: "灵感",
  spent: "投入",
  paid: "花费",
  source: "引用值",
  remaining: "余额",
  bonus: "选项加值",
  base: "基础值",
};
it("round-trips every comparison and both combinations without normalizing untouched expressions", () => {
  for (const metric of Object.keys(inputs) as Metric[]) {
    for (const op of Object.keys(operators)) {
      for (const join of ["and", "or", "&&", "||"]) {
        const original = {
          ...rule,
          when: metric + " " + op + " -2  " + join + "  remaining==3",
          amount: " min( 4 ,floor( spent/2 ) * 1) ",
        };
        const simple = simpleRule(original)!;
        expect(simple.clauses[0]).toEqual({ metric, op, value: "-2" });
        expect(writeSimple(original, simple)).toEqual({
          when: original.when,
          amount: original.amount,
        });
        const updated = writeSimple(original, {
          ...simple,
          amount: { type: "fixed", value: "-7" },
        });
        expect(updated.when).toBe(original.when);
        const recoded = { ...rule, ...writeSimple(always, simple) };
        for (const remaining of [0, 3]) {
          const data = { ...inputs, remaining };
          expect(compileModifier(recoded)(data)).toBe(
            compileModifier(original)(data),
          );
        }
      }
    }
  }
});
it("keeps the selected record as a required gate even when any comparison succeeds", () => {
  const gated = { ...rule, selected: { field: "duty", row: "a" } };
  const simple = simpleRule(gated)!;
  const done = {
    ...gated,
    ...writeSimple(gated, {
      ...simple,
      join: "or",
      amount: { type: "fixed", value: "-3" },
    }),
  };
  const f = compileModifier(done);
  const chosen = new Set(["duty:a"]);
  expect(f(inputs, new Set(["other:a"]))).toBeUndefined();
  expect(f({ ...inputs, roll: 7 }, chosen)).toBe(-3);
  expect(f({ ...inputs, spent: 1 }, chosen)).toBe(-3);
  expect(f({ ...inputs, roll: 7, spent: 1 }, chosen)).toBeUndefined();
  const sole = { ...done, ...writeSimple(done, { ...simple, clauses: [] }) };
  expect(sole.when).toBe("1 == 1");
  expect(compileModifier(sole)(inputs, chosen)).toBe(2);
  expect(compileModifier(sole)(inputs)).toBeUndefined();
  expect(describeSimple(simpleRule(done)!, names)).toEqual({
    conditions: "灵感 至少 8，或投入 至少 2",
    effect: "减去 3 点",
  });
});
it("preserves source references and applies the cap after whole steps at every boundary", () => {
  const original = { ...always, rollTarget: "roll2", pool: "side" };
  for (const metric of ["remaining", "base", "roll", "spent"] as const) {
    const draft: Simple = {
      ...simpleRule(original)!,
      amount: { type: "steps", metric, every: "2", rate: "3", cap: "7" },
    };
    const edited = { ...original, ...writeSimple(original, draft) };
    expect(edited.rollTarget).toBe("roll2");
    expect(edited.pool).toBe("side");
    expect(simpleRule(edited)).toEqual(draft);
    const f = compileModifier(edited);
    expect(
      [0, 1, 2, 3, 4, 5, 6, 99].map((n) => f({ ...inputs, [metric]: n })),
    ).toEqual([0, 0, 3, 3, 6, 6, 7, 7]);
  }
});
it("refuses lossy edits of nested, mixed, unsupported or invalid text instead of guessing", () => {
  const simple = simpleRule(rule)!;
  const conditions = [
    "roll >= 1 and (spent >= 2 or base > 1)",
    "base > 1 and roll == 4 or bonus < 0",
    "not (spent > 2)",
    "remaining * 2 >= spent",
    "spent >= 1 or base ==",
    "base >= bonus",
    "1 == 2",
    Array(maxClauses + 1)
      .fill("base>=0")
      .join(" and "),
  ];
  for (const original of [
    ...conditions.map((when) => ({ ...rule, when })),
    ...[
      "floor(spent / 0)",
      "max(-4, bonus)",
      "ceil(roll / 3)",
      "floor(bonus / 2)",
      "floor(base / 2) + 1",
      "min(3,ceil(roll/2))",
      "roll",
      "2d6",
    ].map((amount) => ({ ...rule, amount })),
  ]) {
    expect(simpleRule(original)).toBeUndefined();
    expect(() => writeSimple(original, simple)).toThrow("无法无损转换");
  }
});
it("validates typed integers, thresholds, overflow, step size and expression length before applying", () => {
  const simple = simpleRule(rule)!;
  for (const value of ["", "1.1", "1e3", "--2", "1000000000001", "4 + 2"]) {
    expect(() =>
      writeSimple(rule, { ...simple, amount: { type: "fixed", value } }),
    ).toThrow();
    expect(() =>
      writeSimple(rule, {
        ...simple,
        clauses: [{ metric: "base", op: "==", value }],
      }),
    ).toThrow();
  }
  for (const override of [
    { every: "0" },
    { every: "-2" },
    { rate: "0" },
    { cap: "-1" },
    { rate: "1000000000000" },
  ]) {
    expect(() =>
      writeSimple(rule, {
        ...simple,
        amount: {
          type: "steps",
          metric: "base",
          every: "2",
          rate: "1",
          ...override,
        },
      }),
    ).toThrow();
  }
  expect(() =>
    writeSimple(rule, {
      ...simple,
      clauses: Array(maxClauses).fill({
        metric: "remaining",
        op: "==",
        value: "-1000000000000",
      }),
    }),
  ).toThrow("160");
});
