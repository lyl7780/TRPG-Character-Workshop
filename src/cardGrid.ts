import type {
  CardLayout,
  CardSection,
  Definition,
  GridColumn,
  NumberGrid,
} from "./contracts";
import { maxGridColumns } from "./contracts";
import { cellText, type Table } from "./data";
import type { Draft } from "./engine";
import { poolRules } from "./mechanics";
import { paidFrom, account } from "./settlement";
import { activePools, visibleDraft } from "./sourceReport";

export type GridCell = { text: string; number?: number };
export type GridView = { heads: string[]; cells: GridCell[][] };
const standard = {
  total: "最终值",
  base: "基础值",
  adjustment: "修正",
  invested: "投入",
  growth: "成长",
  description: "说明",
} as const;
export const gridKey = (column: GridColumn) =>
  column.kind +
  ("column" in column
    ? ":" + column.column
    : "pool" in column
      ? ":" + column.pool
      : "");
export function gridSource(d: Definition, s: CardSection) {
  const item = s.items[0];
  return s.items.length === 1 && item?.kind === "table"
    ? d.tables.collections?.find(
        (t) => t.id === item.source && t.kind === "numbers",
      )
    : undefined;
}
export function availableColumns(d: Definition, table: Table) {
  const result: Array<{ column: GridColumn; title: string; group: string }> =
    [];
  for (const kind of Object.keys(standard) as Array<keyof typeof standard>)
    result.push({ column: { kind }, title: standard[kind], group: "角色数值" });
  for (const c of table.columns)
    if (c.shown !== false)
      result.push({
        column: { kind: "property", column: c.id },
        title: c.label,
        group: "数据表列",
      });
  for (const pool of poolRules(d.rules)) {
    for (const kind of ["allocation", "cost"] as const)
      result.push({
        column: { kind, pool: pool.id },
        title: pool.label + (kind === "cost" ? " · 花费" : " · 投入"),
        group: "点数池",
      });
  }
  return result;
}
export function defaultGrid(details = false): NumberGrid {
  const columns: GridColumn[] = [
    { kind: "base" },
    { kind: "adjustment" },
    { kind: "invested" },
    { kind: "growth" },
    { kind: "total" },
  ];
  if (details) columns.push({ kind: "description" });
  return { columns, pageSize: 10 };
}
export const gridTitle = (d: Definition, table: Table, g: NumberGrid) => {
  const available = new Map(
    availableColumns(d, table).map(({ column, title }) => [
      gridKey(column),
      title,
    ]),
  );
  return [
    g.nameLabel?.trim() || "名称",
    ...g.columns.map(
      (c) => c.label?.trim() || available.get(gridKey(c)) || "来源失效",
    ),
  ];
};
export const hasGrid = (sheet?: CardLayout) =>
  !!sheet?.sections.some((s) => s.layout === "table" || s.grid);
export function gridProblem(d: Definition, s: CardSection) {
  const grid = s.grid;
  if (s.layout !== "table")
    return grid ? "表格设置只能用于表格分组" : undefined;
  if (!grid) return "缺少表格列设置";
  const table = gridSource(d, s);
  if (!table || !table.rows.some((r) => !r.archived))
    return "需要一张有可用记录的数值表";
  if (s.details) return "请用表格的说明列展示记录说明";
  if (grid.columns.length > maxGridColumns || !grid.columns.length)
    return "除名称外可设置 1 至 " + maxGridColumns + " 列";
  if (!grid.columns.some((c) => c.kind === "total")) return "请保留最终值列";
  const seen = new Set<string>(),
    available = new Set(
      availableColumns(d, table).map((v) => gridKey(v.column)),
    );
  for (const [i, c] of grid.columns.entries()) {
    const k = gridKey(c);
    if (!available.has(k))
      return "第 " + (i + 2) + " 列的来源已失效或未公开展示";
    if (seen.has(k)) return "同一来源只能添加一列";
    if (c.label !== undefined && !c.label.trim())
      return "请填写列名或清空以恢复默认名称";
    seen.add(k);
  }
  if (grid.nameLabel !== undefined && !grid.nameLabel.trim())
    return "名称列标题不能为空白";
  const titles = gridTitle(d, table, grid).map((l) =>
    l.normalize("NFKC").trim().toLowerCase(),
  );
  if (new Set(titles).size !== titles.length)
    return "列名重复，请给其中一列另取名称";
}
export function gridIssue(d: Definition) {
  const sections = d.model.sheet?.sections ?? [];
  for (const [index, s] of sections.entries()) {
    const msg = gridProblem(d, s);
    if (msg)
      return {
        index,
        id: s.id,
        message:
          "成卡表格「" +
          (s.title || "第 " + (index + 1) + " 组") +
          "」 · " +
          msg,
      };
  }
}
export function referencesGridColumn(
  d: Definition,
  table: string,
  column: string,
) {
  return (d.model.sheet?.sections ?? []).flatMap((s) =>
    gridSource(d, s)?.id === table &&
    s.grid?.columns.some((c) => c.kind === "property" && c.column === column)
      ? [s.title || "未命名分组"]
      : [],
  );
}
const dash = (): GridCell => ({ text: "—" });
const numeric = (number: number, signed = false): GridCell => ({
  number,
  text: (signed && number > 0 ? "+" : "") + number,
});
// Use the accepted character snapshot. Rolled and conditional adjustments can
// depend on other rows, and the ledger may contain purchases on inactive paths.
export function buildGrid(
  d: Definition,
  section: CardSection,
  values: Array<{ record?: string }>,
  draft?: Draft,
): GridView | undefined {
  if (section.layout !== "table" || !section.grid) return;
  const table = gridSource(d, section),
    grid = section.grid,
    entry = section.items[0];
  if (!table || entry?.kind !== "table") return;
  const heads = gridTitle(d, table, grid);
  const rows = new Map(
    table.rows.filter((r) => !r.archived).map((r) => [r.id, r]),
  );
  const cols = new Map(
    table.columns.filter((c) => c.shown !== false).map((c) => [c.id, c]),
  );
  const snapshot = new Map(draft?.snapshot.skills.map((s) => [s.id, s]));
  const current = draft && visibleDraft(d, draft);
  const pools = new Map(
    (draft ? activePools(d, draft) : poolRules(d.rules)).map((p) => [p.id, p]),
  );
  const paused = new Set(draft?.snapshot.suspended);
  const cells = values.map((v) => {
    const row = v.record ? rows.get(v.record) : undefined;
    const skill = snapshot.get(v.record ?? "");
    return grid.columns.map((c): GridCell => {
      if (!row) return dash();
      if (c.kind === "property") {
        const col = cols.get(c.column);
        if (!col) return dash();
        const value = row.values?.[col.id];
        if (typeof value === "number") return numeric(value);
        return { text: cellText(d, row, col) || "—" };
      }
      if (c.kind === "description") return { text: row.description || "—" };
      if (c.kind === "base") return numeric(skill?.base ?? row.base ?? 0);
      if (draft && !skill) return dash();
      switch (c.kind) {
        case "total":
          return numeric(skill?.total ?? row.base ?? 0, entry.signed);
        case "adjustment":
          return numeric(
            skill?.sources.reduce((n, x) => n + x.add, 0) ?? 0,
            true,
          );
        case "invested":
          return numeric(skill?.spent ?? 0);
        case "growth":
          return numeric(skill?.growth ?? 0, true);
        case "cost":
        case "allocation": {
          const pool = pools.get(c.pool);
          if (!pool) return dash();
          if (!current) return numeric(0);
          return numeric(
            c.kind === "allocation"
              ? (account(d.rules, current, pool.id)[row.id] ?? 0)
              : paidFrom(d.rules, current, pool, row.id, paused),
          );
        }
      }
    });
  });
  return { heads, cells };
}
export const normalized = (text: string) =>
  text.normalize("NFKC").trim().toLowerCase();
export function gridRows(
  labels: string[],
  view: GridView,
  query: string,
  sort?: { by: number; descending: boolean },
) {
  const terms = normalized(query).split(/\s+/).filter(Boolean);
  const rows = labels.map((label, index) => ({
    label,
    index,
    cells: view.cells[index] ?? [],
  }));
  const shown = terms.length
    ? rows.filter((r) => {
        const text = normalized(
          [r.label, ...r.cells.map((c) => c.text)].join(" "),
        );
        return terms.every((t) => text.includes(t));
      })
    : rows;
  if (!sort) return shown;
  const collate = new Intl.Collator("zh-CN", {
    numeric: true,
    sensitivity: "base",
  });
  const get = (r: (typeof rows)[number]): GridCell =>
    sort.by === 0 ? { text: r.label } : (r.cells[sort.by - 1] ?? dash());
  return shown.sort((a, b) => {
    const left = get(a),
      right = get(b);
    if ((left.text === "—") !== (right.text === "—"))
      return left.text === "—" ? 1 : -1;
    const cmp =
      left.number !== undefined && right.number !== undefined
        ? left.number - right.number
        : collate.compare(left.text, right.text);
    return (sort.descending ? -cmp : cmp) || a.index - b.index;
  });
}
