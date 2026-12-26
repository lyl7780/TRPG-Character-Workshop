import { supports, type Definition } from "./contracts";
import { thresholdStatus } from "./thresholds";
import { linearHandSizes } from "./deck";
import { deckPool } from "./deckPool";
import {
  choiceSources,
  controlSources,
  requirementReasons,
  unmetPrerequisites,
  wouldCycle,
} from "./prerequisites";
export { wouldCycle } from "./prerequisites";
import {
  minimumPicks,
  optionsFor,
  selectedIds,
  selection,
  sourceTable,
  type Picks,
  type Row,
  type Selection,
} from "./data";

export type GroupRule = NonNullable<Selection["groupBy"]>;
export type CategoryLimit = NonNullable<GroupRule["limits"]>[number];
export type GroupedField = Selection & { groupBy: GroupRule };
export const groupedFields = (d: Definition) =>
  d.model.fields.filter(
    (f): f is GroupedField => f.type === "choice" && !!f.groupBy,
  );
export const groupsAllowed = (d: Definition) =>
  supports(d.manifest.specVersion, "0.2.11") || !groupedFields(d).length;

export const dependentChoices = (d: Definition) =>
  d.model.fields.filter(
    (f): f is Selection =>
      f.type === "choice" &&
      !!(f.groupBy?.source || f.prerequisites || f.thresholds),
  );

// A category is identified by its referenced row, never by its display name.
// Unlinked lists only use categories actually represented in the list.
export function groupCatalog(d: Definition, field: Selection, rule: GroupRule) {
  const table = sourceTable(d, field.id);
  const column = table?.columns.find(
    (c) => c.id === rule.column && c.type === "reference",
  );
  const categories = d.tables.collections?.find((t) => t.id === column?.table);
  const source = rule.source ? selection(d, rule.source) : undefined;
  const rows = optionsFor(d, field.id);
  const byId = new Map<string, { id: string; name: string; rows: Row[] }>();
  for (const row of categories?.rows ?? []) {
    if (!row.archived)
      byId.set(row.id, { id: row.id, name: row.name, rows: [] });
  }
  const membership = new Map<string, string>();
  const unassigned: Row[] = [];
  for (const row of rows) {
    const key = row.values?.[rule.column];
    if (typeof key !== "string" || !byId.has(key)) unassigned.push(row);
    else {
      membership.set(row.id, key);
      byId.get(key)!.rows.push(row);
    }
  }
  const limits = new Map(rule.limits?.map((item) => [item.category, item]));
  const categoriesInUse = [...byId.values()]
    .filter((g) => source || g.rows.length)
    .map((g) => {
      const limit = limits.get(g.id);
      const min = limit?.min ?? rule.min ?? 0,
        max = limit?.max ?? rule.max ?? field.maxSelections ?? 1;
      return { ...g, min, max, limit: Math.min(g.rows.length, max) };
    });
  return {
    column,
    categories,
    source,
    rows,
    groups: categoriesInUse,
    membership,
    unassigned,
  };
}

// Inactive cards remain valid references but cannot trigger downstream quotas.
export function possibleGroups({
  source,
  categories,
  groups,
}: ReturnType<typeof groupCatalog>) {
  if (!source?.deck || !categories) return groups;
  const pool = deckPool(categories, source.deck);
  const ids = new Set(pool.cards.map((c) => c.row.id));
  return groups.filter((g) => ids.has(g.id));
}

export function groupProblem(d: Definition, f: Selection) {
  const rule = f.groupBy;
  if (!rule) return "";
  const label = "「" + f.label + "」";
  if (f.lookup) return label + "掷骰查表不能同时设置分类名额，请改为手动选择";
  const catalog = groupCatalog(d, f, rule);
  const { column, categories, source, groups, unassigned } = catalog;
  if (!column || !categories) return label + "请在来源表中选择有效的关联列";
  if (rule.source) {
    if (!source || source.table !== categories.id)
      return label + "的联动来源须使用「" + categories.name + "」";
    if (wouldCycle(d, f.id, rule.source))
      return label + "的联动来源形成循环，请选择其他字段";
    if (f.required && !source.required)
      return (
        label +
        "为必填，请将联动来源「" +
        source.label +
        "」设为必填，或将本项改为选填"
      );
  }
  if (unassigned.length)
    return (
      label +
      "的「" +
      unassigned[0].name +
      "」缺少「" +
      column.label +
      "」关联，请在规则数据中补齐" +
      (unassigned.length > 1 ? "（共 " + unassigned.length + " 条）" : "")
    );
  if (!groups.length) return label + "没有可用的分类记录";
  const total = f.maxSelections ?? 1,
    min = rule.min ?? 0,
    max = rule.max ?? total;
  if (!f.required && min)
    return label + "为选填，请将每类最少改为 0 或设为必填";
  if (min > max || max > total)
    return label + "每类最少不能超过每类最多，每类最多不能超过总名额 " + total;
  const known = new Map(groups.map((g) => [g.id, g.name])),
    seen = new Set<string>();
  for (const item of rule.limits ?? []) {
    const name = known.get(item.category);
    if (!name) return label + "的单独名额对应的分类已失效，请重新选择或移除";
    if (seen.has(item.category))
      return label + "重复设置了「" + name + "」的名额";
    seen.add(item.category);
    if (!f.required && item.min)
      return label + "为选填，请将「" + name + "」最少改为 0 或设为必填";
    if (
      !Number.isInteger(item.min) ||
      !Number.isInteger(item.max) ||
      item.min < 0 ||
      item.max < 1 ||
      item.min > item.max ||
      item.max > total
    )
      return (
        label +
        "的「" +
        name +
        "」名额须为整数，最少不低于 0，最多不超过 " +
        total +
        "，且最少不能高于最多"
      );
  }
  const possible = possibleGroups(catalog);
  const shortage = possible.find((g) => g.rows.length < g.min);
  if (shortage)
    return (
      label +
      "的「" +
      shortage.name +
      "」只有 " +
      shortage.rows.length +
      " 条记录，至少需要 " +
      shortage.min +
      " 条"
    );
  // For an ordinary source field any subset of its allowed size can occur.
  // A nested source may restrict the combinations further. In that case
  // only reject provable contradictions, then check the active set in play.
  const handSizes = source?.deck ? linearHandSizes(d, source) : undefined;
  const nested = !!(
    (source?.deck && !handSizes) ||
    source?.groupBy ||
    source?.exclusive ||
    source?.prerequisites ||
    source?.thresholds
  );
  const low =
    handSizes?.[0] ??
    (source && !nested ? minimumPicks(source) : possible.length);
  const high =
    handSizes?.at(-1) ??
    (source
      ? Math.min(
          possible.length,
          nested ? minimumPicks(source) : (source.maxSelections ?? 1),
        )
      : possible.length);
  const required = possible
    .map((g) => g.min)
    .sort((a, b) => (nested ? a - b : b - a))
    .slice(0, high)
    .reduce((sum, n) => sum + n, 0);
  if (required > total)
    return (
      label +
      "的 " +
      high +
      " 类合计至少需选 " +
      required +
      " 项，超过总名额 " +
      total
    );
  const smallest = possible
    .slice()
    .sort((a, b) => a.limit - b.limit)
    .slice(0, low);
  const capacity = smallest.reduce((n, g) => n + g.limit, 0);
  if (source?.deck && low === 0 && minimumPicks(f) > 0)
    return (
      label +
      "依赖的「" +
      source.label +
      "」可能遇到空堆，无法选满。请调整洗回设置、降低最少选择数或设置分支"
    );
  if (capacity < minimumPicks(f))
    return (
      label +
      (source && !nested
        ? "在「" +
          smallest
            .slice(0, 3)
            .map((g) => g.name)
            .join("、") +
          (low > 3 ? "等 " + low + " 类" : "") +
          "」下"
        : "") +
      "最多可选 " +
      capacity +
      " 项，至少需要 " +
      minimumPicks(f) +
      " 项。请补充记录或调整名额"
    );
  return "";
}

// Keep the original choices in the draft. Resolve sources before dependants
// so a suspended row never satisfies another choice or grants a bonus.
export function activeChoices<T extends Picks>(d: Definition, state: T): T {
  const fields = dependentChoices(d);
  if (!fields.length) return state;
  const pending = new Map(fields.map((f) => [f.id, f]));
  let next = state;
  function resolve(id: string) {
    const f = pending.get(id);
    if (!f) return;
    pending.delete(id);
    const rule = f.groupBy;
    const chosen = selectedIds(next, id);
    if (!chosen.length) return;
    for (const source of controlSources(d, f).fields) resolve(source);
    const enabled = rule?.source
      ? new Set(selectedIds(next, rule.source))
      : undefined;
    const valid =
      enabled && rule
        ? new Set(
            optionsFor(d, id)
              .filter((r) => enabled.has(r.values?.[rule.column] as string))
              .map((r) => r.id),
          )
        : undefined;
    const blocked = unmetPrerequisites(f, next);
    const limits = thresholdStatus(d, f, next);
    const active = chosen.filter(
      (key) =>
        (!valid || valid.has(key)) &&
        !blocked.has(key) &&
        !limits?.blocked.has(key),
    );
    if (active.length === chosen.length) return;
    if (next === state)
      next = {
        ...state,
        inputs: { ...state.inputs },
        picks: state.picks && { ...state.picks },
      };
    if (active.length && next.picks) next.picks[id] = active;
    else {
      delete next.inputs[id];
      if (next.picks) delete next.picks[id];
    }
  }
  for (const f of fields) resolve(f.id);
  return next;
}

// Completed cards have already passed final validation. Read the accepted
// choices directly for display and export. Draft previews still omit any
// suspended rows. Route filtering remains the caller's responsibility.
export function visibleChoices<T extends Picks>(d: Definition, state: T): T {
  if (
    "node" in state &&
    d.flows.nodes.some((n) => n.id === state.node && n.type === "end")
  )
    return state;
  return activeChoices(d, state);
}

// UI and engine share the same remaining quotas, including the slots that
// must be reserved for the other categories' minimums.
export function choiceStatus(
  d: Definition,
  state: Picks,
  f: Selection,
  effective = activeChoices(d, state),
) {
  const rule = f.groupBy;
  if (!rule && !f.prerequisites && !f.thresholds) return;
  const total = f.maxSelections ?? 1;
  const minimum = rule?.min ?? 0,
    maximum = rule?.max ?? total;
  const catalog = rule ? groupCatalog(d, f, rule) : undefined;
  const blocked = requirementReasons(d, f, effective);
  const thresholds = thresholdStatus(d, f, effective);
  if (thresholds)
    for (const [id, message] of thresholds.blocked) {
      if (!blocked.has(id)) blocked.set(id, message);
    }
  const active = new Set(selectedIds(effective, f.id));
  const raw = selectedIds(state, f.id);
  const paused = raw.filter((id) => !active.has(id));
  const enabled = rule?.source
    ? new Set(selectedIds(effective, rule.source))
    : undefined;
  const candidates = catalog?.groups ?? [
    { id: "", name: f.label, min: 0, max: total, rows: optionsFor(d, f.id) },
  ];
  const groups = candidates
    .filter((g) => !enabled || enabled.has(g.id))
    .map((g) => {
      const eligible = blocked.size
        ? g.rows.filter((r) => !blocked.has(r.id))
        : g.rows;
      return {
        ...g,
        eligible,
        limit: Math.min(g.max, eligible.length),
        count: g.rows.reduce((n, r) => n + Number(active.has(r.id)), 0),
        occupied: paused.length
          ? g.rows.reduce((n, r) => n + Number(raw.includes(r.id)), 0)
          : 0,
      };
    });
  const members = new Map(groups.map((g) => [g.id, g]));
  const needed = groups.reduce((n, g) => n + Math.max(0, g.min - g.count), 0);
  const capacity = groups.reduce((n, g) => n + g.limit, 0);
  const label = "「" + f.label + "」";
  const source = catalog?.source?.label;
  const required = groups.reduce((n, g) => n + g.min, 0);
  const sourceLabels = [
    ...[...choiceSources(f)].map(
      (id) => "「" + (selection(d, id)?.label ?? id) + "」",
    ),
    ...(f.thresholds ? ["门槛所需数值"] : []),
  ].join("、");
  const adjust = sourceLabels ? "请调整" + sourceLabels : "请调整分类";
  const shortage = groups.find((g) => g.limit < g.min);
  const conflict = shortage
    ? label +
      "的「" +
      shortage.name +
      (f.thresholds ? "」符合条件的选项只有 " : "」符合前置条件的选项只有 ") +
      shortage.limit +
      " 项，至少需要 " +
      shortage.min +
      " 项。" +
      adjust
    : required > total
      ? label +
        "的分类合计至少需选 " +
        required +
        " 项，超过总名额 " +
        total +
        "。" +
        adjust
      : capacity < minimumPicks(f)
        ? label +
          "当前最多可选 " +
          capacity +
          " 项，至少需要 " +
          minimumPicks(f) +
          " 项。" +
          adjust
        : "";
  const pending = (() => {
    if (conflict && (enabled?.size || !enabled)) return conflict;
    if (paused.length)
      return (
        label +
        "有 " +
        paused.length +
        " 项已暂停，" +
        (f.thresholds ? "请重新满足条件" : "请恢复" + sourceLabels + "的选择") +
        "或移除暂停项"
      );
    if (source && !enabled?.size && f.required)
      return "请先选择「" + source + "」";
    if (conflict) return conflict;
    const short = groups.find((g) => g.count < g.min);
    if (short)
      return (
        label +
        "的「" +
        short.name +
        "」还需选择 " +
        (short.min - short.count) +
        " 项"
      );
    return "";
  })();
  function reason(id: string) {
    if (active.has(id)) return "";
    if (blocked.has(id)) return blocked.get(id)!;
    const group = members.get(catalog?.membership.get(id) ?? "");
    if (!group)
      return source ? "请先在「" + source + "」中选择对应分类" : "分类不可用";
    if (total === 1 && paused.length && (f.prerequisites || f.thresholds))
      return "请先移除暂停项";
    if (total === 1)
      return groups.some((g) => g.id !== group.id && g.min)
        ? "请为指定分类保留名额"
        : "";
    if (paused.length && group.occupied >= group.max && group.count < group.max)
      return "请先移除暂停项";
    if (group.count >= group.max)
      return "「" + group.name + "」最多可选 " + group.max + " 项";
    if (raw.length >= total)
      return paused.length
        ? "请先移除暂停项"
        : "总名额已满，共 " + total + " 项";
    if (group.count >= group.min && active.size + needed >= total)
      return "请为其他分类保留 " + needed + " 个名额";
    return "";
  }
  return {
    groups,
    minimum,
    maximum,
    source,
    sourceLabels,
    blocked,
    thresholds,
    active,
    paused,
    pending,
    reason,
    conflict,
  };
}

export function invalidGroupLimit(
  d: Definition,
  state: Picks,
  f: GroupedField,
) {
  const rule = f.groupBy;
  if (!rule.max && !rule.limits) return false;
  const { membership, groups } = groupCatalog(d, f, rule),
    counts = new Map<string, number>();
  const maximum = new Map(groups.map((g) => [g.id, g.max]));
  for (const id of selectedIds(state, f.id)) {
    const key = membership.get(id);
    if (!key) return true;
    const count = 1 + (counts.get(key) ?? 0);
    if (count > (maximum.get(key) ?? 0)) return true;
    counts.set(key, count);
  }
  return false;
}
