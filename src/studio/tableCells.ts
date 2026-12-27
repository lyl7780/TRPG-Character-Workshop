import type { Definition } from "../contracts";
import type { Row, Column } from "../data";

export type Cell = string | number | boolean;

export function rowText(field: "name" | "description", text: string) {
  if (field === "name" && (!text.trim() || text.length > 500))
    throw Error("名称需为 1 至 500 字");
  if (field === "description" && text.length > 2000)
    throw Error("说明超过 2000 字");
  return text;
}
export function baseNumber(text: string) {
  if (!/^\d+$/.test(text) || Number(text) > 10000)
    throw Error("基础值需为 0 至 10000 的整数");
  return Number(text);
}

export function columnCell(
  d: Definition,
  c: Column,
  text: string,
  byId = false,
): Cell {
  if (text.length > 2000) throw Error(c.label + " 超过 2000 字");
  if (c.type === "boolean") {
    if (!/^(是|否|1|0|true|false)$/i.test(text))
      throw Error(c.label + " 请填是或否");
    return /^(是|1|true)$/i.test(text);
  }
  if (c.type === "integer") {
    if (!/^-?\d+$/.test(text) || Math.abs(Number(text)) > 1000000)
      throw Error(c.label + " 需为 ±1000000 以内的整数");
    return Number(text);
  }
  if (c.type === "reference") {
    const matches =
      d.tables.collections
        ?.find((t) => t.id === c.table)
        ?.rows.filter(
          (r) => !r.archived && (r.id === text || (!byId && r.name === text)),
        ) ?? [];
    if (matches.length !== 1) throw Error(c.label + " 找不到唯一的关联记录");
    return matches[0].id;
  }
  return text;
}

export function writeCell(row: Row, c: Column, value?: Cell) {
  if (value === undefined || value === "") {
    if (row.values) delete row.values[c.id];
  } else (row.values ??= {})[c.id] = value;
}

// One quoted field may span several physical lines in spreadsheet clipboard data.
// Keep trailing empty cells and the first physical line for useful error messages.
export function* clipboardRows(raw: string, maxColumns = 2) {
  if (raw.length > 3000000) throw Error("粘贴内容过长，请分批处理。");
  const source = raw.replace(/\r\n?/g, "\n");
  let cells: string[] = [],
    start = 0,
    line = 1,
    first = 1;
  let quoted = false,
    end = -1;
  for (let i = 0; i <= source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') i++;
        else {
          end = i;
          quoted = false;
        }
      } else if (ch === "\n") line++;
      else if (ch === undefined)
        throw Error("第 " + first + " 行 · 引号没有闭合");
      continue;
    }
    if (ch === '"' && i === start) {
      quoted = true;
      continue;
    }
    if (ch !== "\n" && ch !== "\t" && ch !== undefined) {
      if (end !== -1) throw Error("第 " + first + " 行 · 引号后需换列或换行");
      continue;
    }
    if (cells.length >= maxColumns)
      throw Error(
        "第 " +
          first +
          " 行 · " +
          (maxColumns === 2 ? "请粘贴两列" : "列数超出表结构"),
      );
    cells.push(
      end === -1
        ? source.slice(start, i)
        : source.slice(start + 1, end).replaceAll('""', '"'),
    );
    end = -1;
    start = i + 1;
    if (ch === "\t") continue;
    if (cells.length > 1 || cells[0].trim()) yield { line: first, cells };
    first = ++line;
    cells = [];
  }
}
