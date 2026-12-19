import type { Definition } from "../contracts";
import { numericRows } from "../data";
import { modifierPlan } from "../derivation";
import { compileModifier, type Modifier } from "../formula";
import { simpleFormula } from "./conditions";
import { requireSpec, uid } from "./project";
import { addRecord, canAdd, newTable } from "./records";

export type Conversion = {
  table: string;
  rows: string[];
  name: string;
  suffix: string;
  baseline: string;
  every: string;
  rate: string;
};

export function conversionPreview(d: Definition, draft: Conversion) {
  const tables = d.tables.collections;
  const name = draft.name.trim();
  const suffix = draft.suffix.trim();
  if (!tables?.some((t) => t.id === draft.table && t.kind === "numbers"))
    throw Error("请选择来源数值表");
  if (!name || name.length > 100)
    throw Error("请填写新数值表名称，最多 100 个字符");
  if (tables.some((t) => t.name.trim() === name))
    throw Error("表名已存在，请换一个名称");
  const picked = new Set(draft.rows);
  if (!picked.size) throw Error("请至少选择一个来源项");
  const rows = numericRows(d, draft.table).filter((r) => picked.has(r.id));
  if (rows.length !== draft.rows.length)
    throw Error("来源项重复、已归档或不在所选表内");
  const room = 120 - (d.rules.modifiers?.length ?? 0);
  if (rows.length > room)
    throw Error("还可生成 " + room + " 条条件加值，请减少选择");
  if (
    !canAdd(d, undefined, rows.length) ||
    numericRows(d).length + rows.length > 500
  )
    throw Error("生成后将超过 120 张表、500 个数值项或 5000 条记录的上限");
  const formula = simpleFormula({
    join: "and",
    clauses: [],
    amount: {
      type: "steps",
      metric: "source",
      baseline: draft.baseline,
      every: draft.every,
      rate: draft.rate,
    },
  });
  const calculate = compileModifier(
    { id: "preview", label: name, target: "result", ...formula },
    Math.max(...rows.map((r) => r.base)),
  );
  const items = rows.map((row) => {
    const label = row.name.trim() + suffix;
    if (!row.name.trim() || label.length > 500)
      throw Error("请检查来源名称，加上后缀后应为 1 至 500 个字符");
    const sample = calculate({
      source: row.base,
      base: 0,
      bonus: 0,
      spent: 0,
      paid: 0,
      remaining: 0,
      roll: 0,
    });
    return { id: row.id, label, sample };
  });
  return { name, formula, items };
}

// Build on copies so a failed dependency check cannot leave partial rows,
// a bumped version or an undo entry. IDs are allocated only on confirmation.
export function createConversions(d: Definition, draft: Conversion) {
  const { name, formula, items } = conversionPreview(d, draft);
  const copy = {
    ...d,
    tables: { ...d.tables, collections: [...d.tables.collections!] },
  };
  const table = newTable(copy, name, "numbers");
  table.noAllocation = true;
  const rules: Modifier[] = items.map((item) => ({
    id: uid("modifier"),
    label: item.label,
    target: addRecord(table, item.label).id,
    sourceRecord: item.id,
    ...formula,
  }));
  const modifiers = [...(d.rules.modifiers ?? []), ...rules];
  modifierPlan({ ...copy, rules: { ...d.rules, modifiers } });
  requireSpec(d, "0.2.6");
  d.tables.collections = copy.tables.collections;
  d.rules.modifiers = modifiers;
  return rules[0].id;
}
