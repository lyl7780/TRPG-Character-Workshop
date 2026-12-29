import type { Mod, Purchase } from "./contracts";
import type { Draft } from "./engine";
import { numericLabel } from "./data";
import { poolRules } from "./mechanics";
import { inspectBudget, visibleDraft } from "./sourceReport";

type Value = string | number;
type Detail = { label: string; value: Value };
export type MigrationChange = {
  group: "填写与选择" | "数值" | "点数池";
  label: string;
  before?: Value;
  after?: Value;
};

type ChargeChange = {
  pool: string;
  label: string;
  kind: "budget" | "payment";
  before?: number;
  after?: number;
};
export type MigrationQuote = {
  position: number;
  revision: number;
  pool: string;
  target: string;
  label: string;
  from: number;
  to: number;
  release: boolean;
  amounts: ChargeChange[];
};

// Records keep their action order. Match fees by the payer ID, regardless
// of the order in which the author listed the secondary pools. A refund
// stays a negative charge, even when its original purchase nets it to zero.
export function changedQuotes(
  from: Mod,
  source: Purchase[],
  to: Mod,
  target: Purchase[],
) {
  const labels = (m: Mod) =>
    new Map(poolRules(m.rules).map((p) => [p.id, p.label]));
  const old = labels(from),
    next = labels(to);
  function name(id: string) {
    const a = old.get(id),
      b = next.get(id);
    return a && b && a !== b ? a + " → " + b : (b ?? a ?? id);
  }
  const charges = (entry: Purchase) =>
    new Map([entry, ...(entry.charges ?? [])].map((c) => [c.pool, c.delta]));
  const titles = new Map<string, string>();
  const result: MigrationQuote[] = [];
  source.forEach((entry, i) => {
    const other = target[i];
    const { revision, pool, target: id, from: before, to: after } = entry;
    const amounts: ChargeChange[] = [];
    const left = charges(entry),
      right = charges(other);
    for (const key of new Set([...left.keys(), ...right.keys()])) {
      const a = left.get(key),
        b = right.get(key);
      if (a !== b)
        amounts.push({
          pool: key,
          label: name(key),
          kind: "payment",
          before: a,
          after: b,
        });
    }
    if (entry.budgetAtPurchase !== other.budgetAtPurchase)
      amounts.push({
        pool,
        label: name(pool),
        kind: "budget",
        before: entry.budgetAtPurchase,
        after: other.budgetAtPurchase,
      });
    if (!amounts.length) return;
    if (!titles.has(id)) titles.set(id, numericLabel(to, id));
    result.push({
      position: i + 1,
      revision,
      pool,
      target: id,
      label: name(pool) + " · " + titles.get(id),
      from: before,
      to: after,
      release: !!entry.release,
      amounts,
    });
  });
  return result;
}

// Declaration order can change between releases. Compare each definition
// against its own snapshot first and join the two maps by stable keys.
function facts(m: Mod, d: Draft) {
  const facts = new Map<string, Detail & { group: MigrationChange["group"] }>();
  function add(
    group: MigrationChange["group"],
    id: string,
    label: string,
    value: Value,
  ) {
    facts.set(id, { group, label, value });
  }
  const s = d.snapshot;
  for (const [i, f] of m.model.fields.entries()) {
    const field = s.fields[i];
    add(
      "填写与选择",
      "f:" + f.id,
      f.label,
      field.hidden ? "未走此路线" : (field.value ?? "未填写"),
    );
  }
  for (const row of s.skills) {
    const name = numericLabel(m, row.id);
    if (row.growth !== undefined)
      add("数值", "n:" + row.id + ":growth", name + " · 累计成长", row.growth);
    for (const [key, title, value] of [
      ["base", "基础值", row.base],
      ["spent", "投入", row.spent],
      ["total", "最终值", row.total],
    ] as const)
      add("数值", "n:" + row.id + ":" + key, name + " · " + title, value);
  }
  const visible = visibleDraft(m, d);
  for (const pool of poolRules(m.rules)) {
    const prefix = "p:" + pool.id + ":";
    const status =
      s.route && !s.route.pools.includes(pool.id)
        ? "未走此路线"
        : s.suspended?.includes(pool.id)
          ? "已暂停"
          : "启用";
    add("点数池", prefix + "state", pool.label + " · 状态", status);
    if (status === "未走此路线") continue;
    const report = inspectBudget(m, visible, pool);
    if (status === "启用") {
      add(
        "点数池",
        prefix + "budget",
        pool.label + " · 预算",
        report.budget ?? "待核对",
      );
      add(
        "点数池",
        prefix + "remaining",
        pool.label + " · 剩余",
        report.remaining ?? "待核对",
      );
    }
    add("点数池", prefix + "paid", pool.label + " · 花费", report.paid);
    if (report.held)
      add("点数池", prefix + "held", pool.label + " · 暂留", report.held);
  }
  return facts;
}
export function migrationChanges(
  from: Mod,
  source: Draft,
  to: Mod,
  target: Draft,
) {
  const old = facts(from, source),
    next = facts(to, target);
  const rows: MigrationChange[] = [];
  for (const id of new Set([...old.keys(), ...next.keys()])) {
    const a = old.get(id),
      b = next.get(id);
    if (a && b && a.value === b.value && a.label === b.label) continue;
    rows.push({
      group: (b ?? a)!.group,
      label:
        a && b && a.label !== b.label
          ? a.label + " → " + b.label
          : (b ?? a)!.label,
      before: a?.value,
      after: b?.value,
    });
  }
  return rows;
}
