import { numericRows, optionsFor, legacyOption } from "./data";
import { faceFor, pairSides, rollTargets } from "./dicePair";
import { supports, type Definition, type Page } from "./contracts";
import {
  firstUnspendable,
  costTo,
  affordable,
  pricingProblem,
  reachable,
  spendable,
} from "./pricing";
import {
  budgetLinks,
  hasLiveRules,
  hasLimits,
  minimumBudgetSpec,
  incoming,
  jointProblem,
  paidFrom,
  type PaymentSource,
} from "./settlement";
import { budgetRollTotals, evaluateDice, type Roller } from "./dice";
import { unitTotals } from "./unitTotals";
import { usesSource } from "./formula";
import { fundingProblem } from "./numberInputs";
import { limitProblem, poolBounds } from "./limits";

export type Rules = Definition["rules"];
export type RollRule = Rules["roll"];
export type PoolRule = Rules["pool"];
export type Pool = PoolRule & { spendAll: boolean };
export type RollRecord = {
  id: string;
  faces: number[];
  total: number;
  revision?: number;
};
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
    const items = rolls.filter((r) => rollTargets(r).some((id) => ids.has(id)));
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

export function contributionRange(rule: RollRule, target: string) {
  if (rule.skill === target) return diceRange(rule.expression);
  if (!faceFor(rule, target)) return;
  const max = pairSides(rule.expression);
  if (!max) throw Error("标签双骰公式无效");
  return { min: 1, max };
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

export { account } from "./settlement";

export function budgetsAllowed(d: Definition) {
  if (
    d.pdf.bindings.some((b) => b.type !== "checkbox" && b.poolValue) &&
    !supports(d.manifest.specVersion, "0.2.21")
  )
    return false;
  return (
    supports(d.manifest.specVersion, minimumBudgetSpec(d.rules)) ||
    ![d.rules.pool, ...(d.rules.extraPools ?? [])].some(
      (p) =>
        p.budgetRoll || p.extraBudgetRolls || p.jointCosts || hasLiveRules(p),
    )
  );
}

export function budgetSource(rules: Rules, pool: PoolRule) {
  const target = pool.budgetRoll?.target;
  return target ? rollRules(rules).find((r) => r.target === target) : undefined;
}
export function budgetInputs(rules: Rules, pool: PoolRule) {
  const dice = rollRules(rules);
  return budgetLinks(pool).map((link) => ({
    ...link,
    rule: dice.find((r) => r.target === link.target),
  }));
}

export type Scores = Record<string, string | number>;
export type FundState = Accounts & {
  rolls?: RollRecord[];
  snapshot?: { values: Scores };
};

// A die applied to a referenced row is not interchangeable with the row's
// final score. Trace through conversion formulas but count a given die once.
export function fundingRolls(rules: Rules, pool: PoolRule) {
  const targets = new Set<string>(),
    records = new Set<string>(),
    seen = new Set<string>();
  function collect(p: PoolRule) {
    if (seen.has(p.id)) return;
    seen.add(p.id);
    for (const l of budgetLinks(p)) targets.add(l.target);
    for (const l of p.budgetRecords ?? []) records.add(l.record);
  }
  collect(pool);
  for (const record of records)
    for (const r of rules.modifiers ?? []) {
      if (r.target !== record) continue;
      if (r.sourceRecord && usesSource(r)) records.add(r.sourceRecord);
      const formula = r.when + " " + r.amount;
      if (/\broll\b/.test(formula))
        targets.add(r.rollTarget ?? rules.roll.target);
      if (/\bremaining\b/.test(formula)) {
        const payer = poolRules(rules).find(
          (p) => p.id === (r.pool ?? rules.pool.id),
        );
        if (payer) collect(payer);
      }
    }
  return rollRules(rules).filter(
    (r) => targets.has(r.target) || rollTargets(r).some((k) => records.has(k)),
  );
}

export function unavailableBudget(
  rules: Rules,
  pool: PoolRule,
  rolls: RollRecord[],
) {
  return fundingRolls(rules, pool).some((r) => !effectiveRoll(r, rolls))
    ? "待掷骰"
    : "预算异常";
}

// The fixed part also waits for every die. An adopted zero is a valid result.
export function fundedBudget(
  rules: Rules,
  pool: PoolRule,
  rolls: RollRecord[],
  values?: Scores,
  replacement?: { target: string; total: number },
) {
  if (
    pool.budgetRecords &&
    fundingRolls(rules, pool).some((r) => !effectiveRoll(r, rolls))
  )
    return;
  return budgetFromValues(rules, pool, rolls, values, replacement);
}

// Studio may supply explicit hypothetical final values without rolling
// their sources. Live quotes must go through fundedBudget above.
export function budgetFromValues(
  rules: Rules,
  pool: PoolRule,
  rolls: RollRecord[],
  values?: Scores,
  replacement?: { target: string; total: number },
) {
  let sum = pool.budget;
  for (const { target, rule, multiplier } of budgetInputs(rules, pool)) {
    if (!rule) return;
    const total =
      target === replacement?.target
        ? replacement.total
        : effectiveRoll(rule, rolls)?.total;
    if (total === undefined) return;
    sum += total * multiplier;
  }
  if (pool.budgetRecords) {
    if (!values) return;
    for (const { record, multiplier } of pool.budgetRecords) {
      const value = values[record];
      if (typeof value !== "number" || !Number.isSafeInteger(value)) return;
      sum += value * multiplier;
      if (!Number.isSafeInteger(sum)) return;
    }
    if (sum < 0 || sum > 10000) return;
  }
  return sum;
}
export function budgetFor(
  rules: Rules,
  pool: PoolRule,
  rolls: RollRecord[],
  values?: Scores,
) {
  return fundedBudget(rules, pool, rolls, values) ?? 0;
}
export function budgetRange(rules: Rules, pool: PoolRule) {
  let min = pool.budget,
    max = pool.budget;
  const seen = new Set<string>();
  try {
    if (pool.extraBudgetRolls && !pool.budgetRoll)
      throw Error("请先选择第一个预算骰点来源");
    for (const { rule, target, multiplier } of budgetInputs(rules, pool)) {
      if (!rule) throw Error("请选择有效的预算骰点来源");
      if (seen.has(target))
        throw Error("同一骰点只能添加一次，请用倍率调整点数");
      seen.add(target);
      if (!Number.isInteger(multiplier) || multiplier < 1 || multiplier > 10000)
        throw Error("预算倍率须为 1 至 10000 的整数");
      const range = diceRange(rule.expression);
      min += range.min * multiplier;
      max += range.max * multiplier;
    }
    if (max > 10000)
      throw Error(
        "预算最高为 " + max + " 点，超过 10000 点。请减少固定点数或倍率",
      );
    // Final values depend on prior inputs, allocations and formulas. The
    // contract bounds the resulting budget, not each die in isolation.
    if (pool.budgetRecords) return { min: 0, max: 10000, error: "" };
    return { min, max, error: "" };
  } catch (e) {
    return { min: 0, max: 0, error: (e as Error).message };
  }
}

export function possibleBudgets(rules: Rules, pool: PoolRule) {
  if (pool.budgetRecords || budgetRange(rules, pool).error) return [];
  if (!pool.budgetRoll) return [pool.budget];
  // Bit n means a budget of n can occur. Convolve independent sources without
  // enumerating face combinations, keeping gaps (e.g. 2*d6 + 4*d6) intact.
  let mask = 1n << BigInt(pool.budget);
  for (const { rule, multiplier } of budgetInputs(rules, pool)) {
    let next = 0n;
    for (const value of budgetRollTotals(rule!.expression))
      next |= mask << BigInt(value * multiplier);
    mask = next;
  }
  const bits = mask.toString(2),
    values: number[] = [];
  for (let i = 0; i < bits.length; i++)
    if (bits[bits.length - 1 - i] === "1") values.push(i);
  return values;
}

// Replace only the die being rerolled by its minimum. Other sources retain
// their adopted totals and all direct and joint payments must remain covered.
export function rerollProblem(
  rules: Rules,
  draft: Accounts & { rolls?: RollRecord[] },
  rule: RollRule,
) {
  if (rule.keep === "highest") return "";
  const issues: string[] = [];
  for (const pool of poolRules(rules)) {
    if (
      pool.budgetRecords ||
      !budgetLinks(pool).some((link) => link.target === rule.target)
    )
      continue;
    const paid = paidFrom(rules, draft, pool);
    if (!paid) continue;
    const safe = fundedBudget(rules, pool, draft.rolls ?? [], undefined, {
      target: rule.target,
      total: diceRange(rule.expression).min,
    });
    const refund = paid - (safe ?? 0);
    if (refund > 0)
      issues.push("「" + pool.label + "」至少退回 " + refund + " 点");
  }
  return issues.length
    ? "请先在" + issues.join("、") + "，防止重掷后超支。"
    : "";
}

export function balance(rules: Rules, draft: FundState, pool: PoolRule) {
  return (
    budgetFor(rules, pool, draft.rolls ?? [], draft.snapshot?.values) -
    paidFrom(rules, draft, pool)
  );
}

export function paymentSources(
  rules: Rules,
  draft: FundState & { rolls: RollRecord[] },
  pool: PoolRule,
): PaymentSource[] {
  if (!pool.jointCosts) return [];
  const pools = poolRules(rules);
  return pool.jointCosts.map((link) => {
    const payer = pools.find((p) => p.id === link.pool);
    const budget =
      payer && fundedBudget(rules, payer, draft.rolls, draft.snapshot?.values);
    return {
      ...link,
      label: payer?.label ?? "失效点数池",
      remaining:
        payer && budget !== undefined
          ? budget - paidFrom(rules, draft, payer)
          : 0,
      ready: budget !== undefined,
      ...(payer?.budgetRecords && budget === undefined
        ? { unavailable: unavailableBudget(rules, payer, draft.rolls) }
        : {}),
    };
  });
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
// Bound simple final sources when the proof does not require guessing the
// outcome of arbitrary formulas. Over-approximate possible option effects
// and other pools; only reject when the whole interval is impossible.
function knownFunding(def: Definition, pool: PoolRule) {
  const { rules } = def;
  if (!pool.budgetRecords) return budgetRange(rules, pool);
  const raw = budgetRange(rules, { ...pool, budgetRecords: undefined });
  if (raw.error) return raw;
  const unknown = { min: 0, max: 10000, error: "" };
  const rows = new Map(numericRows(def).map((r) => [r.id, r]));
  const rolls = rollRules(rules),
    pools = poolRules(rules);
  let { min, max } = raw;
  for (const { record, multiplier } of pool.budgetRecords) {
    const row = rows.get(record);
    if (!row || rules.modifiers?.some((r) => r.target === record))
      return unknown;
    let low = row.base,
      high = row.base;
    for (const r of rolls) {
      let range;
      try {
        range = contributionRange(r, record);
      } catch {
        return unknown;
      }
      if (range) {
        low += range.min;
        high += range.max;
      }
    }
    for (const e of rules.effects) {
      if (e.target === record) {
        low += Math.min(0, e.add);
        high += Math.max(0, e.add);
      }
    }
    for (const p of pools)
      if (eligible(def, p, record)) {
        const bound = budgetRange(rules, p);
        if (bound.error || pricingProblem(p)) return unknown;
        high += affordable(
          p,
          bound.max,
          p.limits?.some((l) => l.when)
            ? bound.max
            : limitFor(p, record, bound.max),
        );
      }
    min += low * multiplier;
    max += high * multiplier;
  }
  if (max < 0 || min > 10000)
    return {
      min,
      max,
      error: "按当前数值和倍率，最终值预算始终超出 0 至 10000 点，请调整来源",
    };
  return { min: Math.max(0, min), max: Math.min(10000, max), error: "" };
}

export function poolProblem(def: Definition, pool: Pool) {
  if (!pool.label.trim()) return "请填写点数池名称";
  const caption = "「" + pool.label + "」";
  const issue =
    pricingProblem(pool) ||
    jointProblem(def.rules, pool) ||
    fundingProblem(def, pool);
  if (issue) return caption + issue;
  const range = knownFunding(def, pool);
  if (range.error) return caption + range.error;
  const placed = def.pages.some((p) =>
    p.components.some((c) => c.type === "pool" && c.bind === pool.id),
  );
  if (
    !placed &&
    (hasLiveRules(pool) ||
      pool.budgetRoll ||
      pool.jointCosts ||
      incoming(def.rules, pool.id).length ||
      (pool.spendAll && pool.budget > 0))
  )
    return "请放置点数分配组件" + caption;
  if (!placed && pool.id !== def.rules.pool.id)
    return "请在页面布局中放置或删除点数池" + caption;
  if (!placed && !pool.budget) return "";
  for (const link of budgetLinks(pool)) {
    const source = def.model.fields.find((f) => f.id === link.target);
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
  const buyers = incoming(def.rules, pool.id);
  if (!skills.length && !buyers.length)
    return "请为" + caption + "添加或勾选可分配的数值项";
  if (hasLimits(pool)) {
    const message = limitProblem(def, pool, skills, range.max);
    if (message) return caption + message;
  }
  // Do not invent a fixed budget or combine mutually exclusive conditions
  // for the old static solver. Real budgets and limits are checked at play.
  if (pool.limits?.some((l) => l.when)) return "";
  if (pool.budgetRecords) {
    if (pool.spendAll && !buyers.length) {
      const bounds = poolBounds(def, pool, { inputs: {} });
      const caps = skills.map((s) => bounds(s.id).max ?? range.max);
      const ranks = skills.map((s) => bounds(s.id).min);
      const mandatory = ranks.reduce((sum, n) => sum + costTo(pool, n), 0);
      const capacity =
        mandatory + spendable(pool, caps, range.max - mandatory, ranks);
      if (capacity < range.min)
        return (
          caption +
          "预算至少 " +
          range.min +
          " 点，当前范围最多能分配 " +
          capacity +
          " 点，请调整上限或价格"
        );
    }
    return "";
  }
  if (hasLimits(pool) && pool.budgetRoll) {
    const minimum = limitProblem(def, pool, skills, range.min);
    if (minimum) return caption + "按最低骰点，" + minimum;
  }
  if (buyers.length)
    return buyers.some(({ buyer }) => hasLiveRules(buyer)) || hasLimits(pool)
      ? ""
      : sharedPoolProblem(def, pool);
  if (!pool.spendAll) return "";
  if (hasLimits(pool)) {
    const limits = poolBounds(def, pool, { inputs: {} });
    const ranks = skills.map((s) => limits(s.id).min),
      caps = skills.map((s) => limits(s.id).max ?? range.max);
    const minimum = ranks.reduce((n, r) => n + costTo(pool, r), 0);
    const totals = possibleBudgets(def.rules, pool);
    const mask = reachable(
      pool,
      caps,
      Math.max(0, range.max - minimum),
      0n,
      ranks,
    );
    const gap = totals.find(
      (n) => n < minimum || !(mask & (1n << BigInt(n - minimum))),
    );
    return gap === undefined
      ? ""
      : caption + "预算为 " + gap + " 点时无法同时满足投入范围并用完点数";
  }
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

// Pick an actual shared roll vector, using each die only once. Maximizing a
// linear bound gives a witness of a deficit, never a synthetic combination
// of one pool's maximum with the same die's minimum in another pool.
function extremeBudgets(
  rules: Rules,
  terms: { pool: PoolRule; factor: number }[],
) {
  const weights = new Map<string, number>();
  for (const { pool, factor } of terms)
    for (const { multiplier, target } of budgetLinks(pool))
      weights.set(target, (weights.get(target) ?? 0) + multiplier * factor);
  const values = new Map<string, number>();
  for (const { target, expression } of rollRules(rules)) {
    const weight = weights.get(target);
    if (weight === undefined) continue;
    const { min, max } = diceRange(expression);
    values.set(target, weight > 0 ? max : min);
  }
  return (p: PoolRule) =>
    budgetLinks(p).reduce(
      (n, v) => n + values.get(v.target)! * v.multiplier,
      p.budget,
    );
}

function maxUnit(pool: PoolRule) {
  return Math.max(1, ...(pool.pricing ?? []).map((t) => t.cost));
}
// For non-decreasing price tiers, concentrating all purchases on one
// item maximizes spend for a given number of ranks. Otherwise the
// highest single-unit price gives a safe lower bound.
function requiredRanks(buyer: PoolRule, amount: number) {
  if (!amount) return 0;
  if (buyer.pricing?.some((t, i, list) => i > 0 && list[i - 1].cost > t.cost))
    return Math.ceil(amount / maxUnit(buyer));
  return affordable(buyer, amount - 1, amount) + 1;
}

function sharedPoolProblem(def: Definition, pool: Pool) {
  const rules = def.rules,
    buyers = incoming(rules, pool.id);
  if (
    buyers.some(
      ({ buyer, link }) =>
        budgetRange(rules, buyer).error ||
        pricingProblem(buyer) ||
        link.cost < 1 ||
        (link.unit && jointProblem(rules, buyer)),
    )
  )
    return "";
  const all = poolRules(rules);
  const available = numericRows(def);
  const caps = (p: PoolRule, budget: number) =>
    available
      .filter((s) => eligible(def, p, s.id))
      .map((s) => limitFor(p, s.id, budget));
  const demand = buyers.filter(
    ({ buyer }) =>
      all.find((p) => p.id === buyer.id)?.spendAll &&
      !incoming(rules, buyer.id).length,
  );
  if (demand.length) {
    const budget = extremeBudgets(rules, [
      { pool, factor: -1 },
      ...demand.map(({ buyer, link }) => ({
        pool: buyer,
        factor:
          link.cost /
          (link.unit?.size ?? 1) /
          (link.basis === "rank" ? maxUnit(buyer) : 1),
      })),
    ]);
    const needed = demand.reduce((n, { buyer, link }) => {
      const amount = budget(buyer);
      const units =
        link.basis === "rank" ? requiredRanks(buyer, amount) : amount;
      const groups = link.unit
        ? unitTotals(buyer, link, caps(buyer, amount), amount, units).min
        : units;
      return n + link.cost * groups;
    }, 0);
    if (needed > budget(pool))
      return (
        "联合扣费时「" +
        pool.label +
        "」只有 " +
        budget(pool) +
        " 点，必须用完的点数池至少需要 " +
        needed +
        " 点。请调高预算、降低单价或取消必须用完"
      );
  }
  if (!pool.spendAll) return "";
  const max = budgetRange(rules, pool).max;
  // Include both ordinary allocations and charges. Each source may spend up
  // to its maximum. Final balances are always checked for the actual rolls.
  let mask = reachable(pool, caps(pool, max), max, 0n);
  const limit = (1n << BigInt(max + 1)) - 1n;
  for (const { buyer, link } of buyers) {
    const forced =
      !buyer.budgetRoll && demand.some((v) => v.buyer.id === buyer.id);
    if (mask === limit && !(link.unit && forced)) continue;
    const funds = budgetRange(rules, buyer).max;
    const grouped = link.unit
      ? unitTotals(
          buyer,
          link,
          caps(buyer, funds),
          funds,
          forced
            ? link.basis === "rank"
              ? requiredRanks(buyer, funds)
              : funds
            : undefined,
        )
      : undefined;
    const amount = Math.min(grouped?.max ?? funds, Math.floor(max / link.cost));
    const amounts = grouped
      ? grouped.mask
      : reachable(
          link.basis === "paid" ? buyer : {},
          caps(buyer, amount),
          amount,
          0n,
        );
    const before = mask;
    // A fixed, mandatory buyer may have no zero-cost route.
    if (grouped?.min) mask = 0n;
    for (let i = Math.max(1, grouped?.min ?? 0); i <= amount; i++) {
      if (amounts === undefined || amounts & (1n << BigInt(i)))
        mask |= (before << BigInt(i * link.cost)) & limit;
      if (mask === limit) break;
    }
  }
  const gap = possibleBudgets(rules, pool).find(
    (v) => !(mask & (1n << BigInt(v))),
  );
  if (gap !== undefined)
    return (
      "「" +
      pool.label +
      "」预算为 " +
      gap +
      " 点时，直接分配与联合扣费合计仍无法用完"
    );
  // A fee-only account may require more than the buyers can ever contribute
  // on a low roll, even when its total is reachable on another roll.
  if (pool.targets?.length === 0) {
    const rates = buyers.map(({ buyer, link }) => {
      const unit =
        link.basis === "rank" && buyer.pricing?.length
          ? Math.min(...buyer.pricing.map((v) => v.cost))
          : 1;
      return { buyer, link, unit };
    });
    const budget = extremeBudgets(rules, [
      { pool, factor: 1 },
      ...rates.map(({ buyer, link, unit }) => ({
        pool: buyer,
        factor: -link.cost / unit / (link.unit?.size ?? 1),
      })),
    ]);
    const capacity = rates.reduce((n, { buyer, link, unit }) => {
      const funds = budget(buyer);
      const groups = link.unit
        ? unitTotals(buyer, link, caps(buyer, funds), funds).max
        : Math.floor(funds / unit);
      return n + groups * link.cost;
    }, 0);
    if (capacity < budget(pool))
      return (
        "「" +
        pool.label +
        "」预算为 " +
        budget(pool) +
        " 点时，联合扣费可能最多只有 " +
        capacity +
        " 点，无法用完。请增加可直接分配的项目或取消必须用完"
      );
  }
  return "";
}

export function sourceName(
  def: Definition,
  id: string,
  field?: string,
  target?: string,
) {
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
  const roll = rollRules(def.rules).find(
    (r) => r.id === id && rollTargets(r).length,
  );
  const base = def.model.fields.find((f) => f.id === roll?.target)?.label ?? id;
  if (!roll?.pair || !target) return base;
  const side = faceFor(roll, target);
  return base + " · " + (side ? roll.pair[side].label : "双骰总和");
}
