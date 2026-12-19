import type {
  CardItem,
  CardLayout,
  CardSection,
  CharacterTest,
  Definition,
} from "../contracts";
import { poolRules } from "../mechanics";
import {
  cardSources,
  expandedKeys,
  itemKey,
  type SourceIndex,
} from "../characterSheet";

export function blankSection(id: string): CardSection {
  return { id, title: "新分组", layout: "list", items: [] };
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
  for (const node of d.flows.nodes) {
    if (node.type === "branch" && reads(node.when, to))
      users.push("条件分支 · " + node.title);
  }
  for (const s of d.model.sheet?.sections ?? []) {
    if (
      s.items.some((v) => v.kind === to.kind && v.source === to.id) ||
      reads(s.when, to)
    )
      users.push("成卡展示 · " + s.title);
  }
  for (const [i, r] of (d.rules.validation.checks ?? []).entries())
    if (reads(r.test, to) || reads(r.when, to))
      users.push("成卡校验 · 第 " + (i + 1) + " 条");
  return users;
}
