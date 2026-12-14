import type { Mod } from "./contracts";
import type { Draft } from "./engine";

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
  return m.pdf.bindings.map((b) => {
    const source = m.model.fields.find((f) => f.id === b.source);
    const checked = b.type === "checkbox";
    const label = checked
      ? m.tables.choices.find((c) => c.id === b.equals)?.name
      : (source?.label ?? m.tables.skills.find((s) => s.id === b.source)?.name);
    const included = !options.excluded.has(b.field);
    const editable = b.type === "text" && !b.readOnly;
    const original = included ? d.snapshot.values[b.source] : undefined;
    const edit = included && editable ? options.edits.get(b.field) : undefined;
    const value = checked
      ? original === b.equals
      : (edit ?? String(original ?? ""));
    return {
      ...b,
      label: label ?? b.field,
      included,
      editable,
      value,
      missing:
        included &&
        (b.type === "integer"
          ? !Number.isInteger(original)
          : source?.required &&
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
  const source = mod.model.fields[0];
  const mapped = rows.filter(
    (r) => r.source === source.id && r.type === "text",
  );
  const shared = share || rows.some((r) => !r.included);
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
    !shared && !mapped.length && source.type === "text"
      ? draft.inputs[source.id]
      : "";
  const name = clean(String(person?.value ?? fallback ?? ""));
  const title = shared ? "角色卡-分享" : clean(mod.manifest.name) || "角色卡";
  return [name, title, "V" + version].filter(Boolean).join("-") + ".pdf";
}
