import { supports, type Definition } from "./contracts";
import {
  minimumPicks,
  optionsFor,
  selectedIds,
  type Picks,
  type Row,
  type Selection,
} from "./data";
import { groupCatalog, choiceStatus, possibleGroups } from "./choiceGroups";
import { linearHandSizes } from "./deck";

export type Exclusive = NonNullable<Selection["exclusive"]>[number];
export const exclusionsAllowed = (d: Definition) =>
  supports(d.manifest.specVersion, "0.2.12") ||
  !d.model.fields.some((f) => f.type === "choice" && !!f.exclusive);

type Category = { name: string; min: number; max: number; rows: Row[] };
type SlotMap = Map<string, Exclusive>;
export function exclusiveSlots(f: Selection) {
  const slots: SlotMap = new Map();
  for (const group of f.exclusive ?? [])
    for (const row of group.rows) slots.set(row, group);
  return slots;
}

// One independent row is a slot. All mutually exclusive rows share one slot,
// even when they are in different categories. Match slots to category minima
// before filling optional places. An augmenting path can move tentative
// assignments, never a player's actual selections.
export function quotaPlan(
  categories: Category[],
  slots: SlotMap,
  min: number,
  max: number,
) {
  type Slot = string | Exclusive;
  const categoryOf = new Map<string, number>();
  const candidates = categories.map((g, i) => {
    const available = new Set<Slot>();
    for (const { id } of g.rows) {
      categoryOf.set(id, i);
      available.add(slots.get(id) ?? id);
    }
    return [...available];
  });
  return (taken: string[]) => {
    if (taken.length > max) return false;
    const counts = categories.map(() => 0);
    const owner = new Map<Slot, number>();
    for (const id of taken) {
      const i = categoryOf.get(id);
      const key = slots.get(id) ?? id;
      if (i === undefined || owner.has(key) || ++counts[i] > categories[i].max)
        return false;
      owner.set(key, -1);
    }
    const lower = categories.map((g, i) => Math.max(0, g.min - counts[i]));
    const must = taken.length + lower.reduce((sum, n) => sum + n, 0);
    if (must > max) return false;
    if (taken.length >= min && must === taken.length) return true;
    if (categories.length === 1)
      return (
        Math.min(categories[0].max, candidates[0].length) >= Math.max(min, must)
      );
    const visited = categories.map(() => 0);
    let round = 0;
    function assign(i: number): boolean {
      if (visited[i] === round) return false;
      visited[i] = round;
      for (const slot of candidates[i]) {
        const prior = owner.get(slot);
        if (prior === undefined || (prior >= 0 && assign(prior))) {
          owner.set(slot, i);
          return true;
        }
      }
      return false;
    }
    for (let i = 0; i < categories.length; i++) {
      for (let j = 0; j < lower[i]; j++) {
        round++;
        if (!assign(i)) return false;
        counts[i]++;
      }
    }
    for (let i = 0; i < categories.length && owner.size < min; i++) {
      while (counts[i] < categories[i].max && owner.size < min) {
        round++;
        if (!assign(i)) break;
        counts[i]++;
      }
    }
    return owner.size >= min;
  };
}

export function exclusiveProblem(d: Definition, f: Selection) {
  if (!f.exclusive) return "";
  const prefix = "「" + f.label + "」";
  if (f.lookup || (f.maxSelections ?? 1) < 2)
    return prefix + "互斥组仅适用于手动多选";
  const options = optionsFor(d, f.id);
  const names = new Map(options.map((row) => [row.id, row.name]));
  const labels = new Set<string>(),
    used = new Set<string>();
  if (!f.exclusive.length || f.exclusive.length > 250)
    return prefix + "请保留 1 至 250 个互斥组或解除设置";
  for (const group of f.exclusive) {
    const title = group.label.trim();
    if (!title || title.length > 100)
      return prefix + "请填写 1 至 100 字的互斥组名称";
    if (labels.has(title)) return prefix + "互斥组名称「" + title + "」重复";
    labels.add(title);
    if (group.rows.length < 2) return "互斥组「" + title + "」至少需要 2 项";
    for (const id of group.rows) {
      if (!names.has(id))
        return "互斥组「" + title + "」有失效记录，请移除后重选";
      if (used.has(id))
        return prefix + "的「" + names.get(id) + "」只能加入一个互斥组";
      used.add(id);
    }
  }
  const min = minimumPicks(f),
    max = f.maxSelections!,
    slots = exclusiveSlots(f);
  const capacity = options.length - used.size + labels.size;
  if (capacity < min)
    return (
      prefix + "设置互斥后最多可选 " + capacity + " 项，至少需要 " + min + " 项"
    );
  if (f.groupBy) {
    const catalog = groupCatalog(d, f, f.groupBy);
    const { source } = catalog;
    const groups = possibleGroups(catalog);
    const short = groups.find(
      (g) =>
        new Set(g.rows.map((row) => slots.get(row.id) ?? row.id)).size < g.min,
    );
    if (short)
      return (
        prefix +
        "的「" +
        short.name +
        "」受互斥组限制，无法选满 " +
        short.min +
        " 项"
      );
    const hands = source?.deck ? linearHandSizes(d, source) : undefined;
    const fixed =
      !source ||
      (source.deck
        ? hands?.[0] === groups.length
        : minimumPicks(source) === groups.length);
    if (fixed && !quotaPlan(groups, slots, min, max)([]))
      return prefix + "的互斥组与分类名额无法同时满足，请调整成员或名额";
    if (source && !fixed) {
      // Active categories depend on the source. Reject global contradictions
      // here and evaluate its actual selection on the source page as well.
      if (
        !quotaPlan(
          groups.map((g) => ({ ...g, min: 0 })),
          slots,
          min,
          max,
        )([])
      )
        return prefix + "设置互斥组和分类名额后，无法选满 " + min + " 项";
      if (
        !source.groupBy &&
        (source.deck ? hands?.includes(1) : minimumPicks(source) === 1)
      ) {
        const scarce = groups.find((g) => !quotaPlan([g], slots, min, max)([]));
        if (scarce)
          return (
            prefix + "只选择「" + scarce.name + "」时，互斥组限制使可选项不足"
          );
      }
    }
  }
  return "";
}

export function invalidExclusive(f: Selection, state: Picks) {
  if (!f.exclusive) return false;
  const selected = new Set(selectedIds(state, f.id));
  return f.exclusive.some(
    (g) => g.rows.filter((id) => selected.has(id)).length > 1,
  );
}

export function exclusiveStatus(
  d: Definition,
  state: Picks,
  f: Selection,
  group?: ReturnType<typeof choiceStatus>,
) {
  if (!f.exclusive) return;
  const slots = exclusiveSlots(f);
  const raw = selectedIds(state, f.id);
  const current = group ?? choiceStatus(d, state, f);
  const active = current ? [...current.active] : raw;
  const names = new Map(optionsFor(d, f.id).map((r) => [r.id, r.name]));
  // A paused item keeps its identity, so restoring a category cannot revive
  // two members of the same exclusion group at once.
  const occupied = new Map<Exclusive, string>();
  for (const id of raw) {
    const slot = slots.get(id);
    if (slot) occupied.set(slot, id);
  }
  const possible =
    current &&
    quotaPlan(
      current.groups.map((g) => ({ ...g, rows: g.eligible })),
      slots,
      minimumPicks(f),
      f.maxSelections!,
    );
  const conflict =
    possible && !possible([]) && !current?.conflict
      ? "「" +
        f.label +
        (f.prerequisites || f.thresholds
          ? "」满足前置条件的选项无法同时符合互斥组与名额，请调整"
          : "」的互斥组与当前分类名额无法同时满足，请调整") +
        (current?.sourceLabels || "分类")
      : "";
  const pending =
    conflict ||
    (possible && !possible(active)
      ? "「" + f.label + "」的当前选择无法满足互斥组和分类名额，请调整已选项"
      : "");
  const cache = new Map<string, string>();
  function reason(id: string) {
    if (raw.includes(id)) return "";
    const slot = slots.get(id);
    const prior = slot && occupied.get(slot);
    if (prior) {
      const paused = current?.paused.includes(prior);
      return (
        "「" +
        slot!.label +
        "」只能选一项，" +
        (paused ? "请先移除已暂停的" : "已选") +
        "「" +
        names.get(prior) +
        "」"
      );
    }
    if (!possible || current?.reason(id)) return "";
    if (pending) return "请先调整已选项或分类";
    if (!cache.has(id))
      cache.set(
        id,
        possible([...active, id])
          ? ""
          : "选择此项后无法同时满足互斥组和最低名额",
      );
    return cache.get(id)!;
  }
  return { conflict, pending, reason, slots };
}
