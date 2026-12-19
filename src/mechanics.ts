import { numericRows, optionsFor, legacyOption } from "./data";
import type { Definition } from "./contracts";
import { pricingProblem, spendable, totalCost } from "./pricing";
import { evaluateDice, type Roller } from "./dice";

export type Rules = Definition["rules"];
export type RollRule = Rules["roll"];
export type PoolRule = Rules["pool"];
export type Pool = PoolRule & { spendAll: boolean };
export type RollRecord = { id: string; faces: number[]; total: number };
export type Accounts = {
  ledger: Record<string, number>;
  allocations?: Record<string, Record<string, number>>;
};

export const originalDice = /^[1-9]\d?d([2-9]|[1-9]\d{1,2})$/;
export const rollRules = (rules: Rules) =>
  rules.inactiveRoll ? [] : [rules.roll, ...(rules.extraRolls ?? [])];
export const poolRules = (rules: Rules): Pool[] =>
  rules.inactivePool
    ? []
    : [
        { ...rules.pool, spendAll: rules.validation.spendAll },
        ...(rules.extraPools ?? []),
      ];

// Creation rolls must always give a nonnegative integer within the bounds of
// formula.ts. On sums/products of nonnegative terms the all-max roll is a bound.
// Do not consume entropy while checking a MOD or showing the range in Studio.
export function diceRange(expression: string) {
  if (expression.length > 64 || !/^[\d\sdhkl+*()]+$/i.test(expression))
    throw Error("使用骰组、取高或取低、加法、乘法和括号");
  const max = evaluateDice(expression, (sides) => sides).total;
  if (max > 99 * 999) throw Error("骰点结果不能超过 98901");
  const min = evaluateDice(expression, () => 1).total;
  return { min, max };
}

export function drawRoll(rule: RollRule, random: Roller): RollRecord {
  const result = evaluateDice(rule.expression, random);
  return {
    id: rule.id,
    faces: result.groups.flatMap((g) => g.dice.map((d) => d.face)),
    total: result.total,
  };
}
export function replayRoll(rule: RollRule, record: RollRecord) {
  let i = 0;
  const result = evaluateDice(rule.expression, () => record.faces[i++]);
  if (i !== record.faces.length || result.total !== record.total)
    throw Error("SAVE_ROLL_INVALID");
  return result;
}

export function effectiveRoll(rule: RollRule, records: RollRecord[]) {
  let chosen: RollRecord | undefined;
  for (const item of records)
    if (
      item.id === rule.id &&
      (!chosen || rule.keep !== "highest" || item.total > chosen.total)
    )
      chosen = item;
  return chosen;
}

export function account(
  rules: Rules,
  draft: Accounts,
  id: string,
): Record<string, number> {
  if (id === rules.pool.id) return draft.ledger;
  return draft.allocations?.[id] ?? {};
}
export function balance(rules: Rules, draft: Accounts, pool: PoolRule) {
  return pool.budget - totalCost(pool, account(rules, draft, pool.id));
}
// An omitted list includes all future allocatable records in the chosen table.
export function limitFor(pool: PoolRule, skill: string) {
  if (!pool.targets) return pool.budget;
  const item = pool.targets.find((t) => t.skill === skill);
  return item ? Math.min(pool.budget, item.max ?? pool.budget) : 0;
}
export function eligible(def: Definition, pool: PoolRule, record: string) {
  if (
    pool.table
      ? !def.tables.collections
          ?.find(
            (t) =>
              t.id === pool.table && t.kind === "numbers" && !t.noAllocation,
          )
          ?.rows.some((r) => !r.archived && r.id === record)
      : def.tables.collections?.some(
          (t) => t.noAllocation && t.rows.some((r) => r.id === record),
        )
  )
    return false;
  return !pool.targets || pool.targets.some((t) => t.skill === record);
}
export function poolProblem(def: Definition, pool: Pool) {
  if (!pool.label.trim()) return "请填写点数池名称";
  const caption = "「" + pool.label + "」";
  const issue = pricingProblem(pool);
  if (issue) return caption + issue;
  const placed = def.pages.some((p) =>
    p.components.some((c) => c.type === "pool" && c.bind === pool.id),
  );
  if (!placed && pool.spendAll && pool.budget > 0)
    return "请放置点数分配组件" + caption;
  if (!placed && pool.id !== def.rules.pool.id)
    return "请在页面布局中放置或删除点数池" + caption;
  if (!placed && !pool.budget) return "";
  const skills = numericRows(def).filter((s) => eligible(def, pool, s.id));
  if (!skills.length) return "请为" + caption + "添加或勾选可分配的数值项";
  if (!pool.spendAll) return "";
  const capacity = spendable(
    pool,
    skills.map((s) => limitFor(pool, s.id)),
    pool.budget,
  );
  if (capacity < pool.budget)
    return (
      caption +
      "必须用完 " +
      pool.budget +
      " 点，当前数值项最多能分配 " +
      capacity +
      " 点"
    );
  return "";
}

export function sourceName(def: Definition, id: string, field?: string) {
  if (field) {
    const label = def.model.fields.find((f) => f.id === field)?.label ?? field;
    return (
      label +
      " · " +
      (optionsFor(def, field).find((r) => r.id === id)?.name ?? id)
    );
  }
  const name =
    legacyOption(def, id)?.name ??
    def.rules.modifiers?.find((r) => r.id === id)?.label;
  if (name) return name;
  const roll = rollRules(def.rules).find((r) => r.skill && r.id === id);
  return def.model.fields.find((f) => f.id === roll?.target)?.label ?? id;
}
