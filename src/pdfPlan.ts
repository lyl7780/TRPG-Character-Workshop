import {
  numericLabel,
  optionsFor,
  isSelected,
  selectedText,
  titleField,
  sourceTable,
} from "./data";
import type { Definition, Mod } from "./contracts";
import type { TemplateField } from "./pdf";
import type { Draft } from "./engine";
import { fieldsOnEveryRoute } from "./routes";
import { visibleChoices } from "./choiceGroups";

export type Binding = Definition["pdf"]["bindings"][number];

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
    def && fields.some((f) => f.required) ? fieldsOnEveryRoute(def) : undefined;
  const conflicts =
    common && def
      ? matched.flatMap((b) => {
          const field = byName.get(b.field)!;
          return field.required &&
            !common.has(b.source) &&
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
  return m.pdf.bindings.map((b) => {
    const source = m.model.fields.find((f) => f.id === b.source);
    const checked = b.type === "checkbox";
    const label = checked
      ? optionsFor(m, b.source).find((c) => c.id === b.equals)?.name
      : b.column
        ? source?.label +
          " · " +
          sourceTable(m, b.source)?.columns.find((c) => c.id === b.column)
            ?.label
        : (source?.label ?? numericLabel(m, b.source));
    const skipped = !!(
      source &&
      d.snapshot.route &&
      !d.snapshot.route.fields.includes(source.id)
    );
    const included = !skipped && !options.excluded.has(b.field);
    const editable = b.type === "text" && !b.readOnly;
    const original = !included
      ? undefined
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
            (checked ? original === undefined : !String(value).trim())),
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
) {
  const source = titleField(mod);
  const mapped = rows.filter(
    (r) => r.source === source?.id && r.type === "text",
  );
  const shared = share || rows.some((r) => !r.skipped && !r.included);
  const clean = (value: string) =>
    Array.from(
      value
        .replace(
          /[<>:"/\\|?*\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g,
          "_",
        )
        .trim()
        .replace(/^[. ]+|[. ]+$/g, ""),
    )
      .slice(0, 36)
      .join("");
  const person = mapped.find((r) => r.included);
  const fallback =
    !shared && !mapped.length && source?.type === "text"
      ? draft.snapshot.values[source.id]
      : "";
  const name = clean(String(person?.value ?? fallback ?? ""));
  const title = shared ? "角色卡-分享" : clean(mod.manifest.name) || "角色卡";
  return [name, title, "V" + version].filter(Boolean).join("-") + ".pdf";
}
