import type { ActiveRoute, Definition } from "./contracts";
import type { InputState } from "./routes";
import { optionKey, numericRows, selectedValue, selectionKeys } from "./data";
import { usesPool } from "./formula";
import { growthTotals } from "./growth";
import { modifierPlan } from "./derivation";
import { balance, effectiveRoll, poolRules, rollRules } from "./mechanics";
import { account, paidFrom } from "./settlement";
import { poolPauses } from "./poolActivation";
import { contribution } from "./dicePair";
import type { RollRecord } from "./mechanics";

// Pure projection of an already resolved input set. Calling it never rolls,
// changes choices or filters the path. Eligibility and the character use the
// same contribution ordering, formulas, balances and spending ledger.
export function calculate(m: Definition, d: InputState, route?: ActiveRoute) {
  const rules = m.rules,
    rolls = rollRules(rules),
    pools = poolRules(rules);
  const values: Record<string, string | number> = { ...d.inputs };
  const labels = new Map<string, string | undefined>();
  for (const field of m.model.fields) {
    if (field.type !== "choice") continue;
    const label = selectedValue(m, d, field.id);
    labels.set(field.id, label);
    if (m.tables.collections && label !== undefined) values[field.id] = label;
  }
  const results = new Map<string, RollRecord>();
  for (const rule of rolls) {
    const chosen = effectiveRoll(rule, d.rolls);
    if (chosen) {
      values[rule.target] = chosen.total;
      results.set(rule.target, chosen);
    }
  }
  const selected = selectionKeys(m, d);
  const pauses = poolPauses(rules, d);
  const suspended = new Set(
    pools
      .filter((p) => pauses.has(p.id) && (!route || route.pools.includes(p.id)))
      .map((p) => p.id),
  );
  const contributing = suspended.size
    ? pools.filter((p) => !suspended.has(p.id))
    : pools;
  const balances = new Map<string, number>();
  const evaluating = new Set<string>();
  const gains = growthTotals(d.advances);
  const rows = numericRows(m);
  const byId = new Map(rows.map((row) => [row.id, row]));
  type Contribution = Definition["rules"]["effects"][number] & {
    read?: { record: string; value: number };
  };
  const computed = new Map<
    string,
    (typeof rows)[number] & {
      spent: number;
      growth?: number;
      sources: Contribution[];
      total: number;
    }
  >();
  const plan = modifierPlan(m, rows, gains);
  // Resolve a budget on demand. A formula may read a different pool's
  // remaining points before that pool's funding row in declaration order.
  function available(id: string): number {
    const cached = balances.get(id);
    if (cached !== undefined) return cached;
    const pool = pools.find((p) => p.id === id);
    if (!pool || suspended.has(id) || (route && !route.pools.includes(id)))
      return 0;
    const scores: Record<string, number> = {};
    for (const link of pool.budgetRecords ?? [])
      scores[link.record] = compute(link.record);
    const n = balance(rules, { ...d, snapshot: { values: scores } }, pool);
    balances.set(id, n);
    return n;
  }
  function compute(id: string): number {
    const known = computed.get(id);
    if (known) return known.total;
    if (evaluating.has(id)) throw Error("预算循环引用，请更换数值来源");
    evaluating.add(id);
    const { steps } = plan.get(id)!;
    const s = byId.get(id)!;
    const spent = contributing.reduce(
      (sum, p) => sum + (account(rules, d, p.id)[s.id] ?? 0),
      0,
    );
    const sources: Contribution[] = rules.effects.filter(
      (e) =>
        e.target === s.id &&
        selected.has(e.field ? optionKey(e.field, e.source) : e.source),
    );
    const bonus = sources.reduce((n, e) => n + e.add, 0);
    for (const rule of rolls) {
      const rolled = results.get(rule.target);
      const add = rolled && contribution(rule, rolled, s.id);
      if (add !== undefined)
        sources.push({ source: rule.id, target: s.id, add });
    }
    for (const { rule, read, evaluate } of steps) {
      const poolId = rule.pool ?? rules.pool.id;
      const expression = rule.when + " " + rule.amount;
      if (
        !rules.inactivePool &&
        (suspended.has(poolId) || (route && !route.pools.includes(poolId))) &&
        usesPool(rule)
      )
        continue;
      if (route) {
        if (rule.selected && !route.fields.includes(rule.selected.field))
          continue;
        if (
          !rules.inactiveRoll &&
          /\broll\b/.test(expression) &&
          !route.fields.includes(rule.rollTarget ?? rules.roll.target)
        )
          continue;
      }
      const pool = pools.find((p) => p.id === poolId);
      const ranks = account(rules, d, poolId)[s.id] ?? 0;
      const context = {
        source: read ? compute(read) : 0,
        base: s.base,
        bonus,
        spent: ranks,
        // Reserved charges reduce available money, but cannot grant a bonus.
        paid: pool ? paidFrom(rules, d, pool, s.id, suspended) : 0,
        remaining: /\bremaining\b/.test(rule.when + " " + rule.amount)
          ? available(poolId)
          : 0,
        roll: results.get(rule.rollTarget ?? rules.roll.target)?.total ?? 0,
      };
      const add = evaluate(context, selected);
      if (add !== undefined)
        sources.push({
          source: rule.id,
          target: s.id,
          add,
          ...(read ? { read: { record: read, value: context.source } } : {}),
        });
    }
    const growth = gains.get(id) ?? 0;
    const total =
      s.base + spent + growth + sources.reduce((n, e) => n + e.add, 0);
    computed.set(id, {
      ...s,
      spent,
      ...(growth ? { growth } : {}),
      sources,
      total,
    });
    evaluating.delete(id);
    return total;
  }
  for (const id of plan.keys()) compute(id);
  const accounts = pools.map(({ id, label }) => ({
    id,
    label,
    remaining: available(id),
  }));
  const remaining = accounts[0]?.remaining ?? 0;
  const skills = rows.map((row) => {
    const item = computed.get(row.id)!;
    values[row.id] = item.total;
    return item;
  });
  return {
    ...(route ? { route } : {}),
    ...(suspended.size ? { suspended: [...suspended] } : {}),
    values,
    skills,
    remaining,
    ...(accounts.length > 1 ? { pools: accounts } : {}),
    ...(m.tables.collections
      ? {
          displayName: m.model.nameField
            ? (d.inputs[m.model.nameField] ?? "")
            : "",
        }
      : {}),
    fields: m.model.fields.map((f) => ({
      label: f.label,
      ...(route && !route.fields.includes(f.id) ? { hidden: true } : {}),
      value: f.type === "choice" ? labels.get(f.id) : values[f.id],
    })),
  };
}
