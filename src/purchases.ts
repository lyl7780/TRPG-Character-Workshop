import type { Mod, Purchase } from "./contracts";
import type { Draft } from "./engine";
import { account, changeCost } from "./settlement";
import {
  balance,
  eligible,
  fundedBudget,
  limitFor,
  paymentSources,
  poolRules,
  rerollProblem,
  rollRules,
  type Accounts,
  type Pool,
  type RollRecord,
  type Rules,
} from "./mechanics";

type Funds = Accounts & { rolls: RollRecord[] };

// No writes until all payers have agreed to the entire change. A refund
// follows the same price intervals in reverse, including companion fees.
export function quotePurchase(
  rules: Rules,
  draft: Funds,
  pool: Pool,
  target: string,
  to: number,
) {
  const budget = fundedBudget(rules, pool, draft.rolls);
  if (budget === undefined) throw Error("请先完成预算来源掷骰。");
  const from = account(rules, draft, pool.id)[target] ?? 0;
  const { delta, charges } = changeCost(pool, from, to);
  if (delta > balance(rules, draft, pool)) throw Error("POOL_INSUFFICIENT");
  if (to > limitFor(pool, target, budget)) throw Error("ALLOCATION_LIMIT");
  if (charges) {
    const sources = paymentSources(rules, draft, pool);
    for (const [i, charge] of charges.entries()) {
      const payer = sources[i];
      if (!payer.ready)
        throw Error("请先完成「" + payer.label + "」的预算来源掷骰。");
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
  return { from, delta, ...(charges ? { charges } : {}) };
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
  const funds: Funds = { ledger: {}, rolls: [] };
  const seen = new Set<string>(),
    rolled = new Set<string>();
  let i = 0,
    prior = 0;
  function advance(until: number) {
    while (i < d.rolls.length) {
      const row = d.rolls[i],
        revision = row.revision;
      if (revision === undefined || revision <= prior || revision > d.revision)
        return fail();
      if (revision >= until) break;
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
    }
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
    let quote: Pick<Purchase, "from" | "delta" | "charges">;
    try {
      quote = quotePurchase(m.rules, funds, pool, target, to);
    } catch {
      return fail();
    }
    if (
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
    prior = revision;
    seen.add(actionId);
  }
  advance(Infinity);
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
