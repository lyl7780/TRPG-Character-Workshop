import { inspectProject, type Project } from "./project";
import { projectIndex, rowKey, tableKey, colKey } from "./projectIndex";
import type { Table } from "../data";
import { applyBatch, type Revision, type Target } from "./batchPlan";

export function reviewBatch(
  p: Project,
  table: Table,
  target: Target,
  changes: Revision[],
) {
  const next = structuredClone(p.def);
  const t = next.tables.collections!.find((t) => t.id === table.id)!;
  applyBatch(t, target, changes);
  // Equal wording on a different row is still a new diagnostic.
  const known = new Set(
    inspectProject(p.def).map((issue) => JSON.stringify(issue)),
  );
  const warnings = inspectProject(next)
    .filter((issue) => !known.has(JSON.stringify(issue)))
    .map((issue) => issue.message);
  const catalog = projectIndex(p);
  // List distinct consumers rather than multiplying the same whole-table link
  // by the number of changed rows. These are uses, not runtime predictions.
  function list(keys: string[], whole = false) {
    const result = new Map<string, string>();
    for (const source of keys) {
      for (const [key, link] of catalog.uses.get(source) ?? []) {
        if (whole && !link.whole) continue;
        const item = catalog.items.get(key);
        if (item) result.set(key, item.type + " · " + item.label);
      }
    }
    return [...result.values()];
  }
  return {
    warnings,
    records: list(changes.map((c) => rowKey(t.id, c.row.id))),
    whole: list([tableKey(t.id)], true),
    column:
      target.key === "column" ? list([colKey(t.id, target.column.id)]) : [],
  };
}
