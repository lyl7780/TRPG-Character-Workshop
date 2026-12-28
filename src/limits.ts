import type { Definition } from "./contracts";
import {
  isSelected,
  numericLabel,
  optionsFor,
  selection,
  type Picks,
} from "./data";
import type { PoolRule, Pool } from "./mechanics";
import { costTo, spendable } from "./pricing";
import { chargeAt, type PaymentSource } from "./settlement";

export type PoolLimit = NonNullable<PoolRule["limits"]>[number];
export type LimitWhen = NonNullable<PoolLimit["when"]>;
type Edge = { priority: number; value: number; cause?: LimitWhen };
export type RankBounds = { min: number; max?: number; causes: LimitWhen[] };

export function conditionText(d: Definition, c: LimitWhen) {
  const name = selection(d, c.source)?.label ?? "失效选项";
  const row =
    optionsFor(d, c.source).find((r) => r.id === c.row)?.name ?? "失效记录";
  return name + (c.expected ? "包含" : "不含") + "「" + row + "」";
}

// Resolve each edge separately. A matching option can relax a default as
// well as tighten it. Equal priorities intersect, independent of array order.
export function poolBounds(d: Definition, p: PoolRule, choices: Picks) {
  const tableFor = new Map<string, string>();
  if (p.limits?.some((r) => r.table))
    for (const table of d.tables.collections ?? [])
      if (table.kind === "numbers")
        for (const r of table.rows) tableFor.set(r.id, table.id);
  const limits = (p.limits ?? []).filter(
    ({ when: w }) =>
      !w ||
      (selection(d, w.source)?.table === w.table &&
        isSelected(choices, w.source, w.row) === w.expected),
  );
  const targets = new Map(p.targets?.map((t) => [t.skill, t]));
  return (record: string): RankBounds => {
    const item = targets.get(record);
    let lower: Edge | undefined, upper: Edge | undefined;
    if (item?.min !== undefined) lower = { priority: 2, value: item.min };
    if (item?.max !== undefined) upper = { priority: 2, value: item.max };
    for (const l of limits) {
      if (l.record && l.record !== record) continue;
      if (l.table && tableFor.get(record) !== l.table) continue;
      const priority = (l.when ? 3 : 0) + (l.record ? 2 : l.table ? 1 : 0);
      if (
        l.min !== undefined &&
        (!lower ||
          priority > lower.priority ||
          (priority === lower.priority && l.min > lower.value))
      )
        lower = { priority, value: l.min, cause: l.when };
      if (
        l.max !== undefined &&
        (!upper ||
          priority > upper.priority ||
          (priority === upper.priority && l.max < upper.value))
      )
        upper = { priority, value: l.max, cause: l.when };
    }
    const causes = [lower?.cause, upper?.cause].filter(
      (x): x is LimitWhen => !!x,
    );
    if (
      causes.length === 2 &&
      JSON.stringify(causes[0]) === JSON.stringify(causes[1])
    )
      causes.pop();
    return { min: lower?.value ?? 0, max: upper?.value, causes };
  };
}

export const rankUnit = (pool: PoolRule) => (pool.pricing ? " 级" : " 点");
export function boundsText(d: Definition, pool: PoolRule, range: RankBounds) {
  const { min, max, causes } = range;
  const unit = rankUnit(pool);
  const from = causes.map((c) => conditionText(d, c)).join("、");
  const bound =
    max === undefined
      ? "至少 " + min
      : !min
        ? "最多 " + max
        : min === max
          ? "恰好 " + min
          : min + " 至 " + max;
  if (!from && !min && max === undefined) return "";
  return (
    (from ? from + "，" : "本池" + (pool.pricing ? "等级" : "投入") + " · ") +
    bound +
    unit
  );
}
export function rankIssue(pool: PoolRule, n: number, { min, max }: RankBounds) {
  const unit = rankUnit(pool);
  if (max !== undefined && min > max)
    return "下限 " + min + " 高于上限 " + max + "，请调整前置选择";
  if (max !== undefined && n > max)
    return (
      "已" +
      (pool.pricing ? "购 " : "投 ") +
      n +
      unit +
      "，超出上限 " +
      (n - max) +
      unit +
      "，请退回"
    );
  if (n < min) return "下限 " + min + unit + "，还差 " + (min - n) + unit;
  return "";
}

// Estimate from the active combination, not a sum of mutually exclusive
// overrides. Never suggest that a joint charge can be paid from this pool.
export function allocationAdvice(
  pool: Pool,
  items: { id: string }[],
  resolve: (id: string) => RankBounds,
  ledger: Record<string, number>,
  left: number,
  payments: PaymentSource[],
  receives: boolean,
) {
  const ranges = items.map((s) => resolve(s.id));
  const ranks = items.map((s) => ledger[s.id] ?? 0);
  const floors = ranges.map((r) => r.min),
    caps = ranges.map((r) => r.max ?? 10000);
  if (left < 0 || floors.some((n, i) => n > caps[i] || ranks[i] > caps[i]))
    return "";
  const remainingCost = (cost: (n: number) => number) =>
    floors.reduce(
      (sum, min, i) => sum + Math.max(0, cost(min) - cost(ranks[i])),
      0,
    );
  const need = remainingCost((rank) => costTo(pool, rank));
  const required = floors.reduce((sum, n) => sum + costTo(pool, n), 0);
  if (need > left) {
    const budget = left + ranks.reduce((sum, n) => sum + costTo(pool, n), 0);
    return required > budget && !receives
      ? "各项下限合计至少需要 " +
          required +
          " 点，当前预算只有 " +
          budget +
          " 点，请调整前置选择或预算来源。"
      : "补足各项下限还要 " +
          need +
          " 点，先从其他投入退回至少 " +
          (need - left) +
          " 点。";
  }
  for (const payer of payments) {
    if (!payer.ready) continue;
    const fee = remainingCost((rank) => chargeAt(pool, payer, rank));
    if (fee > payer.remaining && fee > 0)
      return (
        "补足下限还需从「" +
        payer.label +
        "」联合扣费 " +
        fee +
        " 点，差 " +
        (fee - payer.remaining) +
        " 点。"
      );
  }
  // Other buyers can still reduce a shared payer's remaining balance.
  if (pool.spendAll && !receives && left > need) {
    const after = ranks.map((n, i) => Math.max(n, floors[i]));
    const gap = left - need - spendable(pool, caps, left - need, after);
    if (gap > 0) {
      const budget = left + ranks.reduce((sum, n) => sum + costTo(pool, n), 0);
      const unavoidable =
        budget - required - spendable(pool, caps, budget - required, floors);
      if (unavoidable > 0)
        return (
          "按当前范围与价格，至少有 " +
          unavoidable +
          " 点用不完，请调整前置选择或预算来源。"
        );
      return "按当前分配还会剩 " + gap + " 点用不完，请先退回部分投入再分配。";
    }
  }
  return "";
}

// Structural checks apply even to inactive conditions. Do not let a missing
// row silently enable an exclusion, or an edited table change its meaning.
export function limitProblem(
  d: Definition,
  p: PoolRule,
  items: { id: string }[],
  maximum: number,
) {
  const valid = (n: number | undefined) =>
    n === undefined || (Number.isInteger(n) && n >= 0 && n <= 10000);
  const validPair = ({ min, max }: PoolLimit) =>
    valid(min) && valid(max) && (min ?? 0) <= (max ?? 10000);
  const itemIds = new Set(items.map((i) => i.id));
  for (const t of p.targets ?? []) {
    if (!validPair(t))
      return (
        "「" +
        numericLabel(d, t.skill) +
        "」的投入下限不能高于上限，范围须为 0 至 10000 的整数"
      );
  }
  const seen = new Set<string>();
  for (const [i, rule] of (p.limits ?? []).entries()) {
    const prefix = "第 " + (i + 1) + " 条分配范围 · ";
    const { table, record, when } = rule;
    if (table && record) return prefix + "请选择整表或单项中的一种";
    if (record && !itemIds.has(record)) return prefix + "数值项已失效或未勾选";
    if (
      table &&
      !d.tables.collections?.some(
        (t) =>
          t.kind === "numbers" &&
          t.id === table &&
          t.rows.some((r) => itemIds.has(r.id)),
      )
    )
      return prefix + "数值表已失效或没有勾选项目";
    if (rule.min === undefined && rule.max === undefined)
      return prefix + "请填写下限或上限";
    if (!validPair(rule))
      return prefix + "下限不能高于上限，范围须为 0 至 10000 的整数";
    if (when) {
      const f = selection(d, when.source);
      if (
        !f ||
        f.table !== when.table ||
        !optionsFor(d, f.id).some((r) => r.id === when.row)
      )
        return prefix + "前置选项已失效或已归档，请重新选择";
    }
    const key = JSON.stringify([
      table,
      record,
      when?.source,
      when?.row,
      when?.expected,
    ]);
    if (seen.has(key)) return prefix + "同一范围和前置条件重复，请合并到一条";
    seen.add(key);
  }
  if (!items.length) return "";
  // A conditional override may change the minimum. Only reject a static
  // impossibility here. Assess the actual combined limits during play.
  if (p.limits?.some((r) => r.when)) return "";
  const bounds = poolBounds(d, p, { inputs: {} });
  let required = 0;
  for (const row of items) {
    const { min, max } = bounds(row.id);
    if (min > (max ?? 10000))
      return "「" + numericLabel(d, row.id) + "」的投入下限高于上限";
    required += costTo(p, min);
  }
  if (required > maximum)
    return (
      "满足各项下限至少需要 " + required + " 点，预算最多 " + maximum + " 点"
    );
  return "";
}
