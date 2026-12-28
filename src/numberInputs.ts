import type { Definition, NumericTest } from "./contracts";
import {
  selection,
  optionsFor,
  numericRows,
  numericLabel,
  type Selection,
} from "./data";
import { gateFields, gateConflict } from "./poolActivation";
import { rollRules, poolRules, eligible, type PoolRule } from "./mechanics";
import { budgetLinks, incoming } from "./settlement";
import { usesSource, usesPool } from "./formula";
import { rollTargets } from "./dicePair";

// Record the controls actually read by the formula, including a referenced
// numeric row and any other pool that can charge the balance being tested.
// A choice cannot supply its own qualification, even through a derived item.
export function numberInputs(
  d: Definition,
  f: Selection | undefined,
  tests: Pick<NumericTest, "type" | "source">[] = f?.thresholds?.map(
    (t) => t.test,
  ) ?? [],
) {
  const fields = new Set<string>(),
    pools = new Set<string>(),
    visited = new Set<string>();
  if (!tests.length) return { fields, pools };
  const accounts = poolRules(d.rules),
    rolls = rollRules(d.rules);
  function addPool(id: string, charges = false) {
    const pool = accounts.find((p) => p.id === id);
    if (!pool) return;
    if (!pools.has(pool.id)) {
      pools.add(pool.id);
      for (const field of gateFields(d.rules, pool)) fields.add(field);
      for (const link of budgetLinks(pool)) fields.add(link.target);
      for (const link of pool.budgetRecords ?? []) walk(link.record);
    }
    if (charges)
      for (const { buyer } of incoming(d.rules, id)) addPool(buyer.id);
  }
  function walk(id: string) {
    if (visited.has(id)) return;
    visited.add(id);
    for (const e of d.rules.effects)
      if (e.target === id && e.field) fields.add(e.field);
    for (const r of rolls)
      if (rollTargets(r).includes(id)) fields.add(r.target);
    for (const p of accounts) if (eligible(d, p, id)) addPool(p.id);
    for (const r of d.rules.modifiers ?? []) {
      if (r.target !== id || (f && r.selected?.field === f.id)) continue;
      if (r.selected) fields.add(r.selected.field);
      const expr = r.when + " " + r.amount;
      if (r.sourceRecord && usesSource(r)) walk(r.sourceRecord);
      if (rolls.length && /\broll\b/.test(expr))
        fields.add(r.rollTarget ?? d.rules.roll.target);
      if (usesPool(r))
        addPool(r.pool ?? d.rules.pool.id, /\b(?:paid|remaining)\b/.test(expr));
    }
  }
  for (const t of tests) {
    if (t.type === "roll") fields.add(t.source);
    if (t.type === "remaining") addPool(t.source, true);
    if (t.type === "record") walk(t.source);
  }
  if (f) fields.delete(f.id);
  return { fields, pools };
}

// Dependencies of a live budget or a conditional allocation bound must be
// available on every path to the pool. Follow indirect gate/lookup inputs too.
export function allocationInputs(
  d: Definition,
  p: PoolRule,
  includeLimits = true,
) {
  const result = numberInputs(
    d,
    undefined,
    p.budgetRecords?.map(({ record }) => ({
      type: "record",
      source: record,
    })) ?? [],
  );
  for (const field of gateFields(d.rules, p)) result.fields.add(field);
  if (includeLimits)
    for (const limit of p.limits ?? [])
      if (limit.when) result.fields.add(limit.when.source);
  for (const id of result.fields) {
    const f = selection(d, id);
    if (!f) continue;
    if (f.lookup) result.fields.add(f.lookup.roll);
    if (f.groupBy?.source) result.fields.add(f.groupBy.source);
    for (const r of f.prerequisites ?? []) result.fields.add(r.source);
    if (!f.thresholds) continue;
    const more = numberInputs(d, f);
    for (const other of more.fields) result.fields.add(other);
    for (const account of more.pools) result.pools.add(account);
  }
  return result;
}

// Only retain manual choices that can affect a quote. No text fields, names
// or descriptions are added to the portable purchase history.
export function fundingDependencies(d: Definition) {
  const fields = new Set<string>(),
    pools = new Set<string>();
  for (const p of poolRules(d.rules)) {
    if (!p.activeWhen && !p.budgetRecords && !p.limits?.some((l) => l.when))
      continue;
    const inputs = allocationInputs(d, p);
    for (const id of inputs.pools) pools.add(id);
    for (const id of inputs.fields) {
      const f = selection(d, id);
      if (f && !f.lookup && !f.deck) fields.add(id);
    }
  }
  return { fields, pools };
}

export function fundingProblem(d: Definition, p: PoolRule) {
  const w = p.activeWhen;
  if (
    w &&
    (selection(d, w.source)?.table !== w.table ||
      !optionsFor(d, w.source).some((row) => row.id === w.row))
  )
    return "启用条件的前置选项已失效或已归档，请重新选择";
  if (
    !p.budgetRecords &&
    !p.limits?.some((l) => l.when) &&
    !gateFields(d.rules, p).size
  )
    return "";
  const conflict = gateConflict(d, p);
  if (conflict) return conflict;
  const numbers = new Set(numericRows(d).map((row) => row.id)),
    seen = new Set<string>();
  for (const { record, multiplier } of p.budgetRecords ?? []) {
    if (!numbers.has(record)) return "预算数值项已失效或已归档，请重新选择";
    if (seen.has(record)) return "同一最终值只能添加一次，请用倍率调整点数";
    seen.add(record);
    if (!Number.isInteger(multiplier) || multiplier < 1 || multiplier > 10000)
      return "最终值倍率须为 1 至 10000 的整数";
    if (eligible(d, p, record))
      return (
        "预算循环引用 · 「" +
        numericLabel(d, record) +
        "」可从本池获得投入，请取消勾选或更换分配表"
      );
  }
  const inputs = allocationInputs(d, p);
  if (inputs.pools.has(p.id))
    return "分配循环引用 · 预算、范围或启用条件直接或间接依赖本池，请更换来源";
  for (const { buyer } of incoming(d.rules, p.id))
    if (inputs.pools.has(buyer.id))
      return (
        "分配循环引用 · 「" +
        buyer.label +
        "」向本池扣费，不能同时决定本池的预算、范围或启用条件"
      );
  return "";
}
