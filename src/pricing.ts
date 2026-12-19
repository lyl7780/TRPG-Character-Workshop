import { maxTiers, supports, type Definition } from "./contracts";

type Price = Pick<Definition["rules"]["pool"], "pricing">;
export type Tier = NonNullable<Price["pricing"]>[number];
export const usesPaid = (item: { when: string; amount: string }) =>
  /\bpaid\b/.test(item.when + " " + item.amount);
export function pricingAllowed(d: Definition) {
  return (
    supports(d.manifest.specVersion, "0.2.5") ||
    (![d.rules.pool, ...(d.rules.extraPools ?? [])].some((p) => p.pricing) &&
      !d.rules.modifiers?.some(usesPaid))
  );
}

export function pricingProblem({ pricing }: Price) {
  if (!pricing) return "";
  if (!pricing.length || pricing.length > maxTiers)
    return "请设置 1 至 " + maxTiers + " 个价格档位";
  if (pricing[0].from !== 1) return "首档必须从第 1 级开始";
  const valid = (v: number) => Number.isInteger(v) && v > 0 && v <= 10000;
  for (const [i, t] of pricing.entries()) {
    if (!valid(t.from) || !valid(t.cost))
      return "第 " + (i + 1) + " 档的起始等级和单价须为 1 至 10000 的整数";
    if (i && t.from <= pricing[i - 1].from)
      return "第 " + (i + 1) + " 档的起始等级必须高于上一档";
  }
  return "";
}

// Intervals use purchased ranks in this account only. Base, rolls, bonuses
// and other accounts must never shift the first billable rank.
export function costTo({ pricing }: Price, rank: number) {
  if (!pricing) return rank;
  let total = 0;
  for (let i = 0; i < pricing.length && pricing[i].from <= rank; i++) {
    const end = Math.min(rank, (pricing[i + 1]?.from ?? Infinity) - 1);
    total += (end - pricing[i].from + 1) * pricing[i].cost;
  }
  return total;
}

export function totalCost(pool: Price, ledger: Record<string, number>) {
  return Object.values(ledger).reduce((n, rank) => n + costTo(pool, rank), 0);
}

export function affordable({ pricing }: Price, money: number, cap: number) {
  if (!pricing) return Math.min(cap, money);
  let rank = 0;
  for (let i = 0; i < pricing.length && rank < cap; i++) {
    const end = Math.min(cap, (pricing[i + 1]?.from ?? Infinity) - 1);
    const { cost } = pricing[i];
    const count = Math.min(end - rank, Math.floor(money / cost));
    rank += count;
    if (rank < end) break;
    money -= count * cost;
  }
  return rank;
}

export function bill({ pricing }: Price, from: number, to: number) {
  const low = Math.min(from, to),
    high = Math.max(from, to);
  const parts = (pricing ?? [{ from: 1, cost: 1 }]).flatMap((tier, i) => {
    const start = Math.max(low + 1, tier.from);
    const end = Math.min(high, (pricing?.[i + 1]?.from ?? Infinity) - 1);
    return end >= start ? [{ start, end, cost: tier.cost }] : [];
  });
  return from > to ? parts.reverse() : parts;
}

// Find the best attainable spend without exceeding the budget. Bit i denotes
// a reachable total. For one item, try only contiguous prefixes of its price
// curve, never a cheap later tier in isolation. A whole equal-price span
// needs logarithmically many shifts even at the 10,000 point limit.
export function spendable(
  pool: Price,
  limits: number[],
  money: number,
  ranks?: number[],
) {
  // Studio may open incomplete drafts before the MOD validator runs.
  if (money <= 0 || pricingProblem(pool)) return 0;
  if (!pool.pricing)
    return Math.min(
      money,
      limits.reduce((n, cap, i) => n + cap - (ranks?.[i] ?? 0), 0),
    );
  return (
    reachable(pool, limits, money, 1n << BigInt(money), ranks).toString(2)
      .length - 1
  );
}

// Dynamic spend-all pools must also be feasible between the two endpoints.
// Compute the price curve once for all the budgets under consideration.
export function firstUnspendable(
  pool: Price,
  limits: number[],
  budgets: number[],
) {
  if (!pool.pricing) {
    const capacity = limits.reduce((sum, n) => sum + n, 0);
    return budgets.find((amount) => amount > capacity);
  }
  const bits = reachable(pool, limits, Math.max(0, ...budgets), 0n);
  return budgets.find((amount) => !(bits & (1n << BigInt(amount))));
}

export function reachable(
  pool: Price,
  limits: number[],
  money: number,
  goal: bigint,
  ranks?: number[],
) {
  const ceiling = 1n << BigInt(money);
  const mask = (ceiling << 1n) - 1n;
  let bits = 1n;
  const caps = ranks ? limits : [...limits].sort((a, b) => b - a);
  for (const [i, cap] of caps.entries()) {
    const start = ranks?.[i] ?? 0;
    const end = affordable(pool, money + costTo(pool, start), cap);
    let next = bits;
    let paid = 0;
    for (const part of bill(pool, start, end)) {
      let run = (bits << BigInt(paid)) & mask;
      const count = part.end - part.start + 1;
      let left = count;
      for (let chunk = 1; left > 0; chunk *= 2) {
        const n = Math.min(chunk, left);
        run = (run | (run << BigInt(n * part.cost))) & mask;
        left -= n;
      }
      next |= run;
      if (next & goal) return next;
      paid += count * part.cost;
    }
    // With equal starts and descending caps later items offer only a subset.
    if (next === bits && !ranks) break;
    bits = next;
  }
  return bits;
}
