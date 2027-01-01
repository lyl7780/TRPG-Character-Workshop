import { allSubflows } from "../subflows";
import type {
  CardItem,
  CardLayout,
  CardSection,
  CharacterTest,
  Definition,
} from "../contracts";
import { poolRules } from "../mechanics";
import { titleField } from "../data";
import {
  cardSources,
  expandedKeys,
  itemKey,
  type SourceIndex,
} from "../characterSheet";
import { requireSpec } from "./project";
import { syncCanvas } from "./canvasDesign";
import { syncProfiles } from "./profileDesign";

export function blankSection(id: string): CardSection {
  return { id, title: "新分组", layout: "list", items: [] };
}
// Picking from a mixed section moves the exact binding into its own group.
// Keep a whole-table binding intact so it can still follow future additions.
export function setSpotlight(
  d: Definition,
  position: number,
  item: CardItem | undefined,
  id: string,
) {
  const list = d.model.sheet!.sections;
  const group = list[position];
  if (!group || item?.kind === "table") return;
  const split =
    group.layout !== "spotlight" &&
    (group.items.length > 1 || group.items[0]?.kind === "table");
  if (split && (!item || list.length >= 32)) return;
  requireSpec(d, "0.2.9");
  const original =
    item && group.items.findIndex((v) => itemKey(v) === itemKey(item));
  let entry =
    original !== undefined && original >= 0 ? group.items[original] : item;
  if (split) {
    if (entry?.kind === "record" && original === -1) {
      const row = entry.source;
      const table = d.tables.collections?.find(
        (t) => t.kind === "numbers" && t.rows.some((r) => r.id === row),
      );
      if (
        group.items.some(
          (v) => v.kind === "table" && v.source === table?.id && v.signed,
        )
      )
        entry = { ...entry, signed: true };
    }
    if (original !== undefined && original >= 0)
      group.items.splice(original, 1);
    list.splice(position, 0, {
      id,
      layout: "spotlight",
      wide: true,
      items: [entry!],
      ...(group.when ? { when: structuredClone(group.when) } : {}),
      ...(group.hideEmpty ? { hideEmpty: true } : {}),
      ...(group.appearance
        ? { appearance: structuredClone(group.appearance) }
        : {}),
    });
    syncCanvas(d.model.sheet!);
    syncProfiles(d.model.sheet!, { from: group.id, id });
    return id;
  }
  if (!group.items.length && group.layout !== "spotlight") group.wide = true;
  if (!group.title?.trim() || group.title === "新分组") delete group.title;
  group.layout = "spotlight";
  group.items = entry ? [entry] : [];
  syncProfiles(d.model.sheet!);
  return group.id;
}
export function suggestedSheet(d: Definition): CardLayout {
  const sections: CardSection[] = [];
  function add(
    title: string,
    items: CardItem[],
    layout: CardSection["layout"] = "list",
  ) {
    if (items.length)
      sections.push({
        id: "section." + (sections.length + 1),
        title: title.slice(0, 100),
        layout,
        items,
      });
  }
  const fields = (roll: boolean) =>
    d.model.fields
      .filter((f) => (f.type === "roll") === roll)
      .map((f) => ({ kind: "field" as const, source: f.id }));
  add("基本资料", fields(false));
  const tables = (d.tables.collections ?? []).filter(
    (t) => t.kind === "numbers" && t.rows.some((r) => !r.archived),
  );
  for (const t of tables.slice(0, 28))
    add(t.name, [{ kind: "table", source: t.id }], "tiles");
  add(
    "其他数值",
    tables.slice(28).map((t) => ({ kind: "table", source: t.id })),
    "tiles",
  );
  add(
    "点数分配",
    poolRules(d.rules).map((p) => ({ kind: "pool", source: p.id })),
  );
  add("掷骰结果", fields(true), "tiles");
  if (!sections.length) sections.push(blankSection("section.1"));
  return { columns: 2, sections };
}
// A one-time starting layout. Keep the first placement of a reused source,
// and group unplaced data separately so generating a card never drops it.
export function sheetFromPages(d: Definition): CardLayout {
  const { sources } = cardSources(d);
  const sections: CardSection[] = [];
  const take = (key: string): CardItem[] => {
    const value = sources.get(key);
    if (!value) return [];
    sources.delete(key);
    return [value.item];
  };
  const role = titleField(d);
  if (role?.type === "text")
    sections.push({
      id: "heading",
      layout: "spotlight",
      wide: true,
      hideEmpty: true,
      items: take("field:" + role.id),
    });
  function add(
    label: string,
    items: CardItem[],
    layout: "list" | "tiles" = "list",
  ) {
    for (let index = 0; index < items.length; index += 500) {
      sections.push({
        id: "page." + sections.length,
        layout,
        title: label.slice(0, 100),
        hideEmpty: true,
        items: items.slice(index, index + 500),
      });
    }
  }
  for (const pg of d.pages) {
    const entries = pg.components.flatMap((c) =>
      c.type === "summary"
        ? []
        : take((c.type === "pool" ? "pool:" : "field:") + c.bind),
    );
    add(pg.title.trim() || pg.id, entries);
  }
  const other: CardItem[] = [];
  for (const { item } of sources.values()) {
    if (item.kind === "field" || item.kind === "pool") other.push(item);
  }
  add("其他资料", other);
  for (const { item, name } of sources.values()) {
    if (item.kind === "table") add(name.trim() || "数值", [item], "tiles");
  }
  // At most 500 fields + 120 pools + 120 whole tables. Two final sections
  // can always hold the remainder, even for a maximal project.
  if (sections.length > 32) {
    const tail = sections.splice(30).flatMap((s) => s.items);
    add("其余项目", tail.slice(0, 500));
    add("其余项目 · 2", tail.slice(500));
  }
  if (!sections.length) sections.push(blankSection("section.1"));
  const groups = sections.filter((s) => s.layout !== "spotlight");
  if (groups.length === 1) groups[0].wide = true;
  return { columns: 2, sections };
}
export function sectionKeys(idx: SourceIndex, items: CardItem[]) {
  const keys = new Set<string>();
  const tables = new Set<string>();
  for (const item of items) {
    if (item.kind === "table") {
      if (tables.has(item.source)) continue;
      tables.add(item.source);
    }
    for (const key of expandedKeys(idx, item)) keys.add(key);
  }
  return keys;
}
export function canPlace(idx: SourceIndex, used: Set<string>, item: CardItem) {
  return !expandedKeys(idx, item).some((key) => used.has(key));
}
export function missingSources(d: Definition, layout: CardLayout) {
  const idx = cardSources(d);
  const used = sectionKeys(
    idx,
    layout.sections.flatMap((s) => s.items),
  );
  return [...idx.sources.values()].filter(
    (v) => v.item.kind !== "table" && !used.has(itemKey(v.item)),
  );
}

type LinkTarget =
  | { kind: CardItem["kind"] | "choice"; id: string }
  | { kind: "option"; id: string; table: string };
function reads(t: CharacterTest | undefined, to: LinkTarget) {
  if (!t) return false;
  if (to.kind === "option")
    return t.type === "option" && t.table === to.table && t.row === to.id;
  if (t.source !== to.id) return false;
  if (to.kind === "choice") return t.type === "option";
  if (to.kind === "field")
    return t.type === "filled" || t.type === "roll" || t.type === "option";
  return (
    (to.kind === "pool" && t.type === "remaining") ||
    (to.kind === "record" && t.type === "record")
  );
}
// Unlike a label, a selected record cannot silently follow a change of table.
// Treat checks as references as well as the values that appear on the card.
export function cardUses(d: Definition, to: LinkTarget) {
  const users: string[] = [];
  if (to.kind === "pool" || to.kind === "field")
    for (const f of allSubflows(d)) {
      if (
        f.steps.some(
          (s) =>
            s.type !== "call" &&
            s.bind === to.id &&
            (to.kind === "pool" ? s.type === "pool" : s.type !== "pool"),
        )
      )
        users.push("子流程 · " + f.title);
    }
  for (const field of d.model.fields)
    if (
      field.type === "choice" &&
      field.thresholds?.some((rule) => reads(rule.test, to))
    )
      users.push("数值门槛 · " + field.label);
  if (to.kind === "field" || to.kind === "choice")
    for (const f of d.model.fields) {
      if (f.type === "choice" && f.groupBy?.source === to.id)
        users.push("联动选择 · " + f.label);
      if (
        f.type === "choice" &&
        f.prerequisites?.some((r) => r.source === to.id)
      )
        users.push("前置条件 · " + f.label);
    }
  if (to.kind === "pool")
    for (const b of d.pdf.bindings)
      if (b.type === "integer" && b.poolValue && b.source === to.id)
        users.push("PDF · " + b.field);
  for (const p of poolRules(d.rules)) {
    if (to.kind === "pool" && p.jointCosts?.some((c) => c.pool === to.id))
      users.push("联合扣费 · " + p.label);
    if (
      to.kind === "record" &&
      p.budgetRecords?.some((l) => l.record === to.id)
    )
      users.push("最终值预算 · " + p.label);
    if (
      p.activeWhen &&
      ((to.kind === "table" && p.activeWhen.table === to.id) ||
        reads({ type: "option", ...p.activeWhen }, to))
    )
      users.push("点数池启用条件 · " + p.label);
    if (
      p.limits?.some(({ when, record, table }) => {
        if (to.kind === "table")
          return table === to.id || when?.table === to.id;
        if (to.kind === "record") return record === to.id;
        if (to.kind === "option")
          return when?.table === to.table && when.row === to.id;
        return (
          (to.kind === "field" || to.kind === "choice") &&
          when?.source === to.id
        );
      })
    )
      users.push("分配范围 · " + p.label);
  }
  if (to.kind === "field") {
    for (const f of d.model.fields)
      if (f.type === "choice" && f.lookup?.roll === to.id)
        users.push("掷骰查表 · " + f.label);
  }
  for (const node of d.flows.nodes) {
    if (node.type === "branch" && reads(node.when, to))
      users.push("条件分支 · " + node.title);
  }
  for (const s of d.model.sheet?.sections ?? []) {
    if (
      (to.kind === "pool" &&
        s.grid?.columns.some((c) => "pool" in c && c.pool === to.id)) ||
      s.items.some((v) => v.kind === to.kind && v.source === to.id) ||
      reads(s.when, to)
    )
      users.push(
        "成卡展示 · " +
          (s.layout === "spotlight" ? "单项特写" : s.title || "未命名分组"),
      );
  }
  for (const [i, r] of (d.rules.validation.checks ?? []).entries())
    if (reads(r.test, to) || reads(r.when, to))
      users.push("成卡校验 · 第 " + (i + 1) + " 条");
  return users;
}
