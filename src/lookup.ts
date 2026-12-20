import type { Definition, Lookup } from "./contracts";
import { sourceTable, type Row, type Selection, type Table } from "./data";
import {
  diceRange,
  effectiveRoll,
  rollRules,
  type RollRecord,
} from "./mechanics";
import { possibleTotals } from "./dice";
import {
  compareFaces,
  describePair,
  pairSides,
  results,
  type DicePair,
} from "./dicePair";

type Span = { min: number; max: number; row: Row };
export type LookupResult = {
  spans: Span[];
  error: string;
  min?: number;
  max?: number;
};
export function lookupFields(d: Definition) {
  return d.model.fields.filter(
    (f): f is Selection & { lookup: Lookup } =>
      f.type === "choice" && !!f.lookup,
  );
}
export function readsColumn(link: Lookup, id: string) {
  return link.mode === "exact"
    ? link.column === id
    : link.mode === "range" && (link.from === id || link.to === id);
}
function spanFor(row: Row, index: number, link: Lookup): Span | undefined {
  if (link.mode === "compare") return;
  if (link.mode === "order") return { min: index + 1, max: index + 1, row };
  const min = row.values?.[link.mode === "exact" ? link.column : link.from];
  const max = link.mode === "exact" ? min : row.values?.[link.to];
  if (
    typeof min !== "number" ||
    typeof max !== "number" ||
    !Number.isInteger(min) ||
    !Number.isInteger(max)
  )
    return;
  return { min, max, row };
}
// The author may reorder or archive records. Only positional tables change
// their keys on reorder. Named columns are always resolved by stable ID.
export function lookupPlan(
  table: Table,
  link: Lookup,
  expression: string,
  pair?: DicePair,
): LookupResult {
  const spans: Span[] = [];
  const fail = (error: string) => ({ spans, error });
  const integer = (id: string) =>
    table.columns.some((c) => c.id === id && c.type === "integer");
  if (link.mode === "exact" && !integer(link.column))
    return fail("请选择用于匹配骰点的整数列");
  if (
    link.mode === "range" &&
    (!integer(link.from) || !integer(link.to) || link.from === link.to)
  )
    return fail("请选择两个不同的整数列作为区间起止");
  const rows = table.rows.filter((r) => !r.archived);
  if (!rows.length) return fail("请先添加可用记录");
  if (link.mode === "compare") {
    if (!pair || !pairSides(expression))
      return fail("请选择已设置标签双骰的掷骰项");
    const available = new Set(rows.map((r) => r.id));
    if (results.some((key) => !available.has(link[key])))
      return fail("请为双骰的三种比较结果分别选择有效记录");
    return { spans, error: "" };
  }
  for (const [i, row] of rows.entries()) {
    const span = spanFor(row, i, link);
    if (!span) return fail("「" + row.name + "」缺少查表所需的整数");
    if (span.min > span.max) return fail("「" + row.name + "」的起点大于终点");
    spans.push(span);
  }
  spans.sort((a, b) => a.min - b.min);
  for (let i = 1; i < spans.length; i++) {
    const a = spans[i - 1],
      b = spans[i];
    if (b.min <= a.max)
      return fail(
        "「" + a.row.name + "」和「" + b.row.name + "」在 " + b.min + " 点重叠",
      );
  }
  try {
    const { min, max } = diceRange(expression);
    // Fast path for a continuous cover. For sparse dice such as 1d6*2,
    // require only the values the expression can produce.
    let cursor = min;
    for (const span of spans) {
      if (span.min > cursor) break;
      cursor = Math.max(cursor, span.max + 1);
    }
    if (cursor <= max) {
      let i = 0;
      for (const total of possibleTotals(expression)) {
        while (i < spans.length && spans[i].max < total) i++;
        if (i === spans.length || total < spans[i].min)
          return {
            spans,
            min,
            max,
            error: "掷出 " + total + " 点时没有对应记录，请补齐范围或调整公式",
          };
      }
    }
    return { spans, min, max, error: "" };
  } catch (e) {
    return fail((e as Error).message);
  }
}
export function lookupProblem(d: Definition, f: Selection) {
  const link = f.lookup;
  if (!link) return "";
  const table = sourceTable(d, f.id);
  const field = d.model.fields.find(
    (v) => v.id === link.roll && v.type === "roll",
  );
  const rule = rollRules(d.rules).find((r) => r.target === link.roll);
  const issue = !table
    ? "请选择来源数据表"
    : !rule || !field
      ? "请选择有效的骰点来源"
      : (f.maxSelections ?? 1) !== 1 || (f.minSelections ?? 1) !== 1
        ? "查表只会产生一条记录"
        : f.required && !field.required
          ? "请将来源「" + field.label + "」设为必填，或将查表结果改为选填"
          : lookupPlan(table, link, rule.expression, rule.pair).error;
  return issue ? "掷骰查表「" + f.label + "」 · " + issue : "";
}
export function lookupMatch(
  d: Definition,
  f: Selection,
  records: RollRecord[],
):
  | { row: Row; total: number; min?: number; max?: number; comparison?: string }
  | undefined {
  const link = f.lookup;
  if (!link) return;
  const rule = rollRules(d.rules).find((r) => r.target === link.roll);
  const die = rule && effectiveRoll(rule, records);
  const table = sourceTable(d, f.id);
  if (!die || !table) return;
  if (link.mode === "compare") {
    if (!rule?.pair || die.faces.length !== 2) return;
    const id = link[compareFaces(die.faces[0], die.faces[1])];
    const row = table.rows.find((r) => !r.archived && r.id === id);
    return row
      ? { row, total: die.total, comparison: describePair(rule.pair, die) }
      : undefined;
  }
  let i = 0;
  for (const row of table.rows) {
    if (row.archived) continue;
    const span = spanFor(row, i++, link);
    if (span && span.min <= die.total && span.max >= die.total)
      return { ...span, total: die.total };
  }
}
export function applyLookups(
  d: Definition,
  state: { rolls: RollRecord[]; inputs: Record<string, string> },
) {
  for (const field of lookupFields(d)) {
    const match = lookupMatch(d, field, state.rolls);
    if (match) state.inputs[field.id] = match.row.id;
    else delete state.inputs[field.id];
  }
}
