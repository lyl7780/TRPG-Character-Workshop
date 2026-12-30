import {
  supports,
  type Definition,
  type Advancement,
  type GrowthRules,
} from "./contracts";
import {
  invalid,
  checkProblem,
  verifyCheck,
  runCheck,
  yieldOf,
  nextRound,
  checksAllowed,
} from "./growthChecks";
export { GrowthConflict } from "./growthChecks";
import type { GrowthAttempt, CampaignLink } from "./contracts";
import { validDate, claimed, sameSession } from "./campaign";
import type { Roller } from "./dice";
import { numericRows, numericLabel } from "./data";
import type { Draft } from "./engine";

export type GrowthAction =
  | { action: "growth.session"; payload: { value: string } }
  | { action: "growth.check"; payload: { target: string } }
  | { action: "growth.decline"; payload: { target: string; decline: boolean } }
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
  if (!checksAllowed(d)) return "成长检定需要规约 0.2.27";
  if (!plan.label.trim() || plan.label.length > 50)
    return "请填写 1 至 50 字的成长点数名称";
  const valid = (n: number) => Number.isInteger(n) && n > 0 && n <= 10000;
  if (
    !valid(plan.budget) &&
    !(
      plan.budget === 0 &&
      plan.targets.length &&
      plan.targets.every((t) => t.check && t.cost === 0)
    )
  )
    return "每次成长的可用点数应为 1 至 10000 的整数，仅免费检定可设为 0";
  if (!plan.targets.length) return "请为成长添加至少一个数值项";
  const active = new Set(numericRows(d).map((r) => r.id));
  const seen = new Set<string>();
  const verified = new Set<string>();
  for (const t of plan.targets) {
    if (!active.has(t.record))
      return "成长项目「" + t.record + "」缺少可用数值项";
    const label = numericLabel(d, t.record);
    if (seen.has(t.record)) return "成长项目「" + label + "」重复";
    seen.add(t.record);
    if ((!valid(t.cost) && !(t.check && t.cost === 0)) || t.cost > plan.budget)
      return (
        "「" +
        label +
        (t.check
          ? "」的检定费用须为非负整数且不超过每次成长可用点数"
          : "」的单价须为正整数且不超过每次成长可用点数")
      );
    if (t.check) {
      const key = JSON.stringify(t.check);
      if (!verified.has(key)) {
        const problem = checkProblem(t.check);
        if (problem) return "「" + label + "」" + problem;
        verified.add(key);
      }
    }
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
  round: number,
  checks: GrowthAttempt[] = [],
  declined: string[] = [],
  campaign?: CampaignLink,
) {
  const plan = rules(m);
  const budget = campaign?.allowance ?? plan.budget;
  if (
    campaign &&
    (!validDate(campaign.date) ||
      !campaign.name.trim() ||
      !campaign.title.trim() ||
      !Number.isInteger(budget) ||
      budget < 0 ||
      budget > plan.budget)
  )
    invalid("战役场次或成长额度与规则不匹配。");
  let spent = 0;
  const entries: Advancement["entries"] = Object.entries(points).map(
    ([record, amount]) => {
      const item = items.get(record);
      if (!item)
        return invalid(
          "「" + numericLabel(m, record) + "」不在可成长的项目中。",
        );
      if (item.check)
        invalid(
          "「" + numericLabel(m, record) + "」须通过成长检定，不能直接分配。",
        );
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
      if (spent > budget)
        return invalid(plan.label + "不足，本次最多可用 " + budget + " 点。");
      return { record, amount, paid };
    },
  );
  const seen = new Set(Object.keys(points));
  const skipped = new Set(declined);
  if (skipped.size !== declined.length) invalid("同一项成长检定被重复放弃。");
  for (const check of checks) {
    const { record } = check;
    const item = items.get(record);
    if (!item || seen.has(record))
      invalid("同一次成长有重复或无效的检定项目。");
    if (check.campaign && (!campaign || !sameSession(campaign, check.campaign)))
      invalid("已投骰面属于另一场战役成长。");
    verifyCheck(item, check, round);
    seen.add(record);
    const paid = item.cost;
    spent += paid;
    if (spent > budget)
      invalid(plan.label + "不足，本次最多可用 " + budget + " 点。");
    const potential = yieldOf(item, check, earned.get(record) ?? 0);
    const declined = skipped.delete(record);
    if (declined && !potential) invalid("这次检定没有可放弃的提升。");
    entries.push({
      record,
      paid,
      amount: declined ? 0 : potential,
      check,
      ...(declined ? { declined: true as const } : {}),
    });
  }
  if (skipped.size) invalid("找不到已经投过的成长检定。");
  return { entries, spent, remaining: budget - spent };
}
export function growthBill(m: Definition, d: Draft) {
  const plan = rules(m);
  return quote(
    m,
    prices(plan),
    d.growthDraft?.amounts ?? {},
    growthTotals(d.advances),
    nextRound(d),
    d.growthDraft?.checks,
    d.growthDraft?.declined,
    d.growthDraft?.campaign,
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
  const sessions = new Set<string>();
  const recordSession = (link?: CampaignLink) => {
    if (!link) return;
    const key = link.campaignId + ":" + link.sessionId;
    if (sessions.has(key)) invalid("同一战役场次不能重复成长。");
    sessions.add(key);
  };
  let last = 0;
  for (const [index, turn] of (d.advances ?? []).entries()) {
    recordSession(turn.campaign);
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
    const manual = entries.filter((e) => !("check" in e));
    const rolls = entries.flatMap((e) => ("check" in e ? [e.check] : []));
    const declined = entries.flatMap((e) =>
      "declined" in e && e.declined ? [e.record] : [],
    );
    const points = Object.fromEntries(manual.map((e) => [e.record, e.amount]));
    if (Object.keys(points).length !== manual.length)
      invalid("同一次成长有重复项目。");
    const expected = quote(
      m,
      items,
      points,
      totals,
      index + 1,
      rolls,
      declined,
      turn.campaign,
    );
    for (const [i, e] of entries.entries()) {
      if (
        e.record !== expected.entries[i].record ||
        e.amount !== expected.entries[i].amount
      )
        invalid("成长检定的项目或实际提升与记录不一致。");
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
    recordSession(d.growthDraft.campaign);
    const { baseRevision, amounts } = d.growthDraft;
    if (
      baseRevision >= d.revision ||
      last > baseRevision ||
      d.subflow ||
      [...occupied].some((r) => r !== undefined && r > baseRevision) ||
      !m.flows.nodes.some((n) => n.id === d.node && n.type === "end")
    )
      invalid("成长草稿的正式版本或流程位置不正确。");
    quote(
      m,
      items,
      amounts,
      totals,
      nextRound(d),
      d.growthDraft.checks,
      d.growthDraft.declined,
      d.growthDraft.campaign,
    );
  }
}

export function beginGrowth(
  m: Definition,
  head: Draft,
  reserved?: GrowthAttempt[],
  campaign?: CampaignLink,
): Draft {
  rules(m);
  if (
    head.growthDraft ||
    head.subflow ||
    !m.flows.nodes.some((n) => n.id === head.node && n.type === "end")
  )
    return invalid("请先完成角色并结束正在进行的编辑。");
  const copy = structuredClone(head);
  const locked = reserved?.find((row) => row.campaign)?.campaign;
  if (locked) {
    if (campaign && !sameSession(locked, campaign))
      invalid("本轮已投骰，请先完成「" + locked.title + "」的成长。");
    campaign = locked;
  }
  if (campaign && claimed(head, campaign.campaignId, campaign.sessionId))
    invalid("这名角色已使用本场成长机会。");
  copy.growthDraft = {
    baseRevision: head.revision,
    ...(campaign ? { campaign: structuredClone(campaign) } : {}),
    session: "",
    amounts: {},
    ...(reserved?.length ? { checks: structuredClone(reserved) } : {}),
  };
  if (reserved?.length || campaign) growthBill(m, copy);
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
  const item = rules(m).targets.find((t) => t.record === target);
  if (!item) invalid("该数值项不能成长。");
  if (item.check) invalid("该项目须通过成长检定，不能直接分配。");
  if (amount) pending.amounts[target] = amount;
  else delete pending.amounts[target];
  growthBill(m, d);
}
export function stageCheck(
  m: Definition,
  d: Draft,
  action: Extract<GrowthAction, { action: "growth.check" | "growth.decline" }>,
  roller: Roller,
) {
  const pending = d.growthDraft;
  if (!pending) invalid("请先开始成长。");
  if (pending.topUps) invalid("请先撤回本次补分，再调整成长项目。");
  const { target } = action.payload;
  const item = rules(m).targets.find((t) => t.record === target);
  if (!item?.check) invalid("此项目不使用成长检定。");
  const current = pending.checks?.find((c) => c.record === target);
  const prior = growthTotals(d.advances).get(target) ?? 0;
  if (action.action === "growth.decline") {
    if (!current || !yieldOf(item, current, prior))
      invalid("没有可调整的检定提升。");
    const list = new Set(pending.declined);
    if (action.payload.decline) list.add(target);
    else list.delete(target);
    if (list.size) pending.declined = [...list];
    else delete pending.declined;
    return;
  }
  if (current) invalid("本次成长已检定过该项目。");
  if (item.limit !== undefined && prior >= item.limit)
    invalid("本项已达累计成长上限。");
  if (growthBill(m, d).remaining < item.cost)
    invalid("剩余点数不足以进行这次检定。");
  const before = d.snapshot.values[target];
  if (typeof before !== "number") invalid("找不到检定前的数值。");
  const check = runCheck(item, nextRound(d), before, roller);
  if (pending.campaign) check.campaign = structuredClone(pending.campaign);
  (pending.checks ??= []).push(check);
}
export function applyGrowth(m: Definition, d: Draft) {
  const pending = d.growthDraft;
  if (!pending) return invalid("请先开始成长。");
  const { entries } = growthBill(m, d);
  if (!entries.length) invalid("请至少提升一项数值。");
  const session =
    pending.session.trim() ||
    pending.campaign?.title ||
    "第 " + ((d.advances?.length ?? 0) + 1) + " 次成长";
  // Reserve the revision immediately before the first supplemental purchase.
  const revision = pending.topUps
    ? pending.topUps[0].revision - 1
    : d.revision + 1;
  (d.advances ??= []).push({
    session,
    entries,
    revision,
    ...(pending.campaign ? { campaign: pending.campaign } : {}),
  });
  delete d.growthDraft;
}
