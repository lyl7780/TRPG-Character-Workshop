import type { ActiveRoute, Definition } from "./contracts";
import { isSelected, selection, type Picks } from "./data";
import type { PoolRule, Rules } from "./mechanics";

// The funding graph can have cycles. A paused payer suspends every buyer
// that depends on it, including indirect buyers. Each is visited once.
// Without choices this returns every pool that might ever be suspended.
export function poolPauses(rules: Rules, choices?: Picks) {
  const reasons = new Map<string, PoolRule>();
  if (rules.inactivePool) return reasons;
  const pools = [rules.pool, ...(rules.extraPools ?? [])];
  for (const p of pools) {
    const w = p.activeWhen;
    if (w && (!choices || isSelected(choices, w.source, w.row) !== w.expected))
      reasons.set(p.id, p);
  }
  if (!reasons.size) return reasons;
  const dependents = new Map<string, string[]>();
  for (const p of pools)
    for (const link of p.jointCosts ?? []) {
      const ids = dependents.get(link.pool) ?? [];
      ids.push(p.id);
      dependents.set(link.pool, ids);
    }
  for (const [id, root] of reasons)
    for (const buyer of dependents.get(id) ?? [])
      if (!reasons.has(buyer)) reasons.set(buyer, root);
  return reasons;
}

// Collect ALL potential conditions for static analysis. The first reason
// shown to a player is not enough for replay or circularity checks.
function gatesFor(rules: Rules, pool: PoolRule) {
  const gates: NonNullable<PoolRule["activeWhen"]>[] = [];
  const pools = [rules.pool, ...(rules.extraPools ?? [])];
  if (!pools.some((p) => p.activeWhen)) return gates;
  const byId = new Map(pools.map((p) => [p.id, p]));
  const visited = new Set([pool.id]);
  for (const id of visited) {
    const p = byId.get(id);
    if (p?.activeWhen) gates.push(p.activeWhen);
    for (const link of p?.jointCosts ?? []) visited.add(link.pool);
  }
  return gates;
}

export function gateFields(rules: Rules, pool: PoolRule) {
  return new Set(gatesFor(rules, pool).map((w) => w.source));
}

// Only reject structural contradictions. An optional empty selection may
// satisfy several negative conditions and remains a legitimate scenario.
export function gateConflict(d: Definition, pool: PoolRule) {
  if (!pool.jointCosts) return "";
  const requirements = new Map<
    string,
    { include: Set<string>; exclude: Set<string> }
  >();
  for (const w of gatesFor(d.rules, pool)) {
    const set = requirements.get(w.source) ?? {
      include: new Set<string>(),
      exclude: new Set<string>(),
    };
    requirements.set(w.source, set);
    (w.expected ? set.include : set.exclude).add(w.row);
  }
  for (const [id, { include, exclude }] of requirements) {
    const f = selection(d, id);
    if (!f) continue;
    if (
      include.size > (f.maxSelections ?? 1) ||
      [...include].some((row) => exclude.has(row)) ||
      f.exclusive?.some(
        (group) => group.rows.filter((row) => include.has(row)).length > 1,
      )
    )
      return (
        "联合扣费的启用条件互相冲突，「" +
        f.label +
        "」无法同时满足本池与扣费池的要求"
      );
  }
  return "";
}

type PoolView = { route?: ActiveRoute; suspended?: readonly string[] };
export function poolEnabled(view: PoolView, id: string) {
  return (
    (!view.route || view.route.pools.includes(id)) &&
    !view.suspended?.includes(id)
  );
}

// Stable across backup readers that might reorder the ledger's properties.
// One release must cover exactly these rows in one revision.
export function releaseTargets(ledger: Record<string, number>) {
  return Object.keys(ledger)
    .filter((id) => ledger[id] > 0)
    .sort();
}
