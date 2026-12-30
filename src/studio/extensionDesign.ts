import type { Definition, LayerChange, Mod } from "../contracts";
import {
  permissionIssue,
  tableValue,
  patchKey,
  patchLabel,
} from "../extensionRules";
import { dataIssue, openTables, type Row, type Table } from "../data";
import { supports } from "../contracts";
import { requireSpec } from "./project";

export type EditablePart = "append" | "name" | "description" | "base";
export function allowExtension(
  d: Definition,
  table: string,
  part: EditablePart | "column",
  checked: boolean,
  column?: string,
) {
  const t = d.tables.collections?.find((v) => v.id === table);
  if (!t) throw Error("找不到要设置的数据表");
  if (part === "base" && t.kind !== "numbers")
    throw Error("只有数值表能开放基础值");
  const scope = t.extensions ?? {};
  if (part === "column") {
    if (!column || !t.columns.some((c) => c.id === column))
      throw Error("找不到开放的数据列");
    const updated = new Set(scope.columns);
    if (checked) updated.add(column);
    else updated.delete(column);
    if (updated.size) scope.columns = [...updated];
    else delete scope.columns;
  } else if (checked) scope[part] = true;
  else delete scope[part];
  if (Object.keys(scope).length) {
    requireSpec(d, "0.2.26");
    t.extensions = scope;
  } else delete t.extensions;
}

export type ExtensionChange = {
  key: string;
  change: LayerChange;
  title: string;
  before: string | number | boolean | null;
  after: string | number | boolean | null | Row;
  issue: string;
};
export function compareTables(base: Mod, draft: Definition) {
  if (base.lock.recipe) throw Error("请选择独立基础包。");
  if (base.lock.id !== draft.manifest.id)
    throw Error("基础包标识与当前工程不同。请导入对应规则的原版。");
  if (
    !supports(base.manifest.specVersion, "0.2.26") ||
    !openTables(base).length
  )
    throw Error("原版未开放数据表扩展。请先在规则数据中设置权限并发布基础包。");
  const issue = dataIssue(draft);
  if (issue) throw Error(issue);
  const changes: ExtensionChange[] = [];
  const excluded: string[] = [];
  function add(
    t: Table,
    row: Row | undefined,
    change: LayerChange,
    extra = "",
  ) {
    const record = change.op === "append" ? change.record.name : row!.name;
    const field =
      change.op === "cell"
        ? (t.columns.find((c) => c.id === change.column)?.label ??
          change.column)
        : patchLabel[change.op];
    changes.push({
      change,
      key: patchKey(change),
      title: [t.name, record, field].join(" · "),
      issue: extra || permissionIssue(t, change),
      before: row ? tableValue(row, change) : null,
      after: change.op === "append" ? change.record : change.value,
    });
  }
  for (const t of base.tables.collections!) {
    const next = draft.tables.collections?.find((q) => q.id === t.id);
    if (!next || next.kind !== t.kind) {
      excluded.push(t.name + " · 数据表已移除或改变类型");
      continue;
    }
    const previous = new Map(t.rows.map((r) => [r.id, r]));
    const columns = new Map(t.columns.map((c) => [c.id, c]));
    const after = new Set(next.rows.map((r) => r.id));
    for (const old of t.rows)
      if (!after.has(old.id))
        excluded.push(t.name + " · 不能通过扩展删除「" + old.name + "」");
    const renamed =
      next.name !== t.name ||
      JSON.stringify(next.columns) !== JSON.stringify(t.columns);
    if (renamed) excluded.push(t.name + " · 表名与列定义保留原版");
    for (const r of next.rows) {
      const address = { table: t.id, row: r.id };
      const old = previous.get(r.id);
      if (old?.archived || r.archived) {
        if (old?.archived !== r.archived)
          excluded.push(t.name + " · 不改变「" + r.name + "」的归档状态");
        continue;
      }
      if (!old) {
        const mismatched = Object.keys(r.values ?? {}).some(
          (id) =>
            !columns.has(id) ||
            next.columns.find((c) => c.id === id)?.type !==
              columns.get(id)?.type,
        );
        add(
          t,
          undefined,
          { op: "append", table: t.id, record: structuredClone(r) },
          mismatched ? "新增记录使用了原版没有的列或类型" : "",
        );
        continue;
      }
      for (const op of ["name", "description"] as const)
        if (old[op] !== r[op]) add(t, old, { op, ...address, value: r[op] });
      if (t.kind === "numbers" && r.base !== old.base)
        add(t, old, { op: "base", ...address, value: r.base! });
      for (const c of next.columns) {
        const value = Object.hasOwn(r.values ?? {}, c.id)
          ? r.values![c.id]
          : null;
        const patch: LayerChange = {
          op: "cell",
          ...address,
          column: c.id,
          value,
        };
        if (tableValue(old, patch) === value) continue;
        add(
          t,
          old,
          patch,
          columns.get(c.id)?.type !== c.type ? "原版没有此列或类型不符" : "",
        );
      }
    }
  }
  for (const t of draft.tables.collections ?? [])
    if (!base.tables.collections?.some((q) => q.id === t.id))
      excluded.push(t.name + " · 本期扩展只修改原版已有的数据表");
  return { changes, excluded };
}

export function pinVersion(lock: { id: string; version: string }) {
  return { id: lock.id, min: lock.version, max: lock.version };
}
