import { supports, type Definition } from "./contracts";

export type Table = NonNullable<Definition["tables"]["collections"]>[number];
export type Row = Table["rows"][number];
export type Column = Table["columns"][number];
export type Field = Definition["model"]["fields"][number];
export type Selection = Extract<Field, { type: "choice" }>;
export type Picks = {
  inputs: Record<string, string>;
  picks?: Record<string, string[]>;
};

export const minimumPicks = (f: Selection) =>
  f.required ? (f.minSelections ?? 1) : 0;
export function selectionIssue(d: Definition, f: Selection) {
  const size = optionsFor(d, f.id).length;
  if (!size && !(f.deck && sourceTable(d, f.id) && f.deck.empty === "stop"))
    return "请为「" + f.label + "」选择数据表并添加可用记录";
  if (f.deck) return "";
  const min = minimumPicks(f);
  if ((f.minSelections && !f.required) || min > (f.maxSelections ?? 1))
    return "「" + f.label + "」的选择上下限与必填设置不一致";
  return min > size
    ? "「" +
        f.label +
        "」至少需要 " +
        min +
        " 条可用记录，当前只有 " +
        size +
        " 条"
    : "";
}
export function selection(d: Definition, id: string) {
  return d.model.fields.find(
    (f): f is Selection => f.type === "choice" && f.id === id,
  );
}
export function sourceTable(d: Definition, id: string) {
  const table = selection(d, id)?.table;
  return d.tables.collections?.find((t) => t.id === table);
}
export function optionsFor(d: Definition, id: string): Row[] {
  if (!d.tables.collections)
    return d.tables.choices.filter((c) => (c.group ?? d.rules.choice) === id);
  return sourceTable(d, id)?.rows.filter((r) => !r.archived) ?? [];
}
export function numericRows(
  d: Definition,
  table?: string,
  scope: "all" | "allocation" = "all",
) {
  if (!d.tables.collections) return d.tables.skills;
  return d.tables.collections.flatMap((t) =>
    t.kind === "numbers" &&
    (scope === "all" || !t.noAllocation) &&
    (!table || t.id === table)
      ? t.rows
          .filter((r) => !r.archived)
          .map(({ id, name, base, description }) => ({
            id,
            name,
            base: base!,
            description,
          }))
      : [],
  );
}
export function numericLabel(d: Definition, id: string) {
  const tables =
    d.tables.collections?.filter((t) => t.kind === "numbers") ?? [];
  const table = tables.find((t) => t.rows.some((r) => r.id === id));
  const row = (table?.rows ?? d.tables.skills).find((r) => r.id === id);
  return (
    (table && tables.length > 1 ? table.name + " · " : "") + (row?.name ?? id)
  );
}
// The separator cannot occur in a validated ID. Compound keys are for UI
// controls only. Saved references keep the field and record as distinct IDs.
export const optionKey = (field: string, row: string) => field + ":" + row;
export function optionEntries(d: Definition) {
  return d.model.fields.flatMap((f) =>
    f.type === "choice"
      ? optionsFor(d, f.id).map((row) => ({
          field: f.id,
          row: row.id,
          key: optionKey(f.id, row.id),
          label: f.label + " · " + row.name,
          name: row.name,
          group: f.label,
        }))
      : [],
  );
}
export function selectedIds(d: Picks, field: string) {
  if (d.picks && Object.hasOwn(d.picks, field)) return d.picks[field];
  return Object.hasOwn(d.inputs, field) ? [d.inputs[field]] : [];
}
// Pre-0.2.4 packages used globally unique option IDs. Only the adapter
// interprets that convention. New rule conditions always include a field.
type Modifier = NonNullable<Definition["rules"]["modifiers"]>[number];
export function conditionKey(rule: Modifier) {
  return rule.selected
    ? optionKey(rule.selected.field, rule.selected.row)
    : rule.identity;
}
export function selectionKeys(def: Definition, d: Picks) {
  const keys = new Set<string>();
  for (const f of def.model.fields)
    if (f.type === "choice") {
      for (const row of selectedIds(d, f.id))
        keys.add(def.tables.collections ? optionKey(f.id, row) : row);
    }
  return keys;
}
export function selectedValue(def: Definition, d: Picks, id: string) {
  return selectedIds(d, id).length ? selectedText(def, d, id) : undefined;
}
export function legacyOption(d: Definition, id: string) {
  return d.tables.collections
    ? undefined
    : d.tables.choices.find((r) => r.id === id);
}
export function isSelected(d: Picks, field: string, row: string) {
  return selectedIds(d, field).includes(row);
}
export function cellText(d: Definition, row: Row, column: Column) {
  const value = row.values?.[column.id];
  if (value === undefined) return "";
  if (column.type === "reference")
    return (
      d.tables.collections
        ?.find((t) => t.id === column.table)
        ?.rows.find((r) => r.id === value)?.name ?? ""
    );
  return typeof value === "boolean" ? (value ? "是" : "否") : String(value);
}
export function selectedText(
  d: Definition,
  state: Picks,
  field: string,
  columnId?: string,
) {
  const table = sourceTable(d, field);
  const column = table?.columns.find((c) => c.id === columnId);
  const rows = optionsFor(d, field);
  return selectedIds(state, field)
    .map((id) => rows.find((r) => r.id === id))
    .map((r) => (r ? (column ? cellText(d, r, column) : r.name) : ""))
    .filter(Boolean)
    .join("、");
}
export function titleField(d: Definition) {
  return d.tables.collections
    ? d.model.fields.find((f) => f.id === d.model.nameField)
    : d.model.fields[0];
}
export function subtitleField(d: Definition) {
  return d.tables.collections ? d.model.subtitleField : d.rules.choice;
}
export function characterName(snapshot: {
  displayName?: string;
  fields: { value?: string | number }[];
}) {
  return String(
    (snapshot.displayName ?? snapshot.fields[0]?.value) || "未命名角色",
  );
}

// Shape is checked by AJV. Check links and cell types separately so Studio
// can point to a specific table, record and column.
export type DataProblem = {
  message: string;
  table?: string;
  row?: string;
  column?: string;
};
export function openTables(d: Definition) {
  return d.tables.collections?.filter((t) => t.extensions) ?? [];
}
export function allowsExtensions(d: Definition) {
  return supports(d.manifest.specVersion, "0.2.26") || !openTables(d).length;
}
export function readerAllowed(d: Definition) {
  return (
    supports(d.manifest.specVersion, "0.2.28") ||
    !d.tables.collections?.some((t) => t.reader)
  );
}
export function chapterName(t: Table) {
  return (
    t.reader?.section?.trim() || (t.kind === "numbers" ? "数值表" : "资料表")
  );
}
export function dataIssue(d: Definition): string {
  return dataProblem(d)?.message ?? "";
}
export function dataProblem(d: Definition): DataProblem | undefined {
  const tables = d.tables.collections;
  if (!tables) return;
  const seen = new Set<string>();
  const numbers = new Set<string>(d.model.fields.map((f) => f.id));
  const names = new Set<string>();
  const index = new Map(
    tables.map((t) => [t.id, new Map(t.rows.map((r) => [r.id, r]))]),
  );
  let count = 0,
    numericCount = 0;
  for (const table of tables) {
    const prefix = "数据表「" + (table.name || table.id) + "」";
    const problem = (message: string, row?: string, column?: string) => ({
      message,
      table: table.id,
      row,
      column,
    });
    if (seen.has(table.id) || names.has(table.name.trim()))
      return problem(prefix + "的名称或标识重复");
    seen.add(table.id);
    names.add(table.name.trim());
    if (!table.name.trim()) return problem("请填写数据表名称");
    if (table.reader) {
      if (!supports(d.manifest.specVersion, "0.2.28"))
        return problem(prefix + "的资料目录设置需要规约 0.2.28");
      if (table.reader.section !== undefined && !table.reader.section.trim())
        return problem(prefix + "的资料分组不能只有空格");
      if (!table.reader.hidden && !table.reader.section)
        return problem(prefix + "的资料目录设置为空");
    }
    if (table.extensions) {
      if (!supports(d.manifest.specVersion, "0.2.26"))
        return problem("开放数据表扩展需要规约 0.2.26");
      if (!Object.keys(table.extensions).length)
        return problem(prefix + "没有开放任何扩展项");
      if (table.extensions.base && table.kind !== "numbers")
        return problem(prefix + "没有可开放的基础值");
      const ids = table.extensions.columns ?? [];
      if (
        ids.length !== new Set(ids).size ||
        ids.some((id) => !table.columns.some((c) => c.id === id))
      )
        return problem(prefix + "开放了重复或已移除的列");
    }
    if (table.noAllocation && table.kind !== "numbers")
      return problem(prefix + "是资料表，不能设置点数分配");
    count += table.rows.length;
    if (count > 5000) return problem("每个规则包最多可保存 5000 条记录");
    if (index.get(table.id)!.size !== table.rows.length)
      return problem(prefix + "的记录标识重复");
    const columns = new Map(table.columns.map((c) => [c.id, c]));
    const labels = new Set<string>();
    if (columns.size !== table.columns.length)
      return problem(prefix + "的列标识重复");
    for (const c of table.columns) {
      if (!c.label.trim() || labels.has(c.label.trim()))
        return problem(prefix + "的列名缺失或重复", undefined, c.id);
      labels.add(c.label.trim());
      if (
        c.type === "reference"
          ? !c.table || !index.has(c.table)
          : c.table !== undefined
      )
        return problem(
          prefix + "的「" + c.label + "」需要有效的关联表",
          undefined,
          c.id,
        );
    }
    for (const [i, r] of table.rows.entries()) {
      const location = prefix + " · " + (r.name || r.id);
      if (!r.name.trim())
        return problem(
          prefix + "中有未命名的记录（第 " + (i + 1) + " 条）",
          r.id,
        );
      if (table.kind === "numbers") {
        if (numbers.has(r.id) || r.base === undefined)
          return problem(location + " 的数值标识重复或缺少基础值", r.id);
        numbers.add(r.id);
        if (!r.archived && ++numericCount > 500)
          return problem("每个规则包最多可使用 500 个数值项", r.id);
      } else if (r.base !== undefined)
        return problem(location + " 不支持基础值", r.id);
      for (const [id, value] of Object.entries(r.values ?? {})) {
        const c = columns.get(id);
        if (!c) return problem(location + " 使用了不存在的列", r.id);
        if (c.type === "reference") {
          const target =
            typeof value === "string" && index.get(c.table!)?.get(value);
          if (!target || (!r.archived && target.archived))
            return problem(location + " 的「" + c.label + "」关联已失效", r.id);
        } else if (
          c.type === "integer"
            ? !Number.isInteger(value)
            : typeof value !== (c.type === "text" ? "string" : "boolean")
        )
          return problem(location + " 的「" + c.label + "」类型不匹配", r.id);
      }
    }
  }
}
