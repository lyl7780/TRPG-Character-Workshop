import { it, expect, describe } from "vitest";
import {
  formulaTree,
  compileModifier,
  type Modifier,
  type Inputs,
} from "../src/formula";
import { simpleRule, writeSimple } from "../src/studio/conditions";
import {
  at,
  layout,
  put,
  wire,
  wrap,
  traceRule,
  readBlueprint,
  writeBlueprint,
  expression,
  nextPause,
  sameNode,
  blueprintText,
  problemNode,
  canWire,
  type Branch,
} from "../src/studio/blueprint";
import { starters, starterProject } from "../src/studio/start";
import { compile, packProject, unpackProject } from "../src/studio/project";
import { playCase, verdict, classify } from "../src/studio/trialCases";
import { blueprintRoutes, nestedFormula } from "../examples/cases/blueprint";
import { modifierPlan } from "../src/derivation";
import { numericRows } from "../src/data";
const rule = (when = "spent >= 2", amount = "floor(spent / 2)"): Modifier => ({
  id: "bonus1",
  target: "search",
  label: "观察",
  when,
  amount,
});
const leaf = (token: string): Branch => ({ token, kind: "number", args: [] });
const input: Inputs = {
  base: 2,
  bonus: 1,
  spent: 4,
  paid: 6,
  roll: 9,
  remaining: 2,
  source: 12,
};
const signals = new Set<string>();
describe("BLUE-01 · lossless formula and graph editing", () => {
  it("leaves all built-in rules byte-identical and editable under their existing package formats", async () => {
    const covered = new Set<string>();
    for (const starter of starters) {
      const p = starterProject(starter),
        items = p.def.rules.modifiers ?? [];
      if (!items.length) continue;
      const before = (await compile(p)).mod.lock;
      const restored = unpackProject(packProject(p));
      for (const r of restored.def.rules.modifiers!) {
        const patch = writeBlueprint(readBlueprint(r), r);
        expect(patch).toEqual({ when: r.when, amount: r.amount });
        Object.assign(r, patch);
        covered.add(starter.name);
      }
      expect((await compile(restored)).mod.lock).toEqual(before);
    }
    for (const name of ["分段购点", "数值表掷骰", "联合购点", "按组换算"])
      expect(covered.has(name)).toBe(true);
  });
  it("preserves spacing and aliases when untouched, changes only the selected side and round-trips a stepped rule", () => {
    const original = rule(
      "  spent >= 2 &&  roll != -1 ",
      "min(4,floor((base - 1) / 3)*2)",
    );
    const graph = readBlueprint(original);
    expect(writeBlueprint(graph, original)).toEqual({
      when: original.when,
      amount: original.amount,
    });
    const changed = put(graph, "amount.0", leaf("3"));
    const patch = writeBlueprint(changed, original);
    expect(patch).toEqual({
      when: original.when,
      amount: "min(3, floor((base - 1) / 3) * 2)",
    });
    const asSimple = simpleRule({ ...original, ...patch })!;
    expect(asSimple.amount).toMatchObject({
      type: "steps",
      cap: "3",
      baseline: "1",
      rate: "2",
    });
    expect(writeSimple({ ...original, ...patch }, asSimple)).toEqual(patch);
    expect(
      writeBlueprint(put(changed, "amount.0", leaf("4")), original).amount,
    ).toBe(original.amount);
  });
  it("handles nested right operands and unary operators without accidentally flattening a tree", () => {
    for (const when of [
      "not (spent >= 3 or paid > 4) and base == -2",
      "!(roll<4)&&!(paid==4 || remaining >= 1)",
      "roll == 3 or (spent == 0 or paid > 2)",
      "(roll >= 4 || base != 0) && (remaining < 3 or bonus < -4)",
      "not roll > 2 and not base < -3",
      "floor((roll + spent) / 2) >= min(remaining, base + 2)",
    ])
      for (const amount of [
        "base - (spent - paid)",
        "-(roll + -bonus)",
        "floor((spent + paid) / 2 / 3)",
        "ceil(-(base - source) / 2)",
        "max(min(spent,paid),-(base*3))",
        "-(-(-3))",
        "floor(base * (roll / 2))",
        "ceil(roll / 2 + (paid + bonus))",
      ]) {
        const parsed = readBlueprint(rule(when, amount));
        const printed = writeBlueprint(parsed, rule());
        const again = readBlueprint({ ...rule(), ...printed });
        expect(again).toEqual(parsed);
        expect(compileModifier({ ...rule(), ...printed })(input)).toBe(
          compileModifier(rule(when, amount))(input),
        );
      }
  });
  it("supports wiring a copy, rejects circular, cross-type and computed divisor connections, and keeps both branches independent", () => {
    const m = rule("spent >= 2 and roll>4", "floor(base/3)");
    const before = readBlueprint(m);
    expect(() => wire(before, "when", "when.1")).toThrow(/接回/);
    expect(() => wire(before, "when", "amount")).toThrow(/同类型/);
    expect(() => wire(before, "when.0.0", "amount.0.1")).toThrow(/正整数/);
    expect(canWire(before, "amount.0.1", leaf("0"))).toBe(false);
    const a = wire(before, "when.0.1", "amount.0.1");
    const b = put(a, "amount.0.1", leaf("4"));
    expect(at(b, "when.0.1").token).toBe("2");
    expect(writeBlueprint(a, m).amount).toBe("floor(base / 2)");
    expect(writeBlueprint(b, m).amount).toBe("floor(base / 4)");
    expect(expression(before.amount)).toBe("floor(base / 3)");
  });
  it("preserves nested logic beyond simple form limits and locates the first unsafe divisor or fractional result", () => {
    const m = rule();
    const graph = readBlueprint(m);
    const nested = wrap(graph.when, "and");
    const more = put(
      { ...graph, when: nested },
      "when.1",
      wrap(nested.args[1], "or"),
    );
    const patch = writeBlueprint(more, m);
    expect(simpleRule({ ...m, ...patch })).toBeUndefined();
    expect(() => writeSimple({ ...m, ...patch }, simpleRule(m)!)).toThrow(
      /无损/,
    );
    const invalid = put(more, "amount.0", {
      ...graph.amount.args[0],
      args: [leaf("base"), leaf("0")],
    });
    expect(() => writeBlueprint(invalid, m)).toThrow(/除数/);
    expect(
      problemNode(invalid, "公式第 13 位 · 除数须填写正整数常量", "when"),
    ).toBe("amount.0.1");
    const fraction = put(more, "amount", graph.amount.args[0]);
    expect(() => writeBlueprint(fraction, m)).toThrow(/取整/);
    expect(
      problemNode(
        fraction,
        "加值应为整数，除法请用 floor 或 ceil 取整",
        "when",
      ),
    ).toBe("amount");
    expect(
      writeBlueprint(put(fraction, "amount", wrap(fraction.amount, "floor")), m)
        .amount,
    ).toBe(m.amount);
  });
  it("uses compact text for long trees, caps copied subexpressions before expansion and refuses unrepresentable graphs", () => {
    const m = rule("roll>0", "0");
    const g = readBlueprint(m);
    const values = Array(24).fill("roll").join("+") + "+1";
    const dense = put(g, "amount", readBlueprint(rule(m.when, values)).amount);
    expect(blueprintText(dense, m).amount).toEqual(values);
    const oversize = put(g, "amount", {
      kind: "number",
      token: "+",
      args: [dense.amount, dense.amount],
    });
    expect(() => writeBlueprint(oversize, m)).toThrow(/160/);
    expect(() =>
      put(g, "amount", {
        kind: "number",
        token: "+",
        args: [oversize.amount, oversize.amount],
      }),
    ).toThrow(/160/);
    expect(() => readBlueprint(rule("roll>0", "1000000000000+1"))).toThrow(
      /超出/,
    );
  });
  it("lays out a stable tree with no overlapping nodes or crossed evaluation order", () => {
    const g = readBlueprint({ ...rule(), ...nestedFormula });
    for (const side of ["when", "amount"] as const) {
      const { nodes } = layout(g, side);
      expect(nodes.at(-1)!.id).toBe(side);
      for (const p of nodes) {
        expect(at(g, p.id)).toBe(p.n);
        for (const q of nodes)
          if (q !== p && p.x === q.x)
            expect(Math.abs(p.y - q.y)).toBeGreaterThan(58);
        if (p.id.includes("."))
          expect(
            nodes.find((v) => v.id === p.id.slice(0, -2))!.x,
          ).toBeGreaterThan(p.x);
      }
    }
  });
});
describe("BLUE-02 and BLUE-03 · contributions and actual execution order", () => {
  it("captures exact operator offsets even for nested negations, without evaluating short-circuited inputs", () => {
    const log: [number, number | boolean][] = [];
    const source = "!-(-base) < 1 || spent > 0";
    const shape = formulaTree(source, "条件", 0, (i, v) => log.push([i, v]));
    expect(shape.read(input)).toBe(true);
    expect(log.map(([i]) => source[i])).toEqual([
      "b",
      "-",
      "-",
      "1",
      "<",
      "!",
      "|",
    ]);
    expect(log.map(([, v]) => v)).toEqual([2, -2, 2, 1, false, true, true]);
    expect(sameNode(shape, readBlueprint(rule(source, "1")).when)).toBe(true);
  });
  it("matches the player engine over the same inputs, including paused budgets, option gates and unchanged values", () => {
    const m = {
      ...rule(),
      ...nestedFormula,
      selected: { field: "role", row: "reader" },
    };
    const selected = new Set(["role:reader"]);
    for (const paid of [2, 4, 6])
      for (const roll of [1, 8, 9])
        for (const remaining of [0, 2]) {
          const v = { ...input, paid, roll, remaining };
          const t = traceRule(m, v, selected);
          expect(t.delta).toBe(compileModifier(m)(v, selected));
          expect(t.visits.some((s) => s.id === "when.1.0")).toBe(paid >= 4);
          expect(t.visits.some((s) => s.id === "when.1.1")).toBe(
            paid >= 4 && roll < 8,
          );
          expect(t.visits.some((s) => s.id === "amount")).toBe(
            t.delta !== undefined,
          );
        }
    expect(traceRule(m, input, signals)).toMatchObject({
      visits: [],
      reason: "指定选项未生效",
    });
    expect(traceRule(m, input, selected, true)).toMatchObject({
      visits: [],
      reason: "点数池已暂停",
    });
    expect(traceRule(rule("base>1", "-1"), input, signals, true).delta).toBe(
      -1,
    );
    const visits = traceRule(m, input, selected).visits;
    expect(nextPause(visits, 0, "when.0")).toBe(3);
    expect(nextPause(visits, 3, "when.0")).toBe(visits.length);
    expect(nextPause(visits, 0, "when.1.1")).toBe(visits.length);
  });
  it("never rounds a negative input toward zero and does not hide invalid references", () => {
    const m = rule("source < 0", "floor(source / 3)");
    expect(traceRule(m, { ...input, source: -5 }, signals).delta).toBe(-2);
    expect(() => traceRule(m, { ...input, source: NaN }, signals)).toThrow(
      /安全整数/,
    );
    expect(() => readBlueprint(rule("base", "0"))).toThrow(/需要比较/);
    expect(() => readBlueprint(rule("1==1 or base / 0 > 2", "0"))).toThrow(
      /除数/,
    );
  });
  it("revisits with one active bonus, withdraws that source and preserves ranks and receipts on replay", async () => {
    const a = await blueprintRoutes(),
      b = await blueprintRoutes(true);
    expect(a.checks.map((r) => r[2])).toEqual([7, 7, 7, 7, 6, 7, 4, 7]);
    expect(b.checks.map((r) => r[2])).toEqual([8, 6, 8, 8, 6, 8, 4, 8]);
    const statuses = [];
    for (const c of a.cases)
      statuses.push(
        classify(
          verdict(await playCase(b.mod, c, new AbortController().signal)),
        ),
      );
    expect(statuses).toEqual([
      "变化",
      "变化",
      "变化",
      "变化",
      "一致",
      "变化",
      "一致",
      "变化",
    ]);
    expect(b.checks[4][1].draft.ledger).toEqual(b.checks[3][1].draft.ledger);
    expect(b.checks[3][1].draft.purchases).toHaveLength(2);
  });
  it("production still enforces the complete modifier graph when an expression adds a dependency", async () => {
    const { project } = await blueprintRoutes();
    const d = project.def;
    const plan = () => modifierPlan(d, numericRows(d));
    const focus = d.rules.modifiers![0];
    focus.sourceRecord = "note";
    d.rules.modifiers!.push({
      ...rule("source > 0", "1"),
      target: "note",
      sourceRecord: "search",
    });
    expect(plan).not.toThrow();
    Object.assign(
      focus,
      writeBlueprint(readBlueprint(rule(focus.when, "source")), focus),
    );
    expect(plan).toThrow(/循环引用/);
  });
});
