import {
  checkReserved,
  supports,
  type Definition,
  type GrowthAttempt,
  type GrowthCheck,
  type GrowthRules,
} from "./contracts";
import { budgetRollTotals, evaluateDice, type Roller } from "./dice";
import type { Draft } from "./engine";
import { sameSession, validDate } from "./campaign";

export type GrowthTarget = GrowthRules["targets"][number];
export class GrowthConflict extends Error {}
export function invalid(message: string): never {
  throw new GrowthConflict(message);
}
export const compareSigns = { gt: ">", gte: "≥", lt: "<", lte: "≤" } as const;
export function checksAllowed(d: Definition) {
  return (
    supports(d.manifest.specVersion, "0.2.27") ||
    !d.rules.growth?.targets.some((t) => t.check)
  );
}
export const rise = (spec: GrowthCheck) =>
  spec.compare === "gt" || spec.compare === "gte";
export function checkThreshold(spec: GrowthCheck, before: number) {
  if (spec.threshold !== undefined) return spec.threshold;
  if (spec.bound === undefined) return before;
  return rise(spec)
    ? Math.min(before, spec.bound)
    : Math.max(before, spec.bound);
}
export function checkPasses(
  compare: GrowthCheck["compare"],
  value: number,
  threshold: number,
) {
  switch (compare) {
    case "gt":
      return value > threshold;
    case "gte":
      return value >= threshold;
    case "lt":
      return value < threshold;
    case "lte":
      return value <= threshold;
  }
}

function validDice(expression: string) {
  if (!expression.trim() || expression.length > 64) return false;
  try {
    return (
      budgetRollTotals(expression).every((v) => v >= 1) &&
      evaluateDice(expression, (n) => n).groups.length > 0
    );
  } catch {
    return false;
  }
}
export function checkProblem(check: GrowthCheck) {
  if (!validDice(check.expression))
    return "检定骰须使用普通骰组、加法或乘法，结果范围为 1 至 10000";
  if (check.threshold !== undefined && check.bound !== undefined)
    return "固定门槛不能再限制动态门槛";
  for (const value of [check.threshold, check.bound])
    if (value !== undefined && !Number.isSafeInteger(value))
      return "门槛须为整数";
  const gain = check.gain;
  if (
    typeof gain === "string"
      ? !validDice(gain)
      : !Number.isInteger(gain) || gain < 1 || gain > 10000
  )
    return "通过后的提升须为 1 至 10000 的整数，或结果在此范围的普通骰组";
  return "";
}

function result(input: string | number, roller: Roller) {
  const faces: number[] = [];
  const total =
    typeof input === "number"
      ? input
      : evaluateDice(input, (sides) => {
          const face = roller(sides);
          faces.push(face);
          return face;
        }).total;
  return { faces, total };
}
export function runCheck(
  item: GrowthTarget,
  round: number,
  before: number,
  roller: Roller,
): GrowthAttempt {
  const rule = item.check;
  if (!rule || !Number.isSafeInteger(before))
    return invalid("成长项目缺少检定规则或有效的检定前数值。");
  const threshold = checkThreshold(rule, before);
  const test = result(rule.expression, roller);
  const success = checkPasses(rule.compare, test.total, threshold);
  return {
    record: item.record,
    rule: structuredClone(rule),
    price: item.cost,
    ...(item.limit !== undefined ? { limit: item.limit } : {}),
    round,
    before,
    threshold,
    test,
    ...(success ? { reward: result(rule.gain, roller) } : {}),
  };
}

export const sameRule = (a: GrowthCheck, b: GrowthCheck) =>
  a.expression === b.expression &&
  a.compare === b.compare &&
  a.gain === b.gain &&
  a.threshold === b.threshold &&
  a.bound === b.bound;
function matches(input: string | number, stored: GrowthAttempt["test"]) {
  let at = 0;
  try {
    const replay = result(input, () => stored.faces[at++]);
    return at === stored.faces.length && replay.total === stored.total;
  } catch {
    return false;
  }
}

export function verifyCheck(
  item: GrowthTarget | undefined,
  attempt: GrowthAttempt,
  round: number,
) {
  const rule = item?.check;
  if (
    !item ||
    !rule ||
    item.record !== attempt.record ||
    item.cost !== attempt.price ||
    !sameRule(rule, attempt.rule)
  )
    invalid("成长检定项目、费用或规则与记录不一致 · " + attempt.record);
  const threshold = checkThreshold(rule, attempt.before);
  const ok = checkPasses(rule.compare, attempt.test.total, threshold);
  if (
    round !== attempt.round ||
    threshold !== attempt.threshold ||
    !matches(rule.expression, attempt.test) ||
    ok !== !!attempt.reward ||
    (attempt.reward && !matches(rule.gain, attempt.reward))
  )
    invalid("成长检定的轮次、门槛、骰面或奖励与记录不一致 · " + item.record);
}

export function yieldOf(
  item: GrowthTarget,
  check: GrowthAttempt,
  earned: number,
) {
  // Raising the cap in a later MOD cannot retroactively increase a roll
  // that was clipped when first made. A lower cap still applies on migration.
  const cap = Math.min(item.limit ?? Infinity, check.limit ?? Infinity);
  const room = Math.max(0, cap - earned);
  return Math.min(room, check.reward?.total ?? 0);
}

// A player may cancel a draft or restore an earlier formal version. In both
// cases the next opportunity is still identified by the character, round
// number and target, never by an editable title or a fresh draft UUID.
export function nextRound(d: Pick<Draft, "advances">) {
  return (d.advances?.length ?? 0) + 1;
}
function idOf(a: GrowthAttempt) {
  return a.round + ":" + a.record;
}
function sameAttempt(a: GrowthAttempt, b: GrowthAttempt) {
  return (
    ((!a.campaign && !b.campaign) ||
      (!!a.campaign && !!b.campaign && sameSession(a.campaign, b.campaign))) &&
    sameRule(a.rule, b.rule) &&
    a.before === b.before &&
    a.price === b.price &&
    a.limit === b.limit &&
    a.threshold === b.threshold &&
    a.test.total === b.test.total &&
    a.test.faces.join() === b.test.faces.join() &&
    a.reward?.total === b.reward?.total &&
    a.reward?.faces.join() === b.reward?.faces.join()
  );
}
function* attempts(draft: Draft) {
  for (const turn of draft.advances ?? [])
    for (const e of turn.entries) if ("check" in e) yield e.check;
  yield* draft.growthDraft?.checks ?? [];
}
function ledger(head: Draft, reserved: GrowthAttempt[] = []) {
  const items = new Map<string, GrowthAttempt>();
  for (const check of [...attempts(head), ...reserved]) {
    if (items.has(idOf(check))) invalid("成长检定重复或轮次已经结束。");
    items.set(idOf(check), check);
  }
  return items;
}
function requireMatch(items: Map<string, GrowthAttempt>, row: GrowthAttempt) {
  const known = items.get(idOf(row));
  if (!known || !sameAttempt(known, row))
    invalid("同一轮次的成长检定与历史版本不一致。");
}
export function verifyCheckHistory(
  current: Draft,
  reserved: GrowthAttempt[] | undefined,
  ancestors: { draft: Draft }[],
) {
  const items = ledger(current, reserved);
  for (const record of ancestors)
    for (const row of attempts(record.draft)) requireMatch(items, row);
}
export function reservedAfterRestore(
  head: Draft,
  restored: Draft,
  reserved?: GrowthAttempt[],
) {
  // Keep inactive branches too. Restoring an old version that skipped a
  // check and later returning to an earlier round must not unlock it.
  const items = ledger(head, reserved);
  for (const row of attempts(restored)) {
    requireMatch(items, row);
    items.delete(idOf(row));
  }
  return items.size ? structuredClone([...items.values()]) : undefined;
}
export function verifyReserved(
  mod: Definition,
  draft: Draft,
  reserved?: GrowthAttempt[],
) {
  if (reserved === undefined) return;
  const plan = mod.rules.growth;
  if (!plan || !checkReserved(reserved))
    invalid("角色的待用成长检定格式错误。");
  const items = new Map(plan.targets.map((t) => [t.record, t]));
  if (draft.growthDraft && reserved.some((a) => a.round === nextRound(draft)))
    invalid("本轮已投检定须随成长草稿一并恢复。");
  const sessions = new Map<string, number>(),
    linked = new Map<number, NonNullable<GrowthAttempt["campaign"]>>();
  const spent = new Map<number, number>();
  for (const attempt of ledger(draft, reserved).values()) {
    const price = (spent.get(attempt.round) ?? 0) + attempt.price;
    if (price > plan.budget) invalid("已投检定的费用超出了本次成长额度。");
    if (attempt.campaign) {
      const link = attempt.campaign;
      const key = link.campaignId + ":" + link.sessionId;
      const prev = sessions.get(key),
        other = linked.get(attempt.round);
      if (
        (prev !== undefined && prev !== attempt.round) ||
        (other && !sameSession(other, link)) ||
        !validDate(link.date) ||
        !link.name.trim() ||
        !link.title.trim() ||
        link.allowance > plan.budget
      )
        invalid("保留的检定与原战役场次或规则不一致。");
      sessions.set(key, attempt.round);
      linked.set(attempt.round, link);
    }
    spent.set(attempt.round, price);
    verifyCheck(items.get(attempt.record), attempt, attempt.round);
  }
  for (const [round, link] of linked)
    if (spent.get(round)! > link.allowance)
      invalid("保留检定的费用超出原场次额度。");
}
export function resumeChecks(head: Draft, held?: GrowthAttempt[]) {
  const round = nextRound(head);
  const checks = held?.filter((a) => a.round === round);
  const later = held?.filter((a) => a.round !== round);
  return {
    checks: checks?.length ? structuredClone(checks) : undefined,
    later: later?.length ? later : undefined,
  };
}
