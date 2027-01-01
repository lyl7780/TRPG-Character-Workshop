import { type Definition, type CardSection } from "../contracts";
import type { Table } from "../data";
import { defaultGrid, gridSource } from "../cardGrid";
export const gridTables = (d: Definition) =>
  d.tables.collections?.filter(
    (t) => t.kind === "numbers" && t.rows.some((r) => !r.archived),
  ) ?? [];
export const gridInPlace = (d: Definition, s: CardSection) =>
  s.layout !== "spotlight" && (!s.items.length || !!gridSource(d, s));
export function bindGrid(
  existing: CardSection | undefined,
  table: Table,
  id: string,
): CardSection {
  const original = existing?.items[0];
  const section: CardSection = existing
    ? structuredClone(existing)
    : { id, layout: "table", items: [], wide: true };
  section.layout = "table";
  if (!section.title?.trim() || section.title === "新分组")
    section.title = table.name.slice(0, 100);
  section.items = [
    {
      kind: "table",
      source: table.id,
      ...(original?.kind === "table" && original.signed
        ? { signed: true }
        : {}),
    },
  ];
  section.grid ??= defaultGrid(!!section.details);
  delete section.details;
  return section;
}
