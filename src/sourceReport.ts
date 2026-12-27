import type { Definition } from "./contracts";
import type { Draft } from "./engine";
import { numericLabel } from "./data";
import {
  budgetInputs,
  effectiveRoll,
  fundedBudget,
  poolRules,
  rollRules,
  type Pool,
  type PoolRule,
} from "./mechanics";
import { paidFrom } from "./settlement";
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
  const route = draft.snapshot.route;
  return poolRules(def.rules).filter(
    (p) => !route || route.pools.includes(p.id),
  );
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
  const budget = fundedBudget(def.rules, pool, d.rolls);
  const paid = paidFrom(def.rules, d, pool);
  return {
    inputs,
    budget,
    paid,
    remaining: budget === undefined ? undefined : budget - paid,
  };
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
