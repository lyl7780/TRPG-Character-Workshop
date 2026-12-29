import type { Mod, Purchase } from "./contracts";
import type { Draft } from "./engine";
import { activeChoices } from "./choiceGroups";
import { calculate } from "./projection";
import { applyLookups } from "./lookup";
import {
  numericLabel,
  optionsFor,
  selectedIds,
  selection,
  type Picks,
} from "./data";
import { fundingDependencies } from "./numberInputs";
import { boundsText, poolBounds } from "./limits";
import { poolPauses, releaseTargets } from "./poolActivation";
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
  Picks & {
    rolls: RollRecord[];
    advances?: Draft["advances"];
    snapshot?: { values: Scores };
  };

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
  const gates = poolPauses(rules);
  const choices =
    pool.limits || gates.has(pool.id) ? activeChoices(m, draft) : draft;
  if (gates.has(pool.id) && poolPauses(rules, choices).has(pool.id))
    throw Error(
      "「" + pool.label + "」已暂停，请恢复前置选择或确认退回本池投入。",
    );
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
    const range = poolBounds(m, pool, choices)(target);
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

// A suspended account has no spendable budget. Reverse each target's
// cumulative price and companion charges without issuing a fresh grant.
// Compute the whole group before writing any rows, also during recovery.
export function quoteRelease(m: Mod, draft: Funds, pool: Pool) {
  if (!poolPauses(m.rules, activeChoices(m, draft)).has(pool.id))
    throw Error("只能退回已暂停的点数池");
  const ledger = account(m.rules, draft, pool.id);
  const targets = releaseTargets(ledger);
  if (!targets.length) throw Error("本池没有待退回的投入");
  return targets.map((target) => ({
    target,
    from: ledger[target],
    to: 0,
    pool: pool.id,
    release: true as const,
    ...changeCost(pool, ledger[target], 0),
  }));
}

function sameQuote(
  entry: Purchase,
  quote: Pick<Purchase, "from" | "delta" | "charges" | "budgetAtPurchase">,
) {
  return (
    entry.from === quote.from &&
    entry.delta === quote.delta &&
    entry.budgetAtPurchase === quote.budgetAtPurchase &&
    entry.charges?.length === quote.charges?.length &&
    !entry.charges?.some(
      (c, j) =>
        c.pool !== quote.charges?.[j]?.pool ||
        c.delta !== quote.charges?.[j]?.delta,
    )
  );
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
  replaySharedPurchases(m, d, numericIds);
}

export class RepriceConflict extends Error {}

// Reuse the verifier's chronology only for a prospective copy. Never use
// adjusted quotes when opening a saved character or checking a backup.
export function repriceCopy(m: Mod, d: Draft, numericIds: Set<string>) {
  const purchases = structuredClone(d.purchases);
  if (!purchases) return;
  replaySharedPurchases(m, { ...d, purchases }, numericIds, true);
  return purchases;
}

function replaySharedPurchases(
  m: Mod,
  d: Draft,
  numericIds: Set<string>,
  reprice = false,
) {
  function accept(row: Purchase, quote: Parameters<typeof sameQuote>[1]) {
    if (reprice && row.from === quote.from) {
      row.delta = quote.delta;
      if (quote.charges) row.charges = quote.charges;
      else delete row.charges;
      if (quote.budgetAtPurchase !== undefined)
        row.budgetAtPurchase = quote.budgetAtPurchase;
      else delete row.budgetAtPurchase;
    }
    return sameQuote(row, quote);
  }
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
  let gained = 0;
  let change = 0,
    draw = 0;
  function before(revision: number) {
    while (live) {
      const decision = choices[change],
        hand = d.draws?.[draw];
      const manual =
        (decision?.revision ?? Infinity) < (hand?.revision ?? Infinity);
      const item = manual ? decision : hand;
      const turn = d.advances?.[gained];
      if (
        turn &&
        turn.revision < revision &&
        turn.revision < (item?.revision ?? Infinity)
      ) {
        if (turn.revision <= prior || turn.revision > d.revision) fail();
        (funds.advances ??= []).push(turn);
        gained++;
        prior = turn.revision;
        delete funds.snapshot;
        continue;
      }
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
  const purchases = d.purchases ?? [];
  for (let index = 0; index < purchases.length; index++) {
    const entry = purchases[index];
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
    function rejectQuote(error: unknown): never {
      if (!reprice || !pool) return fail();
      const message = error instanceof Error ? error.message : "";
      const explanation =
        message === "ALLOCATION_LIMIT"
          ? boundsText(
              m,
              pool,
              poolBounds(m, pool, activeChoices(m, funds))(target),
            ) || "超出新版分配上限"
          : message === "POOL_INSUFFICIENT"
            ? "本笔所需点数超出当时的可用余额"
            : /[\u4e00-\u9fff]/.test(message)
              ? message
              : "无法沿用原来的扣费或退款";
      throw new RepriceConflict(
        "按原顺序核对到第 " +
          (index + 1) +
          " 笔时，" +
          pool.label +
          " · " +
          numericLabel(m, target) +
          "（" +
          from +
          " → " +
          to +
          "）不符合新版规则。" +
          explanation,
      );
    }
    if (entry.release) {
      let expected: ReturnType<typeof quoteRelease>;
      try {
        expected = quoteRelease(m, funds, pool);
      } catch (e) {
        return rejectQuote(e);
      }
      for (const [offset, quote] of expected.entries()) {
        const row = purchases[index + offset];
        if (
          !row?.release ||
          row.actionId !== actionId ||
          row.revision !== revision ||
          row.pool !== pool.id ||
          row.target !== quote.target ||
          row.to !== 0 ||
          row.sourceAttempt !== undefined ||
          !accept(row, quote)
        )
          return fail();
      }
      for (const row of expected)
        setRanks(m.rules, funds, pool.id, row.target, 0);
      index += expected.length - 1;
      delete funds.snapshot;
      prior = revision;
      seen.add(actionId);
      continue;
    }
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
    } catch (e) {
      return rejectQuote(e);
    }
    if (!accept(entry, quote)) fail();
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
