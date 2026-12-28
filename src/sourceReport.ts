import type { Definition } from "./contracts";
import type { Draft } from "./engine";
import { numericLabel, type Picks } from "./data";
import { poolBounds, rankIssue, rankUnit } from "./limits";
import {
  budgetInputs,
  effectiveRoll,
  fundedBudget,
  fundingRolls,
  eligible,
  poolRules,
  rollRules,
  type Pool,
  type PoolRule,
} from "./mechanics";
import { paidFrom, hasLimits, account, shareFor } from "./settlement";
import { poolEnabled } from "./poolActivation";
import { totalCost } from "./pricing";
import { filterInputs } from "./routes";

// Read the accepted projection. An inactive branch can still have purchases
// and recorded rolls for a later return, but they do not fund this route.
export function visibleDraft(def: Definition, draft: Draft) {
  const route = draft.snapshot.route;
  if (!route) return draft;
  return {
    ...draft,
    ...filterInputs(def, draft, route),
    ...(draft.purchases
      ? {
          purchases: draft.purchases.filter((p) =>
            route.pools.includes(p.pool),
          ),
        }
      : {}),
  };
}
export function activePools(def: Definition, draft: Draft) {
  return poolRules(def.rules).filter((p) => poolEnabled(draft.snapshot, p.id));
}

export function inspectBudget(def: Definition, d: Draft, pool: PoolRule) {
  const inputs = budgetInputs(def.rules, pool).map(
    ({ rule, target, multiplier }) => {
      const total = rule && effectiveRoll(rule, d.rolls)?.total;
      // A tagged die can also feed individual faces into separate records.
      // Only the destination of the whole sum can be compared with this input.
      const record = rule?.skill;
      const value = record && d.snapshot.values[record];
      return {
        label: def.model.fields.find((f) => f.id === target)?.label ?? target,
        target,
        multiplier,
        total,
        comparison:
          record && typeof value === "number" && total !== undefined
            ? { record, label: numericLabel(def, record), value }
            : undefined,
      };
    },
  );
  const records = (pool.budgetRecords ?? []).map(({ record, multiplier }) => {
    const value = d.snapshot.values[record];
    return {
      record,
      multiplier,
      label: numericLabel(def, record),
      total: typeof value === "number" ? value : undefined,
    };
  });
  const missing = fundingRolls(def.rules, pool)
    .filter((r) => !effectiveRoll(r, d.rolls))
    .map(
      (r) => def.model.fields.find((f) => f.id === r.target)?.label ?? r.target,
    );
  const enabled = poolEnabled(d.snapshot, pool.id);
  const budget = enabled
    ? fundedBudget(def.rules, pool, d.rolls, d.snapshot.values)
    : undefined;
  const issue = !enabled
    ? "点数池已暂停"
    : budget !== undefined
      ? ""
      : missing.length
        ? "请先投掷「" + missing.join("」「") + "」"
        : "预算超出 0 至 10000 点，请调整来源数值或倍率";
  const paid = paidFrom(def.rules, d, pool);
  const held = d.snapshot.suspended
    ? paid -
      paidFrom(def.rules, d, pool, undefined, new Set(d.snapshot.suspended))
    : 0;
  return {
    inputs,
    records,
    missing,
    issue,
    budget,
    paid: paid - held,
    held,
    remaining: budget === undefined ? undefined : budget - paid,
  };
}

export function pausedSpending(def: Definition, d: Draft, pool: Pool) {
  const ledger = account(def.rules, d, pool.id);
  const items = d.snapshot.skills.filter((row) => ledger[row.id] > 0);
  const pools = poolRules(def.rules);
  const charges = (pool.jointCosts ?? []).flatMap((link) => {
    const amount = shareFor(ledger, pool, link);
    const label = pools.find((p) => p.id === link.pool)?.label;
    return amount ? ["「" + label + "」" + amount + " 点"] : [];
  });
  return { ledger, items, total: totalCost(pool, ledger), charges };
}

// The same explanations are shown on the source page, at allocation and
// during final review. A pending minimum never creates a purchase by itself.
export function poolIssues(
  def: Definition,
  d: Draft,
  pool: Pool,
  active: Picks,
  changedOnly = false,
) {
  const errors: string[] = [];
  if (d.snapshot.suspended?.includes(pool.id)) {
    const { ledger, items, total, charges } = pausedSpending(def, d, pool);
    if (!items.length) return [];
    const impact = changedOnly
      ? items
          .slice(0, 3)
          .map(
            (row) =>
              numericLabel(def, row.id) + " " + ledger[row.id] + rankUnit(pool),
          )
          .join("、") +
        (items.length > 3 ? "等" : "") +
        "。"
      : "";
    return [
      "「" +
        pool.label +
        "」已暂停，" +
        items.length +
        " 项投入共 " +
        total +
        " 点待处理。" +
        impact +
        (charges.length ? "联合扣费暂留" + charges.join("、") + "。" : "") +
        "请恢复前置选择或退回本池投入。",
    ];
  }
  const { budget, paid: spent, held, issue } = inspectBudget(def, d, pool);
  const paid = spent + held;
  const caption = "「" + pool.label + "」";
  if (issue) {
    if (!changedOnly || paid) errors.push(caption + issue);
  } else if (budget !== undefined && paid > budget)
    errors.push(
      caption +
        "预算 " +
        budget +
        " 点，已花 " +
        spent +
        (held ? " 点，暂留 " + held : "") +
        " 点，还需退回 " +
        (paid - budget) +
        " 点",
    );
  if (!hasLimits(pool)) return errors;
  const resolve = poolBounds(def, pool, active);
  const ledger =
    pool.id === def.rules.pool.id ? d.ledger : (d.allocations?.[pool.id] ?? {});
  for (const row of d.snapshot.skills) {
    if (!eligible(def, pool, row.id)) continue;
    const n = ledger[row.id] ?? 0;
    const range = resolve(row.id);
    if (changedOnly && !paid && !n && range.min <= (range.max ?? 10000))
      continue;
    const issue = rankIssue(pool, n, range);
    if (issue)
      errors.push(caption + " · " + numericLabel(def, row.id) + " · " + issue);
  }
  return errors;
}
export function formulaRoll(def: Definition, draft: Draft, id: string) {
  const rule = def.rules.modifiers?.find((v) => v.id === id);
  if (!rule || !/\broll\b/.test(rule.when + " " + rule.amount)) return;
  const target = rule.rollTarget ?? def.rules.roll.target;
  const roll = rollRules(def.rules).find((v) => v.target === target);
  if (!roll) return;
  const label = def.model.fields.find((f) => f.id === target)?.label ?? target;
  return { label, total: effectiveRoll(roll, draft.rolls)?.total };
}

// A cap is the author's absolute rank limit. Capacity can be lower when
// money is tight or other pools co-pay. A configured zero is significant.
export function limitText(
  pool: Pool,
  id: string,
  rank: number,
  available?: number,
) {
  const cap = pool.targets?.find((v) => v.skill === id)?.max;
  const unit = pool.pricing ? " 级" : " 点";
  const limit = cap === undefined ? "" : "本池上限 " + cap + unit;
  const room =
    available === undefined
      ? ""
      : "还可" +
        (pool.pricing ? "买 " : "投 ") +
        Math.max(0, available - rank) +
        unit;
  return [limit, room].filter(Boolean).join(" · ");
}
