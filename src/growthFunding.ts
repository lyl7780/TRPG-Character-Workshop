import type { Mod } from "./contracts";
import type { Draft, Request } from "./engine";
import { account, eligible, fundedBudget, poolRules } from "./mechanics";
import { numericRows } from "./data";
import { poolEnabled } from "./poolActivation";
import { quotePurchase, setRanks } from "./purchases";

// An increase can fund its own ranks, or pay a linked cost on a different
// pool. Never offer pools omitted from the original route or paused now.
export function growthPools(m: Mod, source: Draft, preview: Draft) {
  const active = poolRules(m.rules).filter(
    (p) =>
      poolEnabled(source.snapshot, p.id) && poolEnabled(preview.snapshot, p.id),
  );
  const increased = new Set(
    active
      .filter((p) => {
        if (!p.budgetRecords) return false;
        const amount = (d: Draft) =>
          fundedBudget(m.rules, p, d.rolls, d.snapshot.values);
        const before = amount(source),
          after = amount(preview);
        return before !== undefined && after !== undefined && after > before;
      })
      .map((p) => p.id),
  );
  return active.filter(
    (p) =>
      increased.has(p.id) ||
      p.jointCosts?.some((link) => increased.has(link.pool)),
  );
}

// Keep one planned purchase per rank row in dependency order. Returning
// to the original rank removes that row, and never refunds an old purchase.
export function planTopUp(
  m: Mod,
  d: Draft,
  request: Extract<Request, { action: "growth.allocate" }>,
) {
  const pending = d.growthDraft!;
  const { pool, target, amount } = request.payload;
  const before = account(m.rules, d, pool)[target] ?? 0;
  if (amount < before) throw Error("成长只能补充投入，不能退回原有点数。");
  const rows = pending.topUps ?? [];
  const previous = rows.find((r) => r.pool === pool && r.target === target);
  if (amount === before) {
    if (!previous) throw Error("没有可以撤回的补分。");
    rows.splice(rows.indexOf(previous), 1);
  } else if (previous) {
    previous.amount = amount;
    previous.actionId = request.actionId;
  } else {
    if (rows.length >= 500) throw Error("一次成长最多补分 500 项。");
    rows.push({
      pool,
      target,
      amount,
      actionId: request.actionId,
      revision: d.revision + 1,
    });
  }
  if (rows.length) pending.topUps = rows;
  else delete pending.topUps;
}

export function replayTopUps(
  m: Mod,
  source: Draft,
  next: Draft,
  project: (mod: Mod, d: Draft) => Draft["snapshot"],
) {
  const pending = source.growthDraft!;
  if (!pending.topUps) return;
  const ids = new Set((source.purchases ?? []).map((p) => p.actionId));
  const records = new Set(numericRows(m).map((row) => row.id));
  const visited = new Set<string>();
  let last = pending.baseRevision + 1;
  for (const { actionId, revision, pool, target, amount } of pending.topUps) {
    const rule = growthPools(m, source, next).find((p) => p.id === pool);
    const key = pool + ":" + target;
    if (
      !rule ||
      !records.has(target) ||
      !eligible(m, rule, target) ||
      visited.has(key) ||
      actionId === "__proto__" ||
      ids.has(actionId) ||
      revision <= last ||
      revision > source.revision ||
      amount <= (account(m.rules, source, pool)[target] ?? 0)
    )
      throw Error("本次补分的项目、顺序或预算有误，请撤回补分再试。");
    const quote = quotePurchase(m, next, rule, target, amount);
    (next.purchases ??= []).push({
      actionId,
      revision,
      pool,
      target,
      to: amount,
      ...quote,
    });
    setRanks(m.rules, next, pool, target, amount);
    next.snapshot = project(m, next);
    visited.add(key);
    ids.add(actionId);
    last = revision;
  }
}
