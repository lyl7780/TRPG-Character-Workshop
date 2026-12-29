import {
  supports,
  type Definition,
  type Advancement,
  type GrowthRules,
} from "./contracts";
import { numericRows, numericLabel } from "./data";
import type { Draft } from "./engine";

export type GrowthAction =
  | { action: "growth.session"; payload: { value: string } }
  | { action: "growth.set"; payload: { target: string; amount: number } }
  | {
      action: "growth.allocate";
      payload: { pool: string; target: string; amount: number };
    }
  | { action: "growth.reset"; payload: Record<string, never> }
  | { action: "growth.commit"; payload: Record<string, never> };

export function growthProblem(d: Definition) {
  const plan = d.rules.growth;
  if (!plan) return "";
  if (!supports(d.manifest.specVersion, "0.2.24")) return "成长需要规约 0.2.24";
  if (!plan.label.trim() || plan.label.length > 50)
    return "请填写 1 至 50 字的成长点数名称";
  const valid = (n: number) => Number.isInteger(n) && n > 0 && n <= 10000;
  if (!valid(plan.budget)) return "每次成长的可用点数应为 1 至 10000 的整数";
  if (!plan.targets.length) return "请为成长添加至少一个数值项";
  const active = new Set(numericRows(d).map((r) => r.id));
  const seen = new Set<string>();
  for (const t of plan.targets) {
    if (!active.has(t.record))
      return "成长项目「" + t.record + "」缺少可用数值项";
    const label = numericLabel(d, t.record);
    if (seen.has(t.record)) return "成长项目「" + label + "」重复";
    seen.add(t.record);
    if (!valid(t.cost) || t.cost > plan.budget)
      return "「" + label + "」的单价须为正整数且不超过每次成长可用点数";
    if (t.limit !== undefined && !valid(t.limit))
      return "「" + label + "」的累计成长上限须为 1 至 10000 的整数";
  }
  return "";
}
export function growthTotals(advances: Advancement[] | undefined) {
  const totals = new Map<string, number>();
  for (const entry of advances ?? [])
    for (const row of entry.entries)
      totals.set(row.record, (totals.get(row.record) ?? 0) + row.amount);
  return totals;
}
export const growthCost = (entry: Advancement) =>
  entry.entries.reduce((total, row) => total + row.paid, 0);

export class GrowthConflict extends Error {}
function invalid(message: string): never {
  throw new GrowthConflict(message);
}
function rules(m: Definition) {
  if (!m.rules.growth) return invalid("本规则没有启用成长。");
  return m.rules.growth;
}
type Prices = Map<string, GrowthRules["targets"][number]>;
function prices(plan: GrowthRules): Prices {
  return new Map(plan.targets.map((t) => [t.record, t]));
}

// The per-session allowance cannot be transferred to character creation
// or a later session. Existing credited ranks can only be restored as a whole
// by returning to a prior formal version.
function quote(
  m: Definition,
  items: Prices,
  points: Record<string, number>,
  earned: Map<string, number>,
) {
  const plan = rules(m);
  let spent = 0;
  const entries = Object.entries(points).map(([record, amount]) => {
    const item = items.get(record);
    if (!item)
      return invalid("「" + numericLabel(m, record) + "」不在可成长的项目中。");
    if (!Number.isInteger(amount) || amount <= 0 || amount > 10000)
      return invalid("每项提升须为正整数。");
    const total = (earned.get(record) ?? 0) + amount;
    if (item.limit !== undefined && total > item.limit)
      return invalid(
        "「" +
          numericLabel(m, record) +
          "」累计最多成长 " +
          item.limit +
          " 点。",
      );
    const paid = amount * item.cost;
    spent += paid;
    if (spent > plan.budget)
      return invalid(
        plan.label + "不足，本次最多可用 " + plan.budget + " 点。",
      );
    return { record, amount, paid };
  });
  return { entries, spent, remaining: plan.budget - spent };
}
export function growthBill(m: Definition, d: Draft) {
  const plan = rules(m);
  return quote(
    m,
    prices(plan),
    d.growthDraft?.amounts ?? {},
    growthTotals(d.advances),
  );
}
export function verifyGrowth(m: Definition, d: Draft) {
  if (!d.advances && !d.growthDraft) return;
  const plan = rules(m),
    items = prices(plan);
  const totals = new Map<string, number>();
  const occupied = new Set<number | undefined>([
    ...d.rolls.map((r) => r.revision),
    ...(d.choiceChanges ?? []).map((r) => r.revision),
    ...(d.purchases ?? []).map((r) => r.revision),
    ...(d.draws ?? []).map((r) => r.revision),
  ]);
  let last = 0;
  for (const turn of d.advances ?? []) {
    const { entries, revision, session } = turn;
    if (
      !session.trim() ||
      session !== session.trim() ||
      revision <= last ||
      revision > d.revision ||
      occupied.has(revision)
    )
      invalid("成长记录的场次或先后顺序不正确。");
    last = revision;
    const points = Object.fromEntries(entries.map((e) => [e.record, e.amount]));
    if (Object.keys(points).length !== entries.length)
      invalid("同一次成长有重复项目。");
    const expected = quote(m, items, points, totals);
    for (const [i, e] of entries.entries()) {
      if (e.paid !== expected.entries[i].paid)
        invalid(
          "「" +
            numericLabel(m, e.record) +
            "」的历史成长费用与当前规则不匹配。",
        );
      totals.set(e.record, (totals.get(e.record) ?? 0) + e.amount);
    }
  }
  if (d.growthDraft) {
    const { baseRevision, amounts } = d.growthDraft;
    if (
      baseRevision >= d.revision ||
      last > baseRevision ||
      d.subflow ||
      [...occupied].some((r) => r !== undefined && r > baseRevision) ||
      !m.flows.nodes.some((n) => n.id === d.node && n.type === "end")
    )
      invalid("成长草稿的正式版本或流程位置不正确。");
    quote(m, items, amounts, totals);
  }
}

export function beginGrowth(m: Definition, head: Draft): Draft {
  rules(m);
  if (
    head.growthDraft ||
    head.subflow ||
    !m.flows.nodes.some((n) => n.id === head.node && n.type === "end")
  )
    return invalid("请先完成角色并结束正在进行的编辑。");
  const copy = structuredClone(head);
  copy.growthDraft = { baseRevision: head.revision, session: "", amounts: {} };
  copy.revision++;
  copy.receipts = {};
  return copy;
}
export function growthBase(pending: Draft): Draft {
  const { growthDraft, ...source } = pending;
  if (!growthDraft) return invalid("找不到成长草稿。");
  return { ...source, revision: growthDraft.baseRevision, receipts: {} };
}
export function requireGrowthBase(pending: Draft, head?: Draft) {
  if (!pending.growthDraft) return;
  const base = growthBase(pending);
  // Unpacked archives may construct the same draft in another key order.
  if (!head || head.growthDraft) invalid("成长草稿缺少对应的正式版本。");
  const keys = new Set([
    ...Object.keys(base),
    ...Object.keys(head),
  ] as (keyof Draft)[]);
  for (const k of keys)
    if (k !== "receipts" && JSON.stringify(base[k]) !== JSON.stringify(head[k]))
      invalid("成长草稿与原正式版本不一致。");
}
export function stageGrowth(
  m: Definition,
  d: Draft,
  action: Extract<GrowthAction, { action: "growth.session" | "growth.set" }>,
) {
  const pending = d.growthDraft;
  if (!pending) return invalid("请先开始成长。");
  if (action.action === "growth.session") {
    pending.session = action.payload.value;
    return;
  }
  if (pending.topUps) return invalid("请先撤回本次补分，再调整成长项目。");
  const { target, amount } = action.payload;
  if (!rules(m).targets.some((t) => t.record === target))
    invalid("该数值项不能成长。");
  if (amount) pending.amounts[target] = amount;
  else delete pending.amounts[target];
  growthBill(m, d);
}
export function applyGrowth(m: Definition, d: Draft) {
  const pending = d.growthDraft;
  if (!pending) return invalid("请先开始成长。");
  const { entries } = growthBill(m, d);
  if (!entries.length) invalid("请至少提升一项数值。");
  const session =
    pending.session.trim() ||
    "第 " + ((d.advances?.length ?? 0) + 1) + " 次成长";
  // Reserve the revision immediately before the first supplemental purchase.
  const revision = pending.topUps
    ? pending.topUps[0].revision - 1
    : d.revision + 1;
  (d.advances ??= []).push({ session, entries, revision });
  delete d.growthDraft;
}
