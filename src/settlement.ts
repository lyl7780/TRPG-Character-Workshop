import type { Accounts, PoolRule, Rules } from "./mechanics";
import { affordable, costTo, totalCost } from "./pricing";

export type JointCost = NonNullable<PoolRule["jointCosts"]>[number];
export type PaymentSource = JointCost & {
  label: string;
  remaining: number;
  ready: boolean;
};
export function budgetLinks(p: PoolRule) {
  return p.budgetRoll ? [p.budgetRoll, ...(p.extraBudgetRolls ?? [])] : [];
}

export function hasSharedLedger(rules: Rules) {
  return [rules.pool, ...(rules.extraPools ?? [])].some(
    (p) => p.extraBudgetRolls || p.jointCosts,
  );
}
export function account(
  rules: Rules,
  draft: Accounts,
  id: string,
): Record<string, number> {
  if (id === rules.pool.id) return draft.ledger;
  return draft.allocations?.[id] ?? {};
}

// Only the buyer's own ranks count. A charge on a second account neither
// grants a rank there nor initiates another set of joint charges.
export function changeCost(pool: PoolRule, from: number, to: number) {
  const delta = costTo(pool, to) - costTo(pool, from);
  return {
    delta,
    ...(pool.jointCosts
      ? {
          charges: pool.jointCosts.map(({ pool, cost, basis }) => ({
            pool,
            delta: cost * (basis === "rank" ? to - from : delta),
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
  const priced = link.basis === "paid" ? buyer : {};
  return (
    link.cost *
    (target === undefined
      ? totalCost(priced, ledger)
      : costTo(priced, ledger[target] ?? 0))
  );
}
export function paidFrom(
  rules: Rules,
  d: Accounts,
  pool: PoolRule,
  target?: string,
) {
  const own = account(rules, d, pool.id);
  let paid =
    target === undefined
      ? totalCost(pool, own)
      : costTo(pool, own[target] ?? 0);
  for (const { buyer, link } of incoming(rules, pool.id))
    paid += shareFor(account(rules, d, buyer.id), buyer, link, target);
  return paid;
}

// Convert each remaining companion balance to either remaining ranks or
// remaining primary spend. No rounding is applied to the actual charge.
export function buyingLimit(
  pool: PoolRule,
  left: number,
  current: number,
  cap: number,
  sources: PaymentSource[],
) {
  let money = left;
  for (const source of sources) {
    if (!source.ready) return current;
    const units = Math.floor(source.remaining / source.cost);
    if (source.basis === "rank") cap = Math.min(cap, current + units);
    else money = Math.min(money, units);
  }
  return affordable(pool, costTo(pool, current) + money, cap);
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
  }
  return "";
}
