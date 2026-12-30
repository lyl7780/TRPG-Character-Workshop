import { manualCall } from "../subflows";
import type { Lookup } from "../contracts";
import type { Table } from "../data";
import { selection } from "../data";
import { createRollSet, createControl, nextLabel } from "./components";
import {
  type Project,
  type Destination,
  requireSpec,
  insertFormPage,
} from "./project";

export type KeyColumn = { id: string; label: string };
export type RangeInputs = Record<string, [string, string]>;
export function distribute(
  table: Table,
  min: number,
  max: number,
  exact?: number[],
) {
  const rows = table.rows.filter((r) => !r.archived);
  const size = Math.max(rows.length, max - min + 1);
  const at = (i: number) => min + Math.floor((size * i) / rows.length);
  return Object.fromEntries(
    rows.map((r, i) => [
      r.id,
      [
        String(exact ? (exact[i] ?? max + i - exact.length + 1) : at(i)),
        String(at(i + 1) - 1),
      ] as [string, string],
    ]),
  );
}
// Keep the lookup keys in ordinary integer columns. Existing authored data is
// never changed by the preview or by switching to another lookup mode.
export function withKeys(
  table: Table,
  columns: KeyColumn[],
  values: RangeInputs,
) {
  if (!columns.length) return table;
  return {
    ...table,
    columns: [
      ...table.columns,
      ...columns.map((c) => ({ ...c, type: "integer" as const, shown: false })),
    ],
    rows: table.rows.map((row) => {
      if (row.archived) return row;
      const next = { ...row.values };
      columns.forEach((c, index) => {
        const raw = values[row.id]?.[index]?.trim();
        if (raw && /^-?\d+$/.test(raw) && Math.abs(Number(raw)) <= 1000000)
          next[c.id] = Number(raw);
      });
      return { ...row, values: next };
    }),
  };
}
export function installLookup(
  p: Project,
  config: {
    page: string;
    after?: string;
    name: string;
    field?: string;
    table: Table;
    link: Lookup;
    formula: string;
    rerolls: number;
    highest: boolean;
  },
): Destination {
  const d = p.def;
  if (config.link.mode === "compare" && !config.link.roll)
    throw Error("请先设置标签双骰");
  if (config.field && manualCall(d, config.field))
    throw Error("请先从子流程中移除此步骤");
  if (config.field && selection(d, config.field)?.groupBy)
    throw Error("请先解除联动与名额");
  if (config.field && selection(d, config.field)?.exclusive)
    throw Error("请先解除互斥组");
  if (config.field && selection(d, config.field)?.prerequisites)
    throw Error("请先解除前置条件");
  if (config.field && selection(d, config.field)?.generator)
    throw Error("请先解除随机填写");
  if (config.field && selection(d, config.field)?.deck)
    throw Error("请先解除无放回抽取");
  if (config.field && selection(d, config.field)?.thresholds)
    throw Error("请先解除数值门槛");
  const dest =
    d.pages.find((pg) => pg.id === config.page) ??
    insertFormPage(p, config.name, config.after);
  const tables = d.tables.collections!;
  const tableIndex = tables.findIndex((t) => t.id === config.table.id);
  if (tableIndex < 0) throw Error("查表来源已失效");
  tables[tableIndex] = structuredClone(config.table);
  const link = { ...config.link };
  if (!link.roll) {
    const label = config.name.slice(0, 94) + "骰点";
    createRollSet(
      d,
      dest.id,
      [{ name: label }],
      config.formula,
      config.rerolls,
      config.highest,
    );
    const control = dest.components.at(-1)!;
    if (control.type !== "roll") throw Error("缺少骰点");
    link.roll = control.bind;
    if (config.field) {
      const i = dest.components.findIndex(
        (c) => c.type === "choice" && c.bind === config.field,
      );
      if (i >= 0) dest.components.splice(i, 0, dest.components.pop()!);
    }
  }
  let field = config.field;
  if (!field) {
    const name = nextLabel(d, config.name);
    const control = createControl(d, "choice");
    if (control.type !== "choice") throw Error("缺少查表字段");
    field = control.bind;
    const choice = selection(d, field)!;
    choice.label = name;
    choice.table = config.table.id;
    choice.required = !!d.model.fields.find((f) => f.id === link.roll)
      ?.required;
    dest.components.push(control);
  }
  const choice = selection(d, field)!;
  delete choice.minSelections;
  delete choice.maxSelections;
  choice.lookup = link;
  requireSpec(d, link.mode === "compare" ? "0.2.15" : "0.2.9");
  return { panel: "页面布局", page: dest.id, anchor: "field:" + field };
}
