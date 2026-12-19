import { numericRows, optionsFor, legacyOption } from "./data";
import { supports, type Definition, type Page } from "./contracts";
import {
  firstUnspendable,
  pricingProblem,
  spendable,
  totalCost,
} from "./pricing";
import { budgetRollTotals, evaluateDice, type Roller } from "./dice";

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
// Batch draws follow rule declaration order even when the author reorders
// controls. A reused field consumes only one first roll across all pages.
export function pageRolls(
  d: Definition,
  page: Page | undefined,
  records: RollRecord[],
) {
  const fields = new Set(
    page?.components.flatMap((c) => (c.type === "roll" ? [c.bind] : [])),
  );
  const done = new Set(records.map((r) => r.id));
  const rolls = rollRules(d.rules).filter((r) => fields.has(r.target));
  const pending = rolls.filter((r) => !done.has(r.id));
  const tables = (d.tables.collections ?? []).flatMap((t) => {
    if (t.kind !== "numbers") return [];
    const ids = new Set(t.rows.filter((s) => !s.archived).map((s) => s.id));
    const items = rolls.filter((r) => r.skill && ids.has(r.skill));
    return items.length
      ? [
          {
            id: t.id,
            name: t.name,
            size: items.length,
            pending: items.filter((r) => !done.has(r.id)),
          },
        ]
      : [];
  });
  return { rolls, pending, tables };
}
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
export function budgetsAllowed(d: Definition) {
  return (
    supports(d.manifest.specVersion, "0.2.7") ||
    ![d.rules.pool, ...(d.rules.extraPools ?? [])].some((p) => p.budgetRoll)
  );
}

export function budgetSource(rules: Rules, pool: PoolRule) {
  const target = pool.budgetRoll?.target;
  return target ? rollRules(rules).find((r) => r.target === target) : undefined;
}

// Only a saved roll may fund a pool. Reading a computed record total here
// would allow an allocation or a remaining-balance formula to fund itself.
export function budgetFor(rules: Rules, pool: PoolRule, rolls: RollRecord[]) {
  if (!pool.budgetRoll) return pool.budget;
  const rule = budgetSource(rules, pool);
  const chosen = rule && effectiveRoll(rule, rolls);
  return chosen ? pool.budget + chosen.total * pool.budgetRoll.multiplier : 0;
}

export function budgetRange(rules: Rules, pool: PoolRule) {
  const link = pool.budgetRoll;
  if (!link) return { min: pool.budget, max: pool.budget, error: "" };
  const rule = budgetSource(rules, pool);
  try {
    if (!rule) throw Error("请选择有效的预算骰点来源");
    if (
      !Number.isInteger(link.multiplier) ||
      link.multiplier < 1 ||
      link.multiplier > 10000
    )
      throw Error("预算倍率须为 1 至 10000 的整数");
    const range = diceRange(rule.expression);
    const min = pool.budget + range.min * link.multiplier;
    const max = pool.budget + range.max * link.multiplier;
    if (max > 10000)
      throw Error(
        "预算最高为 " + max + " 点，超过 10000 点。请减少固定点数或倍率",
      );
    return { min, max, error: "" };
  } catch (e) {
    return { min: 0, max: 0, error: (e as Error).message };
  }
}

export function possibleBudgets(rules: Rules, pool: PoolRule) {
  const link = pool.budgetRoll;
  if (!link) return [pool.budget];
  const rule = budgetSource(rules, pool);
  if (!rule || budgetRange(rules, pool).error) return [];
  return budgetRollTotals(rule.expression).map(
    (total) => pool.budget + link.multiplier * total,
  );
}

// Check the worst outcome before drawing. Never discard a paid rank,
// or consume a reroll and then reject it because its result was too low.
export function rerollProblem(rules: Rules, draft: Accounts, rule: RollRule) {
  if (rule.keep === "highest") return "";
  const issues: string[] = [];
  for (const pool of poolRules(rules)) {
    if (pool.budgetRoll?.target !== rule.target) continue;
    const paid = totalCost(pool, account(rules, draft, pool.id));
    const refund = paid - budgetRange(rules, pool).min;
    if (refund > 0)
      issues.push("「" + pool.label + "」至少退回 " + refund + " 点");
  }
  return issues.length
    ? "请先在" + issues.join("、") + "，防止重掷后超支。"
    : "";
}

export function balance(
  rules: Rules,
  draft: Accounts & { rolls?: RollRecord[] },
  pool: PoolRule,
) {
  return (
    budgetFor(rules, pool, draft.rolls ?? []) -
    totalCost(pool, account(rules, draft, pool.id))
  );
}
// An omitted list includes all future allocatable records in the chosen table.
export function limitFor(pool: PoolRule, skill: string, budget = pool.budget) {
  if (!pool.targets) return budget;
  const item = pool.targets.find((t) => t.skill === skill);
  return item ? Math.min(budget, item.max ?? budget) : 0;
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
  const range = budgetRange(def.rules, pool);
  if (range.error) return caption + range.error;
  const placed = def.pages.some((p) =>
    p.components.some((c) => c.type === "pool" && c.bind === pool.id),
  );
  if (!placed && (pool.budgetRoll || (pool.spendAll && pool.budget > 0)))
    return "请放置点数分配组件" + caption;
  if (!placed && pool.id !== def.rules.pool.id)
    return "请在页面布局中放置或删除点数池" + caption;
  if (!placed && !pool.budget) return "";
  if (pool.budgetRoll) {
    const source = def.model.fields.find(
      (f) => f.id === pool.budgetRoll!.target,
    );
    if (source?.type !== "roll" || !source.required)
      return caption + "请将预算来源设为必填掷骰字段";
    let id = def.flows.start;
    const seen = new Set<string>();
    while (!seen.has(id)) {
      seen.add(id);
      const node = def.flows.nodes.find((n) => n.id === id);
      if (node?.type === "page") {
        const items =
          def.pages.find((p) => p.id === node.page)?.components ?? [];
        if (items.some((c) => c.type === "roll" && c.bind === source.id)) break;
        if (items.some((c) => c.type === "pool" && c.bind === pool.id))
          return (
            caption + "请将「" + source.label + "」放在点数池同页或之前的页面"
          );
      }
      if (node?.type === "page" || node?.type === "notice")
        id = node.out.confirm;
      else if (node?.type === "validate") id = node.out.pass;
      else break;
    }
  }
  const skills = numericRows(def).filter((s) => eligible(def, pool, s.id));
  if (!skills.length) return "请为" + caption + "添加或勾选可分配的数值项";
  if (!pool.spendAll) return "";
  if (pool.budgetRoll) {
    const gap = firstUnspendable(
      pool,
      skills.map((s) => limitFor(pool, s.id, range.max)),
      possibleBudgets(def.rules, pool),
    );
    return gap === undefined
      ? ""
      : caption +
          "预算为 " +
          gap +
          " 点时无法用完。请调整倍率、价格、上限或取消必须用完";
  }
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
