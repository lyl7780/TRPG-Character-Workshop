import type { Definition, NumericTest } from "./contracts";
import { supports } from "./contracts";
import { type Picks, type Selection } from "./data";
import { rollRules, poolRules, eligible, effectiveRoll } from "./mechanics";
import { budgetLinks, incoming } from "./settlement";
import { usesSource } from "./formula";
import { calculate } from "./projection";
import { matchesNumber, numericValue, testLabel } from "./conditionValues";
import type { InputState } from "./routes";
import { rollTargets } from "./dicePair";

export type Threshold = NonNullable<Selection["thresholds"]>[number];
export type ThresholdField = Selection & { thresholds: Threshold[] };
export const thresholdFields = (d: Definition) =>
  d.model.fields.filter(
    (f): f is ThresholdField => f.type === "choice" && !!f.thresholds,
  );
export const thresholdsAllowed = (d: Definition) =>
  supports(d.manifest.specVersion, "0.2.14") || !thresholdFields(d).length;

// Record the controls actually read by the formula, including a referenced
// numeric row and any other pool that can charge the balance being tested.
// A choice cannot supply its own qualification, even through a derived item.
export function numberInputs(
  d: Definition,
  f: Selection,
  tests: NumericTest[] = f.thresholds?.map((t) => t.test) ?? [],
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
    pools.add(pool.id);
    for (const link of budgetLinks(pool)) fields.add(link.target);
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
      if (r.target !== id || r.selected?.field === f.id) continue;
      if (r.selected) fields.add(r.selected.field);
      const expr = r.when + " " + r.amount;
      if (r.sourceRecord && usesSource(r)) walk(r.sourceRecord);
      if (rolls.length && /\broll\b/.test(expr))
        fields.add(r.rollTarget ?? d.rules.roll.target);
      if (/\b(?:paid|remaining|spent)\b/.test(expr))
        addPool(r.pool ?? d.rules.pool.id, /\b(?:paid|remaining)\b/.test(expr));
    }
  }
  for (const t of tests) {
    if (t.type === "roll") fields.add(t.source);
    if (t.type === "remaining") addPool(t.source, true);
    if (t.type === "record") walk(t.source);
  }
  fields.delete(f.id);
  return { fields, pools };
}

export function thresholdStatus(
  d: Definition,
  f: Selection,
  state: Picks & Partial<InputState>,
) {
  if (!f.thresholds) return;
  // Work on a shallow input copy. Exclude the entire gated list: an item
  // that grants +1 cannot meet its own minimum, or qualify a sibling.
  const base: InputState = {
    inputs: { ...state.inputs },
    picks: state.picks && { ...state.picks },
    rolls: state.rolls ?? [],
    ledger: state.ledger ?? {},
    allocations: state.allocations,
  };
  delete base.inputs[f.id];
  if (base.picks) delete base.picks[f.id];
  const rolls = rollRules(d.rules);
  const values: Record<string, number | string> = {};
  const pending = new Map<string, string>();
  for (const r of rolls) {
    const result = effectiveRoll(r, base.rolls);
    if (result) values[r.target] = result.total;
    else {
      const field = d.model.fields.find((v) => v.id === r.target);
      if (field?.required) pending.set(field.id, field.label);
    }
  }
  const scores = f.thresholds.some((t) => t.test.type === "record")
    ? calculate(d, base).values
    : values;
  const blocked = new Map<string, string>(),
    met = new Map<string, string>();
  const failures = new Map<string, number>();
  const checks: {
    rows: string[];
    ok: boolean;
    label: string;
    hint?: string;
  }[] = [];
  const missing = new Map<string, string | undefined>();
  for (const { test, rows, hint } of f.thresholds) {
    if (pending.size && test.type === "record" && !missing.has(test.source))
      missing.set(
        test.source,
        [...numberInputs(d, f, [test]).fields].find((id) => pending.has(id)),
      );
    const wait = test.type === "record" ? missing.get(test.source) : undefined;
    const value = wait ? undefined : numericValue(d, base, scores, test);
    const ok = matchesNumber(value, test);
    const label =
      testLabel(d, test) +
      " · " +
      (wait
        ? "请先掷出「" + pending.get(wait) + "」"
        : value === undefined
          ? "等待掷骰"
          : (test.type === "record" ? "选前 " : "当前 ") + value);
    checks.push({ ok, label, hint, rows });
    for (const id of rows) {
      if (!ok) {
        failures.set(id, (failures.get(id) ?? 0) + 1);
        if (!blocked.has(id))
          blocked.set(id, (hint ? hint + " · " : "") + label);
      } else if (!met.has(id)) met.set(id, label);
    }
  }
  for (const [id, n] of failures)
    if (n > 1)
      blocked.set(id, blocked.get(id)! + "（另有 " + (n - 1) + " 条未满足）");
  return { blocked, met, checks };
}
