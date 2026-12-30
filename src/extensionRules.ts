import {
  maxLayers,
  type Definition,
  type Dependency,
  type Layer,
  type LayerChange,
  type Mod,
  type PackageLock,
  type Recipe,
} from "./contracts";
import { type Table, type Row, dataIssue, openTables } from "./data";
import { compareVersions } from "./packageLocks";

export type LayerFile = Layer & { bytes: Uint8Array; lock: PackageLock };
export type Decision = Recipe["resolutions"][number];
type Cell = string | number | boolean | null;
export type Candidate = { use: string; value: Cell | Row };
export type ChangeSlot = {
  key: string;
  table: string;
  record: string;
  label: string;
  before: Cell;
  candidates: Candidate[];
  conflict: boolean;
  selected?: string;
};
export type AssemblyPlan = {
  order: LayerFile[];
  slots: ChangeSlot[];
  merged?: Definition;
  recipe?: Recipe;
  error?: string;
};
export const patchLabel = {
  append: "新增记录",
  name: "名称",
  description: "说明",
  base: "基础值",
  cell: "数据列",
};
export function scopeList(table: Table) {
  const rules = table.extensions;
  if (!rules) return "未开放";
  return [
    rules.append && "新增记录",
    rules.name && "名称",
    rules.description && "说明",
    rules.base && "基础值",
    ...(rules.columns ?? []).map(
      (c) => table.columns.find((x) => x.id === c)?.label ?? c,
    ),
  ]
    .filter(Boolean)
    .join("、");
}
export const rowOf = (p: LayerChange) =>
  p.op === "append" ? p.record.id : p.row;
// Identifiers cannot contain a colon. Do not interpret a MOD path as a JS property chain.
export const patchKey = (p: LayerChange) =>
  [p.table, rowOf(p), p.op, ...(p.op === "cell" ? [p.column] : [])].join(":");
export function versionLabel(dep: Dependency) {
  return dep.min === dep.max
    ? "v" + dep.min
    : dep.max
      ? "v" + dep.min + " 至 v" + dep.max
      : "v" + dep.min + " 起";
}
export function accepts(d: Dependency, lock: PackageLock) {
  return (
    d.id === lock.id &&
    compareVersions(lock.version, d.min) >= 0 &&
    (!d.max || compareVersions(lock.version, d.max) <= 0)
  );
}
export function layerIssue({ manifest: m, changes }: Layer) {
  if (
    !m.name.trim() ||
    !m.license.trim() ||
    !m.description.trim() ||
    (m.author !== undefined && !m.author.trim())
  )
    return "请补全扩展名称、说明和许可";
  const ids = new Set([m.id]);
  for (const dep of [m.base, ...m.requires]) {
    if (ids.has(dep.id)) return "依赖标识重复或引用了扩展自身 · " + dep.id;
    ids.add(dep.id);
    if (dep.max && compareVersions(dep.min, dep.max) > 0)
      return "最低版本高于最高版本 · " + dep.id;
  }
  const keys = new Set<string>();
  for (const patch of changes) {
    const key = patchKey(patch);
    if (keys.has(key)) return "同一扩展重复修改 · " + key;
    keys.add(key);
    if (
      patch.op === "append" &&
      (patch.record.archived || !patch.record.name.trim())
    )
      return "新增记录需要有效名称，且不能处于归档状态";
    if (patch.op === "name" && !patch.value.trim()) return "记录名称不能为空";
  }
  return "";
}
export function permissionIssue(t: Table, p: LayerChange) {
  const scope = t.extensions;
  if (!scope) return "未开放扩展";
  if (p.op === "cell")
    return scope.columns?.includes(p.column)
      ? ""
      : "未开放列「" +
          (t.columns.find((c) => c.id === p.column)?.label ?? p.column) +
          "」";
  return scope[p.op] ? "" : "未开放「" + patchLabel[p.op] + "」";
}
export function tableValue(row: Row, p: LayerChange): Cell {
  if (p.op === "append") return null;
  if (p.op === "cell")
    return Object.hasOwn(row.values ?? {}, p.column)
      ? row.values![p.column]
      : null;
  return row[p.op] ?? null;
}
export function showValue(value: Cell | Row) {
  if (value === null) return "空";
  if (typeof value === "object")
    return (
      value.name +
      (value.base !== undefined ? " · 基础值 " + value.base : "") +
      (value.description ? " · " + value.description : "")
    );
  return typeof value === "boolean"
    ? value
      ? "是"
      : "否"
    : String(value) || "空文本";
}
const stamp = (value: Cell | Row) =>
  typeof value === "object" && value
    ? JSON.stringify([
        value.id,
        value.name,
        value.description,
        value.base,
        Object.entries(value.values ?? {}).sort(([a], [b]) =>
          a < b ? -1 : a > b ? 1 : 0,
        ),
      ])
    : JSON.stringify(value);

function ordered(base: Mod, files: LayerFile[]) {
  if (base.lock.recipe)
    throw Error("请选择一个独立基础包，组合不能再次作为基础包。");
  if (!openTables(base).length) throw Error("此基础包未开放数据表扩展");
  if (!files.length) throw Error("请添加至少一个扩展包");
  if (files.length > maxLayers)
    throw Error("一次可组合至多 " + maxLayers + " 个扩展");
  const byId = new Map<string, LayerFile>();
  for (const f of files) {
    const name = f.manifest.name;
    const problem = layerIssue(f);
    if (problem) throw Error("「" + name + "」" + problem);
    const { id, version } = f.lock;
    const other = byId.get(id);
    if (other)
      throw Error(
        other.lock.version === version && other.lock.digest !== f.lock.digest
          ? "同一扩展版本有不同内容 · " + id + " v" + version
          : "同一扩展只能启用一个版本 · " + id,
      );
    if (!accepts(f.manifest.base, base.lock))
      throw Error(
        "「" +
          name +
          "」需要基础包 " +
          f.manifest.base.id +
          " " +
          versionLabel(f.manifest.base) +
          "，已选择 " +
          base.lock.id +
          " v" +
          base.lock.version,
      );
    byId.set(id, f);
  }
  // Validate complete chains before ordering. A house rule is applied as late
  // as possible, but cannot override one of its own dependencies by ordering.
  const seen = new Set<string>();
  function check(file: LayerFile, path: string[]) {
    const { id } = file.lock;
    if (seen.has(id)) return;
    const chain = [...path, id];
    if (path.includes(id)) throw Error("扩展循环依赖 · " + chain.join(" → "));
    for (const dep of file.manifest.requires) {
      const child = byId.get(dep.id);
      const prefix = [...chain, dep.id].join(" → ");
      if (!child) throw Error("缺少依赖 · " + prefix + " " + versionLabel(dep));
      if (!accepts(dep, child.lock))
        throw Error(
          "依赖版本不兼容 · " +
            prefix +
            " 需要 " +
            versionLabel(dep) +
            "，已选 v" +
            child.lock.version,
        );
      check(child, chain);
    }
    seen.add(id);
  }
  const pending = [...files].sort(
    (a, b) =>
      Number(!!a.manifest.houseRule) - Number(!!b.manifest.houseRule) ||
      (a.lock.id < b.lock.id ? -1 : a.lock.id > b.lock.id ? 1 : 0),
  );
  pending.forEach((f) => check(f, []));
  const done = new Set<string>();
  const order: LayerFile[] = [];
  while (pending.length) {
    const i = pending.findIndex((f) =>
      f.manifest.requires.every((d) => done.has(d.id)),
    );
    if (i < 0) throw Error("扩展循环依赖");
    const file = pending.splice(i, 1)[0];
    order.push(file);
    done.add(file.lock.id);
  }
  return order;
}

function write(t: Table, patch: LayerChange) {
  if (patch.op === "append") {
    if (t.rows.length >= 500) throw Error("「" + t.name + "」超过 500 条记录");
    t.rows.push(structuredClone(patch.record));
    return;
  }
  const row = t.rows.find((r) => r.id === patch.row)!;
  if (patch.op === "cell") {
    if (patch.value === null) {
      if (row.values) delete row.values[patch.column];
    } else (row.values ??= {})[patch.column] = patch.value;
  } else if (patch.op === "base") row.base = patch.value;
  else row[patch.op] = patch.value;
}

export function planLayers(
  base: Mod,
  files: LayerFile[],
  decisions: Decision[] = [],
): AssemblyPlan {
  const slots: ChangeSlot[] = [];
  let order: LayerFile[] = [];
  try {
    order = ordered(base, files);
    const index = new Map(base.tables.collections!.map((t) => [t.id, t]));
    const patches = new Map<string, Map<string, LayerChange>>();
    const byKey = new Map<string, ChangeSlot>();
    const additions = new Map<string, Set<string>>();
    const links: { file: LayerFile; table: string; row: string }[] = [];
    for (const file of order) {
      const id = file.lock.id;
      for (const patch of file.changes) {
        const rowId = rowOf(patch);
        const t = index.get(patch.table);
        if (!t)
          throw Error(
            "「" + file.manifest.name + "」找不到数据表 · " + patch.table,
          );
        const prefix =
          "「" + file.manifest.name + "」→「" + t.name + "」· " + rowId + " · ";
        const issue = permissionIssue(t, patch);
        if (issue) throw Error(prefix + issue);
        const row = t.rows.find((r) => r.id === rowId);
        const checkCell = (column: string, value: Cell) => {
          const col = t.columns.find((c) => c.id === column);
          if (!col) throw Error(prefix + "没有这列 · " + column);
          if (value === null) return;
          if (
            col.type === "integer"
              ? !Number.isInteger(value)
              : typeof value !== (col.type === "boolean" ? "boolean" : "string")
          )
            throw Error(prefix + "列「" + col.label + "」类型不匹配");
          if (col.type === "reference")
            links.push({ file, table: col.table!, row: String(value) });
        };
        if (patch.op === "append") {
          if (row) throw Error(prefix + "记录编号已被基础包使用");
          if ((t.kind === "numbers") !== (patch.record.base !== undefined))
            throw Error(prefix + "新增记录与表类型不匹配");
          const key = t.id + ":" + rowId;
          const owners = additions.get(key) ?? new Set();
          owners.add(id);
          additions.set(key, owners);
          for (const [col, v] of Object.entries(patch.record.values ?? {}))
            checkCell(col, v);
        } else {
          if (!row || row.archived) throw Error(prefix + "找不到有效的原记录");
          if (patch.op === "cell") checkCell(patch.column, patch.value);
        }
        const key = patchKey(patch);
        let slot = byKey.get(key);
        if (!slot) {
          if (slots.length >= 500) throw Error("一个组合最多改动 500 项");
          slot = {
            key,
            table: t.name,
            record: row?.name ?? rowId,
            label:
              patch.op === "cell"
                ? t.columns.find((c) => c.id === patch.column)!.label
                : patchLabel[patch.op],
            before: row ? tableValue(row, patch) : null,
            candidates: [],
            conflict: false,
          };
          slots.push(slot);
          byKey.set(key, slot);
          patches.set(key, new Map());
        }
        const value = patch.op === "append" ? patch.record : patch.value;
        if (
          slot.candidates.length &&
          stamp(slot.candidates[0].value) !== stamp(value)
        ) {
          if (patch.op === "append")
            throw Error(
              prefix + "多个扩展新增同编号、内容不同的记录，请修改记录编号。",
            );
          slot.conflict = true;
        }
        slot.candidates.push({ use: id, value });
        patches.get(key)!.set(id, patch);
      }
    }
    for (const { file, table, row } of links) {
      const owners = additions.get(table + ":" + row);
      if (
        !owners &&
        !index.get(table)?.rows.some((r) => r.id === row && !r.archived)
      )
        throw Error("「" + file.manifest.name + "」引用了无效记录 · " + row);
      if (
        owners &&
        !owners.has(file.lock.id) &&
        !file.manifest.requires.some((dep) => owners.has(dep.id))
      )
        throw Error(
          "「" +
            file.manifest.name +
            "」引用扩展新增的记录 " +
            row +
            "，请先声明对应依赖 · " +
            [...owners].join(" 或 "),
        );
    }
    const picks = new Map(decisions.map((d) => [d.key, d.use]));
    if (picks.size !== decisions.length) throw Error("重复指定了冲突结果");
    for (const { key, use } of decisions) {
      const slot = byKey.get(key);
      if (
        !slot?.conflict ||
        (use !== base.lock.id && !patches.get(key)?.has(use))
      )
        throw Error("冲突选择已失效 · " + key);
    }
    const resolutions: Decision[] = [];
    const { lock, template, ...definition } = base;
    const merged = structuredClone(definition);
    const tables = new Map(merged.tables.collections!.map((t) => [t.id, t]));
    let missing = 0;
    for (const slot of slots) {
      const pick = slot.conflict ? picks.get(slot.key) : slot.candidates[0].use;
      if (!pick) {
        missing++;
        continue;
      }
      slot.selected = pick;
      if (slot.conflict) resolutions.push({ key: slot.key, use: pick });
      if (pick === lock.id) continue;
      const patch = patches.get(slot.key)!.get(pick)!;
      write(tables.get(patch.table)!, patch);
    }
    if (missing)
      throw Error("还有 " + missing + " 项冲突，请逐项选择保留的值。");
    const issue = dataIssue(merged);
    if (issue) throw Error(issue);
    return {
      order,
      slots,
      merged,
      recipe: {
        base: { id: lock.id, version: lock.version, digest: lock.digest },
        layers: order.map((f) => ({ ...f.lock })),
        resolutions,
      },
    };
  } catch (e) {
    return {
      order,
      slots,
      error: e instanceof Error ? e.message : "无法组合扩展",
    };
  }
}
