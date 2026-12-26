import type { PoolRule } from "./mechanics";
import { affordable, costTo } from "./pricing";
import { chargeGroups, type JointCost } from "./settlement";

// Count whole groups, before multiplying by the companion's price. Bit n
// means that n groups can be billed. Only the direct buyer pays for ranks.
// A supplied minimumBasis also requires spending exactly the primary budget.
export function unitTotals(
  buyer: PoolRule,
  link: JointCost,
  caps: number[],
  budget: number,
  minimumBasis?: number,
): { min: number; max: number; mask?: bigint } {
  const { size, rounding } = link.unit!;
  const mustSpend = minimumBasis !== undefined;
  const rankCap = affordable(buyer, budget, budget);
  const limits = caps.map((cap) => Math.min(rankCap, cap)).filter(Boolean);
  const basis = (rank: number) =>
    link.basis === "rank" ? rank : costTo(buyer, rank);
  // In large projects avoid an unbounded quadratic table. Upper and lower
  // bounds are deliberately inclusive: an imprecise estimate cannot reject a
  // possible completion. Real purchases and final balances are always exact.
  const work = limits.reduce((sum, n) => sum + n, 0) * budget;
  if (limits.length > 1 && work > 200_000) {
    const starts = Math.min(limits.length, budget);
    const max = Math.min(
      limits.reduce((sum, cap) => sum + chargeGroups(link, basis(cap)), 0),
      rounding === "ceil"
        ? starts + Math.floor((budget - starts) / size)
        : Math.floor(budget / size),
    );
    const free =
      rounding === "floor"
        ? limits.reduce((sum, cap) => sum + Math.min(size - 1, basis(cap)), 0)
        : 0;
    const min = Math.ceil(Math.max(0, (minimumBasis ?? 0) - free) / size);
    return { min, max };
  }
  const charges = Array.from({ length: Math.max(0, ...limits) }, (_, i) => ({
    paid: costTo(buyer, i + 1),
    groups: BigInt(chargeGroups(link, basis(i + 1))),
  }));
  let mask = 0n;
  if (limits.length < 2) {
    if (!mustSpend || !budget) mask = 1n;
    for (const { paid, groups } of charges)
      if (!mustSpend || paid === budget) mask |= 1n << groups;
  } else {
    // Each item contributes one price prefix or nothing. Descending spend
    // prevents a second prefix of the same item being picked in this pass.
    const bySpend = Array<bigint>(budget + 1).fill(0n);
    bySpend[0] = 1n;
    for (const cap of limits) {
      for (let total = budget; total > 0; total--) {
        for (let i = 0; i < cap && charges[i].paid <= total; i++) {
          const { paid, groups } = charges[i];
          bySpend[total] |= bySpend[total - paid] << groups;
        }
      }
    }
    mask = mustSpend
      ? bySpend[budget]
      : bySpend.reduce((all, counts) => all | counts, 0n);
  }
  // The primary pool reports its own unreachable mandatory budget.
  if (!mask) return { min: 0, max: 0, mask };
  return {
    min: (mask & -mask).toString(2).length - 1,
    max: mask.toString(2).length - 1,
    mask,
  };
}
