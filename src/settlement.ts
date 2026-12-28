import type { Accounts, PoolRule, Rules } from "./mechanics";
import { affordable, costTo, totalCost } from "./pricing";

export type JointCost = NonNullable<PoolRule["jointCosts"]>[number];
export type PaymentSource = JointCost & {
  label: string;
  remaining: number;
  ready: boolean;
  unavailable?: "待掷骰" | "预算异常";
};
export function budgetLinks(p: PoolRule) {
  return p.budgetRoll ? [p.budgetRoll, ...(p.extraBudgetRolls ?? [])] : [];
}

export function hasLimits(pool: PoolRule) {
  return !!pool.limits || !!pool.targets?.some((t) => t.min !== undefined);
}
export const hasLiveRules = (pool: PoolRule) =>
  !!pool.activeWhen || !!pool.budgetRecords || hasLimits(pool);
export const usesLiveRules = (rules: Rules) =>
  [rules.pool, ...(rules.extraPools ?? [])].some(hasLiveRules);
export function hasSharedLedger(rules: Rules) {
  return [rules.pool, ...(rules.extraPools ?? [])].some(
    (p) => p.extraBudgetRolls || p.jointCosts || hasLiveRules(p),
  );
}
export function usesUnits(p: PoolRule) {
  return !!p.jointCosts?.some((c) => c.unit);
}
export function minimumBudgetSpec(rules: Rules) {
  if ([rules.pool, ...(rules.extraPools ?? [])].some((p) => p.activeWhen))
    return "0.2.22";
  if (usesLiveRules(rules)) return "0.2.21";
  if ([rules.pool, ...(rules.extraPools ?? [])].some(usesUnits))
    return "0.2.19";
  return hasSharedLedger(rules) ? "0.2.10" : "0.2.7";
}
export function account(
  rules: Rules,
  draft: Accounts,
  id: string,
): Record<string, number> {
  if (id === rules.pool.id) return draft.ledger;
  return draft.allocations?.[id] ?? {};
}

// Round the accumulated basis of ONE target. Rounding individual clicks
// would make a split purchase or a refund change the price of the same rank.
export function chargeGroups(link: JointCost, basis: number) {
  const unit = link.unit;
  if (!unit) return basis;
  return unit.rounding === "ceil"
    ? Math.ceil(basis / unit.size)
    : Math.floor(basis / unit.size);
}
export function chargeAt(pool: PoolRule, link: JointCost, rank: number) {
  const basis = link.basis === "rank" ? rank : costTo(pool, rank);
  return chargeGroups(link, basis) * link.cost;
}
// Only the buyer's own ranks count. A charge on a second account neither
// grants a rank there nor initiates another set of joint charges.
export function changeCost(pool: PoolRule, from: number, to: number) {
  const delta = costTo(pool, to) - costTo(pool, from);
  return {
    delta,
    ...(pool.jointCosts
      ? {
          charges: pool.jointCosts.map((link) => ({
            pool: link.pool,
            delta: chargeAt(pool, link, to) - chargeAt(pool, link, from),
          })),
        }
      : {}),
  };
}
export function incoming(rules: Rules, pool: string) {
  return [rules.pool, ...(rules.extraPools ?? [])].flatMap((buyer) => {
    const link = buyer.jointCosts?.find((c) => c.pool === pool);
    return link ? [{ buyer, link }] : [];
  });
}
export function shareFor(
  ledger: Record<string, number>,
  buyer: PoolRule,
  link: JointCost,
  target?: string,
) {
  if (target !== undefined) return chargeAt(buyer, link, ledger[target] ?? 0);
  return Object.values(ledger).reduce(
    (sum, rank) => sum + chargeAt(buyer, link, rank),
    0,
  );
}
export function paidFrom(
  rules: Rules,
  d: Accounts,
  pool: PoolRule,
  target?: string,
  suspended?: ReadonlySet<string>,
) {
  const own = account(rules, d, pool.id);
  let paid =
    target === undefined
      ? totalCost(pool, own)
      : costTo(pool, own[target] ?? 0);
  for (const { buyer, link } of incoming(rules, pool.id))
    if (!suspended?.has(buyer.id))
      paid += shareFor(account(rules, d, buyer.id), buyer, link, target);
  return paid;
}

// The ceiling is absolute, not just a number of extra ranks. Already paid
// groups can still have unused room even with a zero remaining balance.
export function buyingLimit(
  pool: PoolRule,
  left: number,
  current: number,
  cap: number,
  sources: PaymentSource[],
) {
  // A previous selection can leave a debt. Never force a negative rank,
  // and let the caller offer partial refunds even above the new ceiling.
  let money = costTo(pool, current) + left;
  for (const source of sources) {
    if (!source.ready) return current;
    const groups = Math.floor(
      (source.remaining + chargeAt(pool, source, current)) / source.cost,
    );
    const size = source.unit?.size ?? 1;
    const bound =
      groups * size + (source.unit?.rounding === "floor" ? size - 1 : 0);
    if (source.basis === "rank") cap = Math.min(cap, bound);
    else money = Math.min(money, bound);
  }
  return Math.max(0, affordable(pool, money, cap));
}
export function jointProblem(rules: Rules, pool: PoolRule) {
  const linked = pool.jointCosts;
  if (!linked) return "";
  const pools = [rules.pool, ...(rules.extraPools ?? [])];
  const other = new Set<string>();
  for (const c of linked) {
    if (c.pool === pool.id) return "不能向本池重复扣费，请选择其他点数池";
    if (other.has(c.pool)) return "联合扣费不能重复指定同一个点数池";
    other.add(c.pool);
    if (!pools.some((p) => p.id === c.pool)) return "联合扣费找不到对应点数池";
    if (!Number.isInteger(c.cost) || c.cost < 1 || c.cost > 10000)
      return "联合扣费单价须为 1 至 10000 的整数";
    if (c.unit) {
      const { size, rounding } = c.unit;
      if (!Number.isInteger(size) || size < 2 || size > 10000)
        return "联合扣费的每组数量须为 2 至 10000 的整数";
      if (rounding !== "floor" && rounding !== "ceil")
        return "请选择联合扣费的余数处理方式";
    }
  }
  return "";
}
