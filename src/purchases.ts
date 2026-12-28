import type { Mod, Purchase } from "./contracts";
import type { Draft } from "./engine";
import { activeChoices } from "./choiceGroups";
import { calculate } from "./projection";
import { applyLookups } from "./lookup";
import { optionsFor, selectedIds, selection, type Picks } from "./data";
import { fundingDependencies } from "./numberInputs";
import { poolBounds } from "./limits";
import { usesLiveRules, account, changeCost, paidFrom } from "./settlement";
import {
  eligible,
  fundedBudget,
  type Scores,
  paymentSources,
  poolRules,
  rerollProblem,
  rollRules,
  type Accounts,
  type Pool,
  type RollRecord,
  type Rules,
} from "./mechanics";

type Funds = Accounts &
  Picks & { rolls: RollRecord[]; snapshot?: { values: Scores } };

// No writes until all payers have agreed to the entire change. A refund
// follows the same price intervals in reverse, including companion fees.
export function quotePurchase(
  m: Mod,
  draft: Funds,
  pool: Pool,
  target: string,
  to: number,
) {
  const rules = m.rules;
  const budget = fundedBudget(rules, pool, draft.rolls, draft.snapshot?.values);
  const from = account(rules, draft, pool.id)[target] ?? 0;
  const { delta, charges } = changeCost(pool, from, to);
  // A change in the source may invalidate earlier purchases. Refunds must
  // always be possible one rank at a time, even when one refund is not enough.
  const refund = to < from;
  if (!refund) {
    if (budget === undefined)
      throw Error(
        pool.budgetRecords
          ? "请先完成预算来源并检查最终值范围。"
          : "请先完成预算来源掷骰。",
      );
    if (delta > budget - paidFrom(rules, draft, pool))
      throw Error("POOL_INSUFFICIENT");
    const range = poolBounds(
      m,
      pool,
      pool.limits ? activeChoices(m, draft) : draft,
    )(target);
    if (to > (range.max ?? budget) || range.min > (range.max ?? 10000))
      throw Error("ALLOCATION_LIMIT");
  }
  if (charges) {
    const sources = paymentSources(rules, draft, pool);
    for (const [i, charge] of charges.entries()) {
      const payer = sources[i];
      if (refund) continue;
      if (!payer.ready)
        throw Error(
          payer.unavailable === "预算异常"
            ? "「" +
                payer.label +
                "」的预算超出 0 至 10000 点，请调整来源数值或倍率。"
            : "请先完成「" + payer.label + "」的预算来源掷骰。",
        );
      if (charge.delta > payer.remaining)
        throw Error(
          "「" +
            payer.label +
            "」还差 " +
            (charge.delta - payer.remaining) +
            " 点，所有点数池均未扣费。",
        );
    }
  }
  return {
    from,
    delta,
    ...(charges ? { charges } : {}),
    ...(pool.budgetRecords && budget !== undefined
      ? { budgetAtPurchase: budget }
      : {}),
  };
}

export function setRanks(
  rules: Rules,
  d: Accounts,
  pool: string,
  target: string,
  to: number,
) {
  const ledger =
    pool === rules.pool.id ? d.ledger : ((d.allocations ??= {})[pool] ??= {});
  ledger[target] = to;
}

// A roll/page action and a purchase each have one revision. Merge the two
// streams and replay the same quote used during play, even for flat prices.
// This catches an overspend followed by a refund or a later favourable roll.
export function verifySharedPurchases(
  m: Mod,
  d: Draft,
  numericIds: Set<string>,
) {
  const fail = (): never => {
    throw Error("SAVE_PURCHASE_INVALID");
  };
  const pools = poolRules(m.rules);
  const dice = rollRules(m.rules);
  const funds: Funds = { ledger: {}, rolls: [], inputs: {} };
  const live = usesLiveRules(m.rules);
  const { fields, pools: upstream } = fundingDependencies(m);
  const finalPayers = new Set(
    pools.filter((p) => p.budgetRecords).map((p) => p.id),
  );
  const choices = d.choiceChanges ?? [];
  let change = 0,
    draw = 0;
  function before(revision: number) {
    while (live) {
      const decision = choices[change],
        hand = d.draws?.[draw];
      const manual =
        (decision?.revision ?? Infinity) < (hand?.revision ?? Infinity);
      const item = manual ? decision : hand;
      if (!item || item.revision >= revision) break;
      if (item.revision <= prior || item.revision > d.revision) fail();
      prior = item.revision;
      const field = selection(m, item.field);
      if (!field) return fail();
      delete funds.snapshot;
      const rows = item.rows;
      if (manual) {
        if (
          !fields.has(item.field) ||
          rows.length > (field.maxSelections ?? 1) ||
          new Set(rows).size !== rows.length ||
          rows.some((id) => !optionsFor(m, item.field).some((r) => r.id === id))
        )
          fail();
        change++;
      } else draw++;
      if ((field.maxSelections ?? 1) > 1) {
        if (rows.length) (funds.picks ??= {})[field.id] = rows;
        else if (funds.picks) delete funds.picks[field.id];
      } else if (rows.length) funds.inputs[field.id] = rows[0];
      else delete funds.inputs[field.id];
    }
  }
  const seen = new Set<string>(),
    rolled = new Set<string>();
  let i = 0,
    prior = 0;
  function advance(until: number) {
    while (i < d.rolls.length) {
      const row = d.rolls[i],
        revision = row.revision;
      if (revision === undefined) return fail();
      if (revision >= until) break;
      before(revision);
      if (revision <= prior || revision > d.revision) return fail();
      const first = i;
      while (i < d.rolls.length && d.rolls[i].revision === revision) {
        const entry = d.rolls[i++];
        const rule = dice.find((r) => r.id === entry.id)!;
        if (rolled.has(entry.id)) {
          if (
            i !== first + 1 ||
            d.rolls[i]?.revision === revision ||
            rerollProblem(m.rules, funds, rule)
          )
            fail();
        }
        funds.rolls.push(entry);
        rolled.add(entry.id);
      }
      prior = revision;
      if (live) {
        delete funds.snapshot;
        applyLookups(m, funds);
      }
    }
    before(until);
  }
  for (const entry of d.purchases ?? []) {
    const { from, to, actionId, revision, target } = entry;
    advance(revision);
    const pool = pools.find((p) => p.id === entry.pool);
    if (
      !pool ||
      from === to ||
      entry.sourceAttempt !== undefined ||
      revision <= prior ||
      revision > d.revision ||
      actionId === "__proto__" ||
      seen.has(actionId) ||
      !numericIds.has(target) ||
      !eligible(m, pool, target)
    )
      return fail();
    let quote: Pick<
      Purchase,
      "from" | "delta" | "charges" | "budgetAtPurchase"
    >;
    try {
      // Only final-value funding reads this snapshot. All quantities and
      // charges are still checked per purchase. Reuse the source scores
      // until a die, choice, draw or upstream account actually changes.
      if (
        !funds.snapshot &&
        (pool.budgetRecords ||
          pool.jointCosts?.some((c) => finalPayers.has(c.pool)))
      )
        funds.snapshot = {
          values: calculate(m, activeChoices(m, funds)).values,
        };
      quote = quotePurchase(m, funds, pool, target, to);
    } catch {
      return fail();
    }
    if (
      entry.budgetAtPurchase !== quote.budgetAtPurchase ||
      from !== quote.from ||
      entry.delta !== quote.delta ||
      entry.charges?.length !== quote.charges?.length ||
      entry.charges?.some(
        (c, j) =>
          c.pool !== quote.charges?.[j]?.pool ||
          c.delta !== quote.charges?.[j]?.delta,
      )
    )
      fail();
    setRanks(m.rules, funds, pool.id, target, to);
    if (upstream.has(pool.id)) delete funds.snapshot;
    prior = revision;
    seen.add(actionId);
  }
  advance(Infinity);
  if (change !== choices.length) fail();
  for (const id of fields)
    if (
      JSON.stringify(selectedIds(funds, id)) !==
      JSON.stringify(selectedIds(d, id))
    )
      fail();
  for (const pool of pools) {
    const saved = account(m.rules, d, pool.id),
      replayed = account(m.rules, funds, pool.id);
    for (const target of new Set([
      ...Object.keys(saved),
      ...Object.keys(replayed),
    ]))
      if ((saved[target] ?? 0) !== (replayed[target] ?? 0)) fail();
  }
}
