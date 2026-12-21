import type { Definition } from "../contracts";
import {
  numericRows,
  selection,
  sourceTable,
  type Table,
  type Row,
  type Column,
} from "../data";
import { poolRules, rollRules } from "../mechanics";
import { results, rollTargets, faceFor } from "../dicePair";
import { uid } from "./project";
import { cardUses } from "./cardDesign";

export function newTable(
  d: Definition,
  name: string,
  kind: Table["kind"] = "records",
  id = uid("table"),
) {
  const tables = d.tables.collections!;
  const base = name.trim() || "新数据表";
  let label = base;
  for (let i = 2; tables.some((t) => t.name === label); i++)
    label = base.slice(0, 490) + " " + i;
  const table: Table = { id, name: label, kind, columns: [], rows: [] };
  tables.push(table);
  return table;
}
export function addRecord(table: Table, name: string) {
  const row: Row = {
    id: uid("record"),
    name: name.trim() || "新记录 " + (table.rows.length + 1),
    description: "",
    ...(table.kind === "numbers" ? { base: 0 } : {}),
  };
  table.rows.push(row);
  return row;
}
export function canAdd(d: Definition, t?: Table, count = 1) {
  const tables = d.tables.collections ?? [];
  return (
    (t ? t.rows.length + count <= 500 : tables.length < 120) &&
    tables.reduce((n, x) => n + x.rows.length, 0) + count <= 5000 &&
    (t?.kind !== "numbers" || numericRows(d).length + count <= 500)
  );
}
export function quickOption(d: Definition, field: string, name: string) {
  const f = selection(d, field)!;
  const table = sourceTable(d, field) ?? newTable(d, f.label);
  f.table = table.id;
  return addRecord(table, name);
}
export function optionUses(d: Definition, id: string) {
  return [
    ...(selection(d, id)?.lookup ? ["掷骰查表"] : []),
    ...(selection(d, id)?.deck ? ["无放回抽取"] : []),
    ...(selection(d, id)?.groupBy ? ["联动与名额"] : []),
    ...(selection(d, id)?.exclusive ? ["互斥组"] : []),
    ...(selection(d, id)?.prerequisites ? ["前置条件"] : []),
    ...(selection(d, id)?.thresholds ? ["数值门槛"] : []),
    ...d.rules.effects.filter((e) => e.field === id).map(() => "选项加值"),
    ...(d.rules.modifiers ?? [])
      .filter((m) => m.selected?.field === id)
      .map((m) => "条件 · " + m.label),
    ...d.pdf.bindings
      .filter((b) => b.source === id && (b.type === "checkbox" || b.column))
      .map((b) => "PDF · " + b.field),
  ];
}
export function bindTable(d: Definition, field: string, table: string) {
  const f = selection(d, field)!;
  if (f.table === table) return;
  if (cardUses(d, { kind: "choice", id: field }).length) return;
  delete f.lookup;
  delete f.deck;
  delete f.groupBy;
  delete f.exclusive;
  delete f.prerequisites;
  delete f.thresholds;
  if (table) f.table = table;
  else delete f.table;
  // Text bindings to the field name remain valid across table switches.
  d.rules.effects = d.rules.effects.filter((e) => e.field !== field);
  if (d.rules.modifiers)
    d.rules.modifiers = d.rules.modifiers.filter(
      (m) => m.selected?.field !== field,
    );
  d.pdf.bindings = d.pdf.bindings.filter(
    (b) => b.source !== field || (b.type === "text" && !b.column),
  );
}
export function tableUses(d: Definition, table: Table) {
  const fields = d.model.fields
    .filter((f) => f.type === "choice" && f.table === table.id)
    .map((f) => "选择字段 · " + f.label);
  const refs = d.tables.collections!.flatMap((t) =>
    t.columns
      .filter((c) => c.table === table.id && t.id !== table.id)
      .map((c) => t.name + " · " + c.label),
  );
  const pools = poolRules(d.rules)
    .filter((p) => p.table === table.id)
    .map((p) => "点数池 · " + p.label);
  return [
    ...fields,
    ...refs,
    ...pools,
    ...cardUses(d, { kind: "table", id: table.id }),
  ];
}
export function rowUses(d: Definition, table: Table, row: Row) {
  const uses: string[] = [];
  const match = (field: string | undefined) =>
    field && selection(d, field)?.table === table.id;
  const numeric = table.kind === "numbers";
  const id = row.id;
  for (const field of d.model.fields) {
    if (field.type === "choice" && field.prerequisites) {
      for (const [i, r] of field.prerequisites.entries()) {
        if (
          (field.table === table.id && r.rows.includes(id)) ||
          (r.table === table.id && r.options.includes(id))
        )
          uses.push("前置条件 · " + field.label + " / 第 " + (i + 1) + " 条");
      }
    }
    if (field.type === "choice" && field.table === table.id) {
      const map = field.lookup;
      if (map?.mode === "compare" && results.some((key) => map[key] === id))
        uses.push("双骰比较 · " + field.label);
      if (field.thresholds?.some((rule) => rule.rows.includes(id)))
        uses.push("数值门槛 · " + field.label);
      const set = field.exclusive?.find((group) => group.rows.includes(id));
      if (set) uses.push("互斥组 · " + field.label + " / " + set.label);
    }
    if (
      field.type === "choice" &&
      field.groupBy?.limits?.some((item) => item.category === id) &&
      sourceTable(d, field.id)?.columns.some(
        (c) => c.id === field.groupBy!.column && c.table === table.id,
      )
    )
      uses.push("分类名额 · " + field.label);
  }
  uses.push(...cardUses(d, { kind: "option", table: table.id, id }));
  if (numeric) uses.push(...cardUses(d, { kind: "record", id }));
  for (const t of d.tables.collections!)
    for (const c of t.columns) {
      if (c.table !== table.id) continue;
      for (const r of t.rows)
        if (r.values?.[c.id] === id)
          uses.push(t.name + " · " + r.name + " / " + c.label);
    }
  for (const e of d.rules.effects)
    if ((numeric && e.target === id) || (match(e.field) && e.source === id))
      uses.push("选项加值");
  for (const m of d.rules.modifiers ?? [])
    if (
      (numeric && (m.target === id || m.sourceRecord === id)) ||
      (match(m.selected?.field) && m.selected?.row === id)
    )
      uses.push("条件 · " + m.label);
  for (const b of d.pdf.bindings)
    if (
      (numeric && b.source === id) ||
      (b.type === "checkbox" && match(b.source) && b.equals === id)
    )
      uses.push("PDF · " + b.field);
  if (numeric) {
    for (const r of rollRules(d.rules))
      if (rollTargets(r).includes(id)) {
        const key = faceFor(r, id);
        uses.push(
          "掷骰 · " +
            d.model.fields.find((f) => f.id === r.target)?.label +
            (key ? " / " + r.pair![key].label : ""),
        );
      }
    for (const p of poolRules(d.rules))
      if (p.targets?.some((t) => t.skill === id))
        uses.push("点数池 · " + p.label);
  }
  return uses;
}
export function columnUses(d: Definition, table: Table, column: Column) {
  return d.pdf.bindings.filter(
    (b) =>
      b.type === "text" &&
      b.column === column.id &&
      selection(d, b.source)?.table === table.id,
  );
}

// Convert only an editor copy. Installed MODs and saves keep their locked bytes.
// Group labels come from the old MOD's own fields. Record IDs never change.
export function upgradeTables(d: Definition) {
  if (d.tables.collections) return;
  const { rules: r, model, tables } = d;
  const originalGroups = new Map(
    tables.choices.map((c) => [c.id, c.group ?? r.choice]),
  );
  tables.collections = [];
  if (model.fields[0]?.type === "text") model.nameField = model.fields[0].id;
  if (selection(d, r.choice)) model.subtitleField = r.choice;
  if (tables.skills.length)
    newTable(d, "数值", "numbers", "legacy.numbers").rows = tables.skills;
  const grouped = new Map<string, Table>();
  for (const f of model.fields)
    if (f.type === "choice") {
      const t = newTable(d, f.label, "records", "legacy.group" + grouped.size);
      grouped.set(f.id, t);
      f.table = t.id;
    }
  for (const { group, ...row } of tables.choices) {
    const id = group ?? r.choice;
    if (!grouped.has(id))
      grouped.set(
        id,
        newTable(d, "选项", "records", "legacy.group" + grouped.size),
      );
    grouped.get(id)!.rows.push(row);
  }
  for (const e of r.effects) e.field = originalGroups.get(e.source) ?? r.choice;
  for (const m of r.modifiers ?? [])
    if (m.identity) {
      m.selected = {
        field: originalGroups.get(m.identity) ?? r.choice,
        row: m.identity,
      };
      delete m.identity;
    }
  if (!model.fields.some((f) => f.type === "roll")) r.inactiveRoll = true;
  if (
    !r.pool.budget &&
    !r.pool.targets &&
    !r.extraPools?.length &&
    !d.pages.some((p) => p.components.some((c) => c.type === "pool")) &&
    !r.modifiers?.some((m) => m.pool === r.pool.id)
  )
    r.inactivePool = true;
  tables.skills = [];
  tables.choices = [];
  d.manifest.specVersion = "0.2.4";
}
export function readRows(d: Definition, table: Table, raw: string) {
  const rows: Row[] = [];
  const numbers = table.kind === "numbers";
  for (const [index, line] of raw.replaceAll("\r", "").split("\n").entries()) {
    if (!line.trim()) continue;
    function fail(reason: string): never {
      throw Error("第 " + (index + 1) + " 行 · " + reason);
    }
    const cells = line.split("\t").map((v) => v.trim());
    const name = cells.shift()!;
    if (!name || name.length > 500) fail("名称需为 1 至 500 字");
    const base = numbers ? (cells.shift() ?? "") : "";
    if (base && (!/^\d+$/.test(base) || Number(base) > 10000))
      fail("基础值需为 0 至 10000 的整数");
    const description = cells.shift() ?? "";
    if (description.length > 2000) fail("说明超过 2000 字");
    if (cells.length > table.columns.length) fail("列数超出表结构");
    const row: Row = {
      id: uid("record"),
      name,
      description,
      ...(numbers ? { base: Number(base) } : {}),
    };
    cells.forEach((text, i) => {
      if (!text) return;
      const c = table.columns[i];
      let value: string | number | boolean = text;
      if (c.type === "boolean") {
        if (!/^(是|否|1|0|true|false)$/i.test(text))
          fail(c.label + " 请填是或否");
        value = /^(是|1|true)$/i.test(text);
      }
      if (c.type === "integer") {
        if (!/^-?\d+$/.test(text) || Math.abs(Number(text)) > 1000000)
          fail(c.label + " 需为 ±1000000 以内的整数");
        value = Number(text);
      }
      if (c.type === "reference") {
        const options =
          d.tables.collections
            ?.find((t) => t.id === c.table)
            ?.rows.filter(
              (r) => !r.archived && (r.id === text || r.name === text),
            ) ?? [];
        if (options.length !== 1) fail(c.label + " 找不到唯一的关联记录");
        value = options[0].id;
      }
      if (text.length > 2000) fail(c.label + " 超过 2000 字");
      (row.values ??= {})[c.id] = value;
    });
    rows.push(row);
    if (rows.length > 500) fail("每张表最多 500 条记录");
  }
  if (!canAdd(d, table, rows.length))
    throw Error("导入后会超出记录上限，请减少行数或新建表。");
  return rows;
}
