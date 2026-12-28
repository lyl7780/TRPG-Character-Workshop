import type { Definition, NumericTest } from "./contracts";
import {
  minimumPicks,
  numericRows,
  optionsFor,
  selection,
  type Selection,
} from "./data";
import { testProblem, testLabel, matchesNumber } from "./conditionValues";
import { wouldCycle } from "./prerequisites";
import { numberInputs, type Threshold } from "./thresholds";
import { groupCatalog } from "./choiceGroups";
import { exclusiveSlots, quotaPlan } from "./exclusions";
import {
  budgetRange,
  contributionRange,
  diceRange,
  eligible,
  limitFor,
  poolRules,
  rollRules,
} from "./mechanics";
import { affordable, pricingProblem } from "./pricing";
import { possibleTotals } from "./dice";

type Bounds = { low: number; high: number; excluded: Set<number> };
function update(bounds: Bounds, t: NumericTest) {
  switch (t.op) {
    case "gte":
    case "gt":
      bounds.low = Math.max(bounds.low, t.value + Number(t.op === "gt"));
      break;
    case "lte":
    case "lt":
      bounds.high = Math.min(bounds.high, t.value - Number(t.op === "lt"));
      break;
    case "eq":
      bounds.low = Math.max(bounds.low, t.value);
      bounds.high = Math.min(bounds.high, t.value);
      break;
    case "ne":
      bounds.excluded.add(t.value);
  }
  while (bounds.excluded.has(bounds.low)) bounds.low++;
  return bounds.low <= bounds.high;
}

// Conservative bounds for qualification, never an assertion that every
// intermediate value is attainable. Unknown formula terms are checked at play.
export function thresholdRange(d: Definition, f: Selection, t: NumericTest) {
  const rolls = rollRules(d.rules);
  const pools = poolRules(d.rules);
  if (t.type === "remaining") {
    const pool = pools.find((p) => p.id === t.source);
    if (!pool) return;
    const range = budgetRange(d.rules, pool);
    if (range.error) return;
    return { low: 0, high: pool.spendAll ? 0 : range.max };
  }
  if (t.type === "roll") {
    const roll = rolls.find((r) => r.target === t.source);
    if (!roll) return;
    try {
      const { min, max } = diceRange(roll.expression);
      return { low: min, high: max };
    } catch {
      return;
    }
  }
  const row = numericRows(d).find((r) => r.id === t.source);
  if (
    !row ||
    d.rules.modifiers?.some(
      (m) => m.target === row.id && m.selected?.field !== f.id,
    )
  )
    return;
  let low = row.base,
    high = row.base;
  for (const pool of pools) {
    if (!eligible(d, pool, row.id)) continue;
    const range = budgetRange(d.rules, pool);
    if (range.error || pricingProblem(pool)) return;
    high += affordable(
      pool,
      range.max,
      pool.limits?.some((l) => l.when)
        ? range.max
        : limitFor(pool, row.id, range.max),
    );
  }
  for (const roll of rolls) {
    try {
      const range = contributionRange(roll, row.id);
      if (!range) continue;
      const { min, max } = range;
      if (d.model.fields.find((r) => r.id === roll.target)?.required)
        low += min;
      high += max;
    } catch {
      return;
    }
  }
  for (const effect of d.rules.effects) {
    if (effect.field === f.id || effect.target !== row.id) continue;
    low += Math.min(0, effect.add);
    high += Math.max(0, effect.add);
  }
  return { low, high };
}

export function thresholdProblem(d: Definition, f: Selection) {
  const rules = f.thresholds;
  if (!rules) return "";
  const label = "「" + f.label + "」";
  if (f.lookup) return label + "掷骰查表不能同时设置数值门槛";
  if (!rules.length || rules.length > 120)
    return label + "请保留 1 至 120 条数值门槛或解除设置";
  const rows = new Map(optionsFor(d, f.id).map((r) => [r.id, r.name]));
  const seen = new Set<string>(),
    limits = new Map<string, Bounds>();
  const byDie = new Map<string, Threshold[]>();
  for (const [index, r] of rules.entries()) {
    const prefix = label + "第 " + (index + 1) + " 条数值门槛 · ";
    if (!r.rows.length) return prefix + "请选择受限选项";
    if (r.hint !== undefined && (!r.hint.trim() || r.hint.length > 100))
      return prefix + "提示须为 1 至 100 字";
    const t = r.test,
      issue = testProblem(d, t);
    if (issue) return prefix + issue;
    if (!Number.isSafeInteger(t.value) || Math.abs(t.value) > 1e9)
      return prefix + "比较值须为 -10 亿至 10 亿的整数";
    const key = t.type + ":" + t.source;
    const pool =
      t.type === "remaining"
        ? poolRules(d.rules).find((p) => p.id === t.source)
        : undefined;
    const range = t.type === "roll" ? undefined : thresholdRange(d, f, t);
    for (const id of r.rows) {
      if (!rows.has(id)) return prefix + "受限选项已失效或已归档";
      const group = key + ":" + id;
      const signature = group + ":" + t.op + ":" + t.value;
      if (seen.has(signature))
        return prefix + "「" + rows.get(id) + "」的相同门槛重复";
      seen.add(signature);
      const b = limits.get(group) ?? {
        low: range?.low ?? (t.type === "roll" ? 0 : -Infinity),
        high: range?.high ?? Infinity,
        excluded: new Set<number>(),
      };
      if (!update(b, t))
        return (
          prefix +
          "「" +
          rows.get(id) +
          "」无法同时满足门槛 " +
          testLabel(d, t) +
          (pool?.spendAll
            ? "，该池成卡时必须用完"
            : range
              ? "，参考范围 " + range.low + " 至 " + range.high
              : "")
        );
      limits.set(group, b);
    }
    if (t.type === "roll") {
      if (!byDie.has(t.source)) byDie.set(t.source, []);
      byDie.get(t.source)!.push(r);
    }
  }
  for (const id of numberInputs(d, f).fields)
    if (wouldCycle(d, f.id, id))
      return (
        label +
        "的数值门槛与「" +
        (selection(d, id)?.label ?? id) +
        "」形成循环，请调整加值或门槛来源"
      );
  return diceProblem(d, f, byDie, limits, rows);
}

// A comparison changes only at a boundary. Check one attainable total per
// interval (including exact equality), without drawing or assuming that
// all values between min and max can occur.
function representatives(expression: string, rules: Threshold[]) {
  const edges = [
    ...new Set(rules.flatMap((r) => [r.test.value, r.test.value + 1])),
  ].sort((a, b) => a - b);
  const cases: number[] = [];
  let i = 0;
  for (const n of possibleTotals(expression)) {
    const prior = i;
    while (i < edges.length && edges[i] <= n) i++;
    if (!cases.length || i !== prior) cases.push(n);
  }
  return cases;
}
function diceProblem(
  d: Definition,
  f: Selection,
  byDie: Map<string, Threshold[]>,
  limits: Map<string, Bounds>,
  rows: Map<string, string>,
) {
  if (!byDie.size) return "";
  const prefix = "「" + f.label + "」";
  const checkCapacity =
    f.required &&
    !f.groupBy?.source &&
    !d.flows.nodes.some((n) => n.type === "branch");
  const max = f.maxSelections ?? 1;
  const groups = f.groupBy
    ? groupCatalog(d, f, f.groupBy).groups
    : [{ name: f.label, min: 0, max, rows: optionsFor(d, f.id) }];
  const slots = exclusiveSlots(f);
  type Case = { denied: Set<string>; message: string };
  const cases: Case[][] = [];
  function feasible(denied: Set<string>) {
    const available = groups.map((g) => ({
      ...g,
      rows: g.rows.filter((r) => !denied.has(r.id)),
    }));
    return quotaPlan(available, slots, minimumPicks(f), max)([]);
  }
  for (const [id, tests] of byDie) {
    const roll = rollRules(d.rules).find((r) => r.target === id);
    if (!roll) continue;
    let values: number[];
    try {
      values = representatives(roll.expression, tests);
    } catch {
      continue;
    }
    const label =
      "「" + (d.model.fields.find((v) => v.id === id)?.label ?? id) + "」";
    for (const { test } of tests)
      if (!values.some((n) => matchesNumber(n, test)))
        return (
          prefix + "数值门槛「" + testLabel(d, test) + "」没有可达到的骰点"
        );
    for (const key of new Set(tests.flatMap((t) => t.rows))) {
      const { low, high, excluded } = limits.get("roll:" + id + ":" + key)!;
      if (!values.some((n) => n >= low && n <= high && !excluded.has(n)))
        return (
          prefix +
          "的「" +
          rows.get(key) +
          "」没有可同时满足门槛的" +
          label +
          "骰点"
        );
    }
    if (!checkCapacity) continue;
    const choices: Case[] = [];
    for (const n of values) {
      const denied = new Set<string>();
      for (const rule of tests)
        if (!matchesNumber(n, rule.test))
          for (const key of rule.rows) denied.add(key);
      if (!denied.size) continue;
      const message = label + "掷出 " + n + " 点";
      if (!feasible(denied))
        return (
          prefix + "在" + message + "时无法选满，请调整数值门槛或提供可选记录"
        );
      choices.push({ denied, message });
    }
    if (choices.length) cases.push(choices);
  }
  // Combining independent rolls can remove the last available slot. Bound
  // this check to small products. Larger sets retain every single-die check
  // and are verified against the actual inputs before the player continues.
  if (cases.length < 2 || cases.reduce((n, v) => n * v.length, 1) > 512)
    return "";
  let pending: Case[] = [{ denied: new Set(), message: "" }];
  for (const group of cases) {
    pending = pending.flatMap((a) =>
      group.map((b) => ({
        denied: new Set([...a.denied, ...b.denied]),
        message: [a.message, b.message].filter(Boolean).join("、"),
      })),
    );
    const issue = pending.find((item) => !feasible(item.denied));
    if (issue)
      return (
        prefix +
        "在" +
        issue.message +
        "时无法选满，请调整数值门槛或提供可选记录"
      );
  }
  return "";
}
