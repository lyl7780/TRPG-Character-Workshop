import { verifyReserved } from "./growthChecks";
import type { Lock, Mod, GrowthAttempt } from "./contracts";
import { verifyGrowth, GrowthConflict } from "./growth";
import { verifyCharacter } from "./backup";
import { generationSource } from "./generation";
import { deckPool } from "./deckPool";
import {
  numericLabel,
  numericRows,
  optionsFor,
  selectedIds,
  selection,
  sourceTable,
} from "./data";
import { type Draft, project, problems } from "./engine";
import { poolRules, rollRules, account } from "./mechanics";
import {
  type MigrationChange,
  type MigrationQuote,
  changedQuotes,
  migrationChanges,
} from "./migrationChanges";
import { RepriceConflict, repriceCopy } from "./purchases";
import { hasSharedLedger } from "./settlement";
import { costTo } from "./pricing";

import { compareVersions, compatibleSources } from "./packageLocks";
export { compareVersions } from "./packageLocks";

export function isUpgrade(from: Lock, to: Lock) {
  return (
    from.id === to.id &&
    compatibleSources(from, to) &&
    from.digest !== to.digest &&
    compareVersions(to.version, from.version) > 0
  );
}

type Report = {
  issues: string[];
  changes: MigrationChange[];
  quotes: MigrationQuote[];
};
export type MigrationPreview = Report &
  (
    | { status: "blocked"; draft?: never }
    | { status: "ready" | "repair"; draft: Draft }
  );

const failure: Record<string, string> = {
  SAVE_ROLL_INVALID: "新版无法按原骰面与次数还原掷骰结果。",
  SAVE_DRAW_INVALID: "新版牌堆无法还原原有抽牌、换牌或重抽记录。",
  SAVE_LOOKUP_INVALID: "查表结果与原有骰点不再对应。",
  SAVE_PURCHASE_INVALID:
    "按原顺序核对时，新版无法接受某笔投入、退款或联合扣费。请对照预算和分配范围。",
  SAVE_ALLOCATION_INVALID:
    "原投入超过新版预算或允许范围。请先在原角色中调整，或选用其他版本。",
  SAVE_INPUT_INVALID: "原有选择与新版的名额、分组或互斥条件不匹配。",
  FLOW_WAIT_STALE: "新版无法接续原来的流程位置。",
};
function reason(e: unknown) {
  if (e instanceof RepriceConflict || e instanceof GrowthConflict)
    return e.message;
  return e instanceof Error && Object.hasOwn(failure, e.message)
    ? failure[e.message]
    : "新版无法完整核对原有数据，已停止转换。";
}

// A coincidentally valid number is not evidence of the same die. For
// example, a 4 on a d6 must not become an accepted 4 on a d20.
function checkRandom(from: Mod, source: Draft, to: Mod, issues: Set<string>) {
  const next = rollRules(to.rules);
  for (const rule of rollRules(from.rules)) {
    if (!source.rolls.some((r) => r.id === rule.id)) continue;
    const label =
      from.model.fields.find((f) => f.id === rule.target)?.label ?? rule.target;
    const match = next.find((v) => v.id === rule.id);
    const normalized = (s: string) => s.replace(/\s/g, "").toLowerCase();
    if (
      !match ||
      match.target !== rule.target ||
      normalized(match.expression) !== normalized(rule.expression)
    )
      issues.add("「" + label + "」的掷骰规则已移除或变更，无法沿用原骰面。");
  }
  for (const { field: id } of source.generated ?? []) {
    const old = selection(from, id)!,
      next = selection(to, id);
    if (
      !next?.generator ||
      generationSource(from, old) !== generationSource(to, next)
    ) {
      issues.add(
        "「" +
          old.label +
          "」的随机表、关联路径、候选或权重已变化，不能沿用原抽取记录。",
      );
    }
  }
  for (const id of new Set(source.draws?.map((d) => d.field))) {
    const old = selection(from, id)!,
      field = selection(to, id);
    if (
      !field?.deck ||
      field.table !== old.table ||
      field.deck.scope !== old.deck!.scope
    ) {
      issues.add("「" + old.label + "」的抽牌来源已变更，无法沿用原手牌。");
      continue;
    }
    const cards = (m: Mod) =>
      deckPool(sourceTable(m, id)!, selection(m, id)!.deck!).cards;
    const prior = cards(from),
      next = cards(to);
    if (
      prior.length !== next.length ||
      prior.some(
        ({ row, weight }, i) =>
          row.id !== next[i].row.id || weight !== next[i].weight,
      )
    )
      issues.add(
        "「" +
          old.label +
          "」的候选牌、顺序或权重已变更，无法按原抽取范围还原。",
      );
  }
}

function checkFields(from: Mod, d: Draft, to: Mod, issues: Set<string>) {
  // A historical selection may have financed a purchase even if it is no
  // longer visible. Never reinterpret that ID using an unrelated table.
  const past = new Set(d.choiceChanges?.map((c) => c.field));
  for (const old of from.model.fields) {
    if (old.type === "roll") continue;
    const value = d.inputs[old.id];
    const ids = old.type === "choice" ? selectedIds(d, old.id) : [];
    if (value === undefined && !ids.length && !past.has(old.id)) continue;
    const field = to.model.fields.find((f) => f.id === old.id);
    const name = "「" + old.label + "」";
    if (!field || field.type !== old.type) {
      issues.add(name + (field ? "的字段类型已改变。" : "已从新版移除。"));
      continue;
    }
    if (field.type === "text") {
      if (value.length > field.limit)
        issues.add(name + "超出新版长度上限 " + field.limit + "，不会截短。");
      continue;
    }
    if (old.type !== "choice") continue;
    if (
      (old.table && field.table !== old.table) ||
      !!old.lookup !== !!field.lookup ||
      !!old.deck !== !!field.deck
    ) {
      issues.add(name + "的选项来源或选择方式已改变。");
      continue;
    }
    if (!ids.length) continue;
    const options = optionsFor(to, field.id);
    for (const id of ids)
      if (!options.some((o) => o.id === id)) {
        const item = optionsFor(from, old.id).find((o) => o.id === id);
        issues.add(
          name + "中已选的「" + (item?.name ?? id) + "」已移除或归档。",
        );
      }
    if (ids.length > (field.maxSelections ?? 1)) {
      issues.add(
        name +
          "原选 " +
          ids.length +
          " 项，新版最多选择 " +
          (field.maxSelections ?? 1) +
          " 项。",
      );
      continue;
    }
    // Preserve the selected IDs even if an author widens a single-select
    // field or narrows it to one already selected value.
    if ((field.maxSelections ?? 1) > 1 && !d.picks?.[field.id]) {
      (d.picks ??= {})[field.id] = [...ids];
      delete d.inputs[field.id];
    } else if ((field.maxSelections ?? 1) === 1 && d.picks?.[field.id]) {
      d.inputs[field.id] = ids[0];
      delete d.picks[field.id];
      if (!Object.keys(d.picks).length) delete d.picks;
    }
  }
}

// The primary pool has a dedicated slot in the file. Resolve that slot
// through its ID, even when the author promotes a different pool to first.
function remapPools(from: Mod, copy: Draft, to: Mod, issues: Set<string>) {
  const destinations = poolRules(to.rules);
  const active = new Set(numericRows(to).map((s) => s.id));
  const prior = poolRules(from.rules).map((pool) => ({
    pool,
    values: account(from.rules, copy, pool.id),
  }));
  copy.ledger = {};
  delete copy.allocations;
  for (const { pool, values } of prior) {
    const next = destinations.find((p) => p.id === pool.id);
    const kept: Record<string, number> = {};
    for (const [id, count] of Object.entries(values)) {
      if (!next || !active.has(id)) {
        if (count)
          issues.add(
            "「" +
              pool.label +
              "」对「" +
              numericLabel(from, id) +
              "」的 " +
              count +
              " 点投入缺少对应点数池或数值项。",
          );
        continue;
      }
      kept[id] = count;
    }
    if (!next || !Object.keys(kept).length) continue;
    if (next.id === to.rules.pool.id) copy.ledger = kept;
    else (copy.allocations ??= {})[next.id] = kept;
  }
}

function quoteHistory(to: Mod, d: Draft) {
  const prior = d.purchases;
  if (!prior) return;
  if (hasSharedLedger(to.rules)) {
    d.purchases = repriceCopy(to, d, new Set(numericRows(to).map((r) => r.id)));
  } else {
    const pools = poolRules(to.rules);
    d.purchases = prior.map((entry) => {
      const pool = pools.find((p) => p.id === entry.pool);
      if (!pool?.pricing) throw Error("SAVE_PURCHASE_INVALID");
      return {
        ...entry,
        delta: costTo(pool, entry.to) - costTo(pool, entry.from),
      };
    });
  }
}

// Preview is pure. The caller creates a new identity only after the user
// accepts a verified result. It does not roll dice, draw or invoke actions.
export function previewMigration(
  from: Mod,
  source: Draft,
  to: Mod,
  reserved?: GrowthAttempt[],
): MigrationPreview {
  const issues = new Set<string>();
  let changes: MigrationChange[] = [],
    quotes: MigrationQuote[] = [];
  function stop(message?: string): MigrationPreview {
    if (message) issues.add(message);
    return { status: "blocked", issues: [...issues], changes, quotes };
  }
  if (!isUpgrade(from.lock, to.lock))
    return stop("请选用同一规则包的更高版本。");
  try {
    verifyCharacter(from, source, true);
  } catch {
    return stop("只能迁移可正常打开的正式角色。");
  }
  const draft: Draft = {
    ...structuredClone(source),
    lock: { ...to.lock },
    receipts: {},
  };
  checkRandom(from, source, to, issues);
  checkFields(from, draft, to, issues);
  remapPools(from, draft, to, issues);
  if (issues.size) return stop();
  try {
    verifyGrowth(to, draft);
    verifyReserved(to, draft, reserved);
    draft.snapshot = project(to, draft);
    changes = migrationChanges(from, source, to, draft);
    quoteHistory(to, draft);
    quotes = changedQuotes(
      from,
      source.purchases ?? [],
      to,
      draft.purchases ?? [],
    );
    const pending = problems(to, draft);
    if (!pending.length) {
      try {
        verifyCharacter(to, draft, true);
        return { status: "ready", issues: [], draft, changes, quotes };
      } catch {
        // A changed route may still be valid from its own first page.
      }
    }
    draft.node = to.flows.start;
    draft.path = [draft.node];
    verifyCharacter(to, draft, false);
    return {
      status: "repair",
      draft,
      changes,
      quotes,
      issues: pending.length
        ? pending
        : ["新版流程路线已变化，请从第一步重新核对。"],
    };
  } catch (e) {
    return stop(reason(e));
  }
}
