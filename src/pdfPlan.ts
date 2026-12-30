import {
  numericLabel,
  optionsFor,
  isSelected,
  selectedText,
  selectedIds,
  titleField,
  sourceTable,
} from "./data";
import type { Definition, Mod } from "./contracts";
import type { TemplateField } from "./pdf";
import { filePart } from "./fileName";
import type { Draft } from "./engine";
import { mandatorySources } from "./routes";
import { poolEnabled } from "./poolActivation";
import { poolRules, fundedBudget } from "./mechanics";
import { paidFrom } from "./settlement";
import { visibleChoices } from "./choiceGroups";

export type Binding = Definition["pdf"]["bindings"][number];
export const poolLabels = {
  budget: "预算",
  paid: "已花费",
  remaining: "剩余点数",
} as const;
export type PoolValue = keyof typeof poolLabels;
export const poolValueKey = (id: string, key: PoolValue) =>
  "pool:" + id + ":" + key;

// A shared field is bound once, irrespective of its number of widgets.
export function reviewBindings(
  fields: TemplateField[],
  bindings: Binding[],
  def?: Definition,
) {
  const byName = new Map(fields.map((f) => [f.name, f]));
  const matched: Binding[] = [];
  const unmatched: Binding[] = [];
  const locked: Binding[] = [];
  for (const b of bindings) {
    const f = byName.get(b.field);
    if (!f || f.checkbox !== (b.type === "checkbox")) unmatched.push(b);
    else if (f.readOnly && !b.readOnly) {
      locked.push(b);
      matched.push({ ...b, readOnly: true });
    } else matched.push(b);
  }
  const bound = new Set(matched.map((b) => b.field));
  const missing = fields.filter((f) => f.required && !bound.has(f.name));
  const common =
    def && fields.some((f) => f.required) ? mandatorySources(def) : undefined;
  const conflicts =
    common && def
      ? matched.flatMap((b) => {
          const field = byName.get(b.field)!;
          if (!field.required) return [];
          if (b.type === "integer" && b.poolValue)
            return common.pools?.has(b.source) ? [] : [field];
          return !common.fields.has(b.source) &&
            def.model.fields.some((f) => f.id === b.source)
            ? [field]
            : [];
        })
      : [];
  const invalid = unmatched[0] ?? locked[0];
  const issue = invalid
    ? "PDF 绑定不匹配 · " + invalid.field
    : missing.length
      ? "PDF 必填字段尚未绑定 · " + missing[0].name
      : conflicts.length
        ? "PDF 必填字段「" +
          conflicts[0].name +
          "」的来源仅在部分路线出现，请改绑所有路线都有的来源。"
        : "";
  return { matched, unmatched, missing, locked, conflicts, issue };
}

export type ExportOptions = {
  share?: boolean;
  excluded: ReadonlySet<string>;
  edits: ReadonlyMap<string, string>;
};

export function preset(m: Mod, share = false): ExportOptions {
  return {
    share,
    excluded: new Set(
      m.pdf.bindings
        .filter((b) => share && b.type === "text")
        .map((b) => b.field),
    ),
    edits: new Map(),
  };
}

// Both the field list and writer use this projection. Never pass hidden values
// to the PDF library, including when an override has just been deselected.
export function projectFields(m: Mod, d: Draft, options: ExportOptions) {
  const active = visibleChoices(m, d);
  // An exhausted stock resolves a required action with no selected rows.
  // Any required PDF widgets are still checked separately by the writer.
  const confirmedEmpty = new Set(
    d.draws?.filter((hand) => !hand.rows.length).map((hand) => hand.field),
  );
  const pools = new Map(poolRules(m.rules).map((p) => [p.id, p]));
  const route = d.snapshot.route;
  return m.pdf.bindings.map((b) => {
    const checked = b.type === "checkbox";
    const metric = b.type === "integer" ? b.poolValue : undefined;
    const pool = metric ? pools.get(b.source) : undefined;
    const source = metric
      ? undefined
      : m.model.fields.find((f) => f.id === b.source);
    const label = checked
      ? optionsFor(m, b.source).find((c) => c.id === b.equals)?.name
      : metric && pool
        ? pool.label + " · " + poolLabels[metric]
        : b.column
          ? source?.label +
            " · " +
            sourceTable(m, b.source)?.columns.find((c) => c.id === b.column)
              ?.label
          : (source?.label ?? numericLabel(m, b.source));
    const skipped = metric
      ? !poolEnabled(d.snapshot, b.source)
      : !!(route && source && !route.fields.includes(source.id));
    const included = !skipped && !options.excluded.has(b.field);
    const editable = b.type === "text" && !b.readOnly;
    function readPool() {
      if (!pool) return;
      const budget = fundedBudget(m.rules, pool, d.rolls, d.snapshot.values);
      if (budget === undefined) return;
      const paid = paidFrom(m.rules, d, pool);
      return metric === "paid"
        ? d.snapshot.suspended
          ? paidFrom(m.rules, d, pool, undefined, new Set(d.snapshot.suspended))
          : paid
        : metric === "budget"
          ? budget
          : budget - paid;
    }
    const original = !included
      ? undefined
      : metric
        ? readPool()
        : !checked && source?.type === "choice"
          ? selectedText(m, active, b.source, b.column)
          : d.snapshot.values[b.source];
    const edit = included && editable ? options.edits.get(b.field) : undefined;
    const value = checked
      ? included && isSelected(active, b.source, b.equals)
      : (edit ?? String(original ?? ""));
    return {
      ...b,
      label: label ?? b.field,
      skipped,
      included,
      editable,
      value,
      missing:
        included &&
        (b.type === "integer"
          ? !Number.isInteger(original)
          : source?.required &&
            !confirmedEmpty.has(b.source) &&
            // A required selection can have an empty optional property.
            // The PDF writer independently enforces required widgets.
            (!checked && b.column && source.type === "choice"
              ? !selectedIds(active, b.source).length
              : checked
                ? original === undefined
                : !String(value).trim())),
    };
  });
}
export type ExportField = ReturnType<typeof projectFields>[number];

// Use the same display field as the character sheet, respecting export-only edits.
export function pdfFilename(
  mod: Mod,
  rows: ExportField[],
  version: number,
  draft: Draft,
  share = false,
  includeRuleVersion = false,
) {
  const source = titleField(mod);
  const mapped = rows.filter(
    (r) => r.source === source?.id && r.type === "text",
  );
  const shared = share || rows.some((r) => !r.skipped && !r.included);
  const person = mapped.find((r) => r.included);
  const fallback =
    !shared && !mapped.length && source?.type === "text"
      ? draft.snapshot.values[source.id]
      : "";
  const name = filePart(String(person?.value ?? fallback ?? ""));
  const title = shared
    ? "角色卡-分享"
    : filePart(mod.manifest.name) || "角色卡";
  // A migrated copy may share both the character name and V1 with its
  // original. Do not disclose the rule version in a shared export.
  const rule =
    includeRuleVersion && !shared ? "v" + filePart(mod.lock.version) : "";
  return [name, title, rule, "V" + version].filter(Boolean).join("-") + ".pdf";
}
