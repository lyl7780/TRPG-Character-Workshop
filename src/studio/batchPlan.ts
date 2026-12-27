import type { Definition } from "../contracts";
import { cellText, type Row, type Table, type Column } from "../data";
import {
  baseNumber,
  clipboardRows,
  columnCell,
  rowText,
  writeCell,
  type Cell,
} from "./tableCells";

export type Target =
  | { key: "name" | "description"; type: "text"; label: string }
  | { key: "base"; type: "integer"; label: string }
  | { key: "column"; type: Column["type"]; label: string; column: Column };

export type Method = "replace" | "set" | "offset" | "paste" | "clear";
export type Instruction = {
  method: Method;
  find: string;
  value: string;
  match: "id" | "name";
  allowBlank: boolean;
  referenceIds: boolean;
};

export type Revision = {
  row: Row;
  before?: Cell;
  after?: Cell;
  line?: number;
  problem?: string;
};

export function targets(t: Table): Target[] {
  const result: Target[] = [
    { key: "description", type: "text", label: "说明" },
    { key: "name", type: "text", label: "名称" },
  ];
  if (t.kind === "numbers")
    result.push({ key: "base", type: "integer", label: "基础值" });
  for (const column of t.columns)
    result.push({
      key: "column",
      label: "自定义 · " + column.label,
      type: column.type,
      column,
    });
  return result;
}

export function methods(target: Target): Method[] {
  const result: Method[] = ["set", "paste"];
  if (target.type === "text") result.unshift("replace");
  if (target.type === "integer") result.unshift("offset");
  if (optional(target)) result.push("clear");
  return result;
}
export function optional(target: Target) {
  return target.key === "description" || target.key === "column";
}

export function rowMatches(d: Definition, t: Table, r: Row, query: string) {
  const key = query.trim().toLowerCase();
  return (
    !key ||
    [
      r.name,
      r.description,
      ...t.columns.map((c) => cellText(d, r, c)),
      ...(r.base === undefined ? [] : [String(r.base)]),
      r.id,
    ]
      .join(" ")
      .toLowerCase()
      .includes(key)
  );
}

export function current(row: Row, target: Target): Cell | undefined {
  return target.key === "column"
    ? row.values?.[target.column.id]
    : row[target.key];
}

function parseValue(
  d: Definition,
  target: Target,
  text: string,
  byId = false,
): Cell {
  if (target.key === "column")
    return columnCell(
      d,
      target.column,
      target.type === "text" ? text : text.trim(),
      byId,
    );
  if (target.key === "base") return baseNumber(text.trim());
  return rowText(target.key, text);
}

function quote(text: string) {
  return /[\t\r\n"]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

export function asPairs(
  rows: Row[],
  target: Target,
  match: Instruction["match"],
) {
  return rows
    .map((row) => {
      const v = current(row, target);
      const value =
        typeof v === "boolean" ? (v ? "是" : "否") : String(v ?? "");
      return quote(row[match]) + "\t" + quote(value);
    })
    .join("\n");
}

// Resolve names against the entire table first. Filtering must not silently
// turn two records with the same name into a single, apparently safe match.
function pairs(t: Table, rows: Row[], target: Target, input: Instruction) {
  const byKey = new Map<string, Row | null>();
  for (const r of t.rows) {
    const key = r[input.match].trim();
    byKey.set(key, byKey.has(key) ? null : r);
  }
  const scope = new Set(rows.map((r) => r.id));
  const data = new Map<string, { line: number; value: string }>();
  for (const { line, cells } of clipboardRows(input.value)) {
    const prefix = "第 " + line + " 行 · ";
    if (cells.length !== 2)
      throw Error(prefix + "请粘贴两列，中间用制表符分隔");
    const key = cells[0].trim();
    if (!key)
      throw Error(
        prefix + "缺少记录" + (input.match === "id" ? "编号" : "名称"),
      );
    const row = byKey.get(key);
    if (row === null)
      throw Error(
        prefix +
          (input.match === "name"
            ? "名称重复，请改用记录编号"
            : "记录编号重复"),
      );
    if (!row) throw Error(prefix + "找不到这条记录，请检查第一列和匹配方式");
    if (row.archived) throw Error(prefix + "此记录已归档");
    if (!scope.has(row.id)) throw Error(prefix + "此记录不在当前筛选范围内");
    const previous = data.get(row.id);
    if (previous)
      throw Error(prefix + "与第 " + previous.line + " 行是同一条记录");
    if (!cells[1].trim() && !optional(target))
      throw Error(prefix + target.label + "不能为空");
    data.set(row.id, { line, value: cells[1] });
  }
  return data;
}

const clearValue = (target: Target) =>
  target.key === "description" ? "" : undefined;

function calculate(
  d: Definition,
  target: Target,
  input: Instruction,
  before: Cell | undefined,
  value: string,
): Cell | undefined {
  switch (input.method) {
    case "replace": {
      if (typeof before !== "string" || !before.includes(input.find))
        return before;
      // Replacement is literal, including dollars, backslashes and line breaks.
      const parts = before.split(input.find);
      if (
        before.length +
          (parts.length - 1) * (value.length - input.find.length) >
        (target.key === "name" ? 500 : 2000)
      )
        throw Error(
          target.label +
            "替换后超过 " +
            (target.key === "name" ? 500 : 2000) +
            " 字",
        );
      const text = parts.join(value);
      if (!text && optional(target)) return clearValue(target);
      return parseValue(d, target, text);
    }
    case "clear":
      return clearValue(target);
    case "offset":
      if (before === undefined) return before;
      return parseValue(d, target, String(Number(before) + Number(value)));
    case "paste": {
      if (target.type === "text" && value === before) return before;
      if (!value.trim()) {
        if (before === undefined || before === "") return before;
        if (!input.allowBlank) throw Error("空白会清除原值，请补填或允许清空");
        return clearValue(target);
      }
      return parseValue(d, target, value, input.referenceIds);
    }
    case "set":
      return parseValue(d, target, value, true);
  }
}

export function previewBatch(
  d: Definition,
  t: Table,
  rows: Row[],
  target: Target,
  input: Instruction,
): { entries: Revision[]; problem?: string; hint?: string } {
  const entries: Revision[] = [];
  try {
    if (new Set(t.rows.map((r) => r.id)).size !== t.rows.length)
      throw Error("记录编号重复，请先修复数据表。");
    if (!methods(target).includes(input.method))
      throw Error("此列不支持这个操作");
    const { method, find, value } = input;
    if (method === "replace" && !find)
      return { entries, hint: "输入要查找的文字，预览每条记录的变化。" };
    if (method === "paste" && !value.trim())
      return { entries, hint: "从表格粘贴两列，或带入本列后编辑。" };
    if ((method === "offset" || method === "set") && !value.trim())
      return { entries, hint: "填入新值后可以核对修改前后的差异。" };
    if (method === "set") parseValue(d, target, value, true);
    if (method === "offset" && !Number.isSafeInteger(Number(value)))
      throw Error("请填写有效的增减整数");
    if (method === "offset" && !/^[+-]?\d+$/.test(value.trim()))
      throw Error("请填写要增加或减少的整数");
    const data = method === "paste" ? pairs(t, rows, target, input) : undefined;
    for (const row of rows) {
      const cell = data?.get(row.id);
      if (row.archived || (data && !cell)) continue;
      const before = current(row, target);
      const entry = { row, before, line: cell?.line };
      try {
        const after = calculate(d, target, input, before, cell?.value ?? value);
        entries.push({ ...entry, after });
      } catch (e) {
        entries.push({ ...entry, problem: (e as Error).message });
      }
    }
    return { entries };
  } catch (e) {
    return { entries: [], problem: (e as Error).message };
  }
}

// Prepare every write before touching the cloned project. Keep all stable IDs,
// row positions and unrelated values unchanged, even if paste order differs.
export function applyBatch(t: Table, target: Target, entries: Revision[]) {
  const byId = new Map(t.rows.map((r) => [r.id, r]));
  const writes = entries.map(({ row, before, after, problem }) => {
    const r = byId.get(row.id);
    if (problem || !r || r.archived || current(r, target) !== before)
      throw Error("记录已有变化，请重新核对。");
    return { r, after };
  });
  for (const { r, after } of writes) {
    if (target.key === "column") writeCell(r, target.column, after);
    else if (target.key === "base") r.base = after as number;
    else r[target.key] = after as string;
  }
}
