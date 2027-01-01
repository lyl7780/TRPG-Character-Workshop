import {
  PDFDocument,
  PDFDict,
  PDFName,
  PDFString,
  PDFHexString,
  PDFStream,
  PDFTextField,
  PDFCheckBox,
  type PDFField,
  type PDFFont,
} from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { pdfFontFile } from "./pdfFont";
import { appearanceLines } from "./pdfText";
export { appearanceLines } from "./pdfText";
import {
  addAppendixPage,
  appendixMarkers,
  appendixName,
  appendixParts,
  maxAppendixPages,
  type Appendix,
} from "./pdfAppendix";
import type { Mod } from "./contracts";
import type { Draft } from "./engine";
import {
  preset,
  reviewBindings,
  projectFields,
  type ExportField,
  type ExportOptions,
} from "./pdfPlan";

type Issue = { code: string; field: string; message: string };
export type Location = { page: number; rect: [number, number, number, number] };
export type Report = {
  issues: Issue[];
  appendices: Appendix[];
  locations: Map<string, Location[]>;
  sizes: Map<string, number>;
  bytes?: Uint8Array;
};

function inspectTemplate(pdf: PDFDocument) {
  const acro = pdf.catalog.lookupMaybe(PDFName.of("AcroForm"), PDFDict);
  // getForm() silently removes XFA, so inspect the original first.
  if (!acro || acro.has(PDFName.of("XFA")) || !pdf.getPageCount())
    throw Error("需要带可填写字段的标准 AcroForm 模板。");
  for (const [, obj] of pdf.context.enumerateIndirectObjects()) {
    const dict = obj instanceof PDFStream ? obj.dict : obj;
    if (!(dict instanceof PDFDict)) continue;
    if (
      [
        "OpenAction",
        "AA",
        "JS",
        "JavaScript",
        "EmbeddedFiles",
        "EF",
        "AF",
        "XFA",
      ].some((k) => dict.has(PDFName.of(k))) ||
      ["EmbeddedFile", "Filespec"].some(
        (t) => dict.get(PDFName.of("Type")) === PDFName.of(t),
      ) ||
      dict.get(PDFName.of("S")) === PDFName.of("JavaScript") ||
      (dict.has(PDFName.of("Subtype")) && dict.has(PDFName.of("A")))
    )
      throw Error("模板含动作、脚本或附件，请使用纯表单模板。");
  }
  const pages = new Map<unknown, number>();
  pdf.getPages().forEach((page, i) => {
    for (const ref of page.node.Annots()?.asArray() ?? [])
      pages.set(pdf.context.lookup(ref), i + 1);
  });
  return pages;
}

function widgetLocations(field: PDFField, pages: Map<unknown, number>) {
  const locations: Location[] = [];
  for (const w of field.acroField.getWidgets()) {
    const page = pages.get(w.dict);
    const { x, y, width, height } = w.getRectangle();
    if (page && width > 0 && height > 0 && !(w.getFlags() & 35))
      locations.push({ page, rect: [x, y, x + width, y + height] });
  }
  return locations;
}

// Work only on a copy. Some producers leave a stale /V even though all
// widgets explicitly display /Off. Never clear a visible or default check.
async function readTemplate(template: Uint8Array, repair: boolean) {
  const pdf = await PDFDocument.load(template.slice(), {
    updateMetadata: false,
  });
  const pages = inspectTemplate(pdf);
  let repaired = 0;
  const fields = pdf
    .getForm()
    .getFields()
    .map((f) => {
      const widgets = f.acroField.getWidgets();
      const name = f.getName();
      const locations = widgetLocations(f, pages);
      const onPages = [...new Set(locations.map((l) => l.page))].sort(
        (a, b) => a - b,
      );
      const location =
        name +
        (onPages.length
          ? "（第 " +
            onPages.slice(0, 4).join("、") +
            (onPages.length > 4 ? " 等" : "") +
            " 页）"
          : "");
      if (!widgets.length || locations.length !== widgets.length)
        throw Error("字段缺少可见控件 · " + name);
      const checkbox = f instanceof PDFCheckBox;
      const off = PDFName.of("Off");
      if (
        repair &&
        checkbox &&
        f.isChecked() &&
        !f.acroField.dict.has(PDFName.of("DV")) &&
        widgets.every((w) => {
          const normal = w.getAppearances()?.normal;
          return (
            w.getAppearanceState() === off &&
            normal instanceof PDFDict &&
            normal.lookup(off) instanceof PDFStream
          );
        })
      ) {
        f.uncheck();
        repaired++;
      }
      if (!checkbox && !(f instanceof PDFTextField))
        throw Error("暂不支持的表单类型 · " + location);
      if (checkbox ? f.isChecked() : (f as PDFTextField).getText())
        throw Error("请使用空白模板 · " + location);
      return {
        name,
        locations,
        pages: onPages,
        checkbox,
        required: f.isRequired(),
        readOnly: f.isReadOnly(),
        ...(f instanceof PDFTextField
          ? { maxLength: f.getMaxLength(), multiline: f.isMultiline() }
          : {}),
      };
    });
  if (!fields.length) throw Error("需要包含文本框或复选框的空白表单。");
  if (new Set(fields.map((f) => f.name)).size !== fields.length)
    throw Error("PDF 字段名称重复");
  return { fields, pdf, repaired };
}
export async function templateInfo(template: Uint8Array) {
  const { fields, pdf } = await readTemplate(template, false);
  return { fields, pageCount: pdf.getPageCount() };
}
export type TemplateInfo = Awaited<ReturnType<typeof templateInfo>>;
export type TemplateField = TemplateInfo["fields"][number];
export async function templateFields(template: Uint8Array) {
  return (await templateInfo(template)).fields;
}
export async function importTemplate(template: Uint8Array) {
  const { pdf, repaired } = await readTemplate(template, true);
  if (!repaired) return template;
  const bytes = await pdf.save({ updateFieldAppearances: false });
  await templateFields(bytes);
  return bytes;
}
export async function checkBindings(m: Mod) {
  if (m.pdf.mode === "none") return;
  const fields = await templateFields(m.template);
  const { issue } = reviewBindings(fields, m.pdf.bindings, m);
  if (issue) throw Error(issue);
}

// Fit the same appearance to every widget of a shared field.
function fit(field: PDFTextField, value: string, font: PDFFont, scale: number) {
  const boxes = field.acroField.getWidgets().map((w) => {
    const { width, height } = w.getRectangle();
    const rotated =
      Math.abs(w.getAppearanceCharacteristics()?.getRotation() ?? 0) % 180 ===
      90;
    const inset =
      2 * ((w.getBorderStyle()?.getWidth() ?? 0) + (field.isCombed() ? 0 : 1));
    return {
      width: rotated ? height : width,
      height: rotated ? width : height,
      inset,
    };
  });
  const width = Math.min(...boxes.map((b) => b.width - Math.max(12, b.inset)));
  const height = Math.min(
    ...boxes.map((b) => b.height - Math.max(10, b.inset)),
  );
  if (value.length > (field.getMaxLength() ?? Infinity)) return;
  let larger: { size: number; appearance: string } | undefined;
  for (let pt = 14; pt >= 10; pt--) {
    const size = Math.round(pt * scale);
    const lineHeight = Math.ceil(
      Math.max(font.heightAtSize(size) * 1.2, size * 1.35),
    );
    const limit = field.isMultiline()
      ? Math.floor(height / lineHeight)
      : Number(height >= font.heightAtSize(size));
    const lines = appearanceLines(
      value,
      width,
      (c) => font.widthOfTextAtSize(c, size),
      limit,
    );
    if (!lines || lines.length > limit) continue;
    const layout = { size, appearance: lines.join("\n") };
    if (larger) return lines.length === 1 ? layout : larger;
    // Try one point smaller if it avoids a nearly empty second line.
    if (lines.length !== 2 || lines[1].length > 2 || /[\r\n]/.test(value))
      return layout;
    larger = layout;
  }
  if (larger) return larger;
  // An optional blank must not prevent export, even on a tiny widget.
  if (!value) return { size: Math.round(10 * scale), appearance: "" };
  // Compact single-line widgets on dense sheets may not have room for the
  // regular margins. Respect each widget's real border and text inset.
  if (
    field.isMultiline() ||
    /[\r\n]/.test(value) ||
    (height >= font.heightAtSize(Math.round(10 * scale)) && width >= 36 * scale)
  )
    return;
  const innerWidth = Math.min(...boxes.map((b) => b.width - b.inset));
  const innerHeight = Math.min(...boxes.map((b) => b.height - b.inset));
  for (let pt = 10; pt >= 8; pt--) {
    const size = Math.round(pt * scale);
    if (
      font.heightAtSize(size) <= innerHeight &&
      font.widthOfTextAtSize(value, size) <= innerWidth
    )
      return { size, appearance: value };
  }
}

type ExpectedField = Pick<ExportField, "field" | "readOnly" | "value">;
async function verify(
  bytes: Uint8Array,
  rows: ExpectedField[],
  report: Report,
) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const form = doc.getForm();
  for (const row of rows) {
    const f = form.getField(row.field);
    const value =
      f instanceof PDFCheckBox
        ? f.isChecked()
        : (form.getTextField(row.field).getText() ?? "");
    const widgets = f.acroField.getWidgets();
    if (
      value !== row.value ||
      (row.readOnly && !f.isReadOnly()) ||
      widgets.length !== report.locations.get(row.field)?.length ||
      widgets.some((w) => {
        const normal = w.getAppearances()?.normal;
        if (f instanceof PDFCheckBox) {
          const state = w.getAppearanceState();
          return (
            !state ||
            state !== f.acroField.getValue() ||
            !(normal instanceof PDFDict) ||
            !(normal.lookup(state) instanceof PDFStream)
          );
        }
        return !(normal instanceof PDFStream);
      })
    )
      throw Error("保存后字段复核失败 · " + row.field);
  }
}

export async function preparePdf(
  m: Mod,
  d: Draft,
  bytes: Uint8Array,
  options: ExportOptions,
): Promise<Report> {
  if (
    d.lock.digest !== m.lock.digest ||
    !m.flows.nodes.some((n) => n.id === d.node && n.type === "end")
  )
    throw Error("PDF_VERSION");
  const rows = projectFields(m, d, options);
  if (!rows.some((r) => r.included)) throw Error("请至少选择一个字段。");
  const pdf = await PDFDocument.load(m.template.slice(), {
    updateMetadata: false,
  }).catch(() => {
    throw Error("无法读取 PDF 模板，请检查规则包。");
  });
  const pages = inspectTemplate(pdf);
  const form = pdf.getForm();
  const result: Report = {
    issues: [],
    locations: new Map(),
    sizes: new Map(),
    appendices: [],
  };
  const originals = pdf.getPageCount();
  const expected: ExpectedField[] = [];
  function issue(field: string, message: string, code = "PDF_MAPPING") {
    result.issues.push({ field, message, code });
  }
  const fields = form.getFields();
  const names = new Set<string>();
  for (const f of fields) {
    const name = f.getName();
    if (names.has(name)) issue(name, "模板字段名称重复。");
    names.add(name);
    if (rows.some((r) => r.field === name)) {
      if (
        (f instanceof PDFTextField && f.getText()) ||
        (f instanceof PDFCheckBox && f.isChecked())
      ) {
        issue(name, "请使用未预填的空白模板。");
      }
    } else {
      if (f.isRequired()) issue(name, "必填字段没有绑定数据。");
      else if (
        !(f instanceof PDFTextField
          ? !f.getText()
          : f instanceof PDFCheckBox && !f.isChecked())
      )
        issue(name, "模板含未映射的预填内容或不支持的字段。");
    }
  }
  pdf.registerFontkit(fontkit);
  // Embed one complete face so readers can type other characters after export.
  const font = await pdf.embedFont(bytes, {
    subset: false,
    customName:
      pdfFontFile(rows) === "form-wide.ttf"
        ? "TCWFormWideSC-Regular"
        : "TCWFormSC-Regular",
  });
  const support = new Set(font.getCharacterSet());
  // Fontkit includes the format 4 cmap end marker, which points to .notdef.
  support.delete(0xffff);
  const dict = form.acroForm.dict;
  const resource = (parent: PDFDict, key: string) => {
    const name = PDFName.of(key);
    const obj = parent.lookupMaybe(name, PDFDict) ?? pdf.context.obj({});
    parent.set(name, obj);
    return obj;
  };
  resource(resource(dict, "DR"), "Font").set(PDFName.of(font.name), font.ref);
  const da = "/" + font.name + " 14 Tf 0.08 0.15 0.22 rg";
  dict.set(PDFName.of("DA"), PDFString.of(da));
  dict.delete(PDFName.of("NeedAppearances"));

  // Dotted PDF field names reserve their full ancestor chain. Never create
  // an independent continuation under another field's partial name.
  const reserved = new Set([...names].map((n) => n.split(".")[0]));
  function write(
    field: PDFTextField,
    value: string,
    layout: { size: number; appearance: string },
  ) {
    const name = field.getName();
    result.sizes.set(name, layout.size);
    field.setText(value);
    // Only the appearance gets CJK line breaks. /V and MaxLen use the original.
    field.acroField.setValue(PDFHexString.fromText(layout.appearance));
    const appearance = da.replace("14 Tf", layout.size + " Tf");
    field.acroField.setDefaultAppearance(appearance);
    // A widget-level default can override the fitted font on a shared field.
    for (const w of field.acroField.getWidgets())
      if (
        w.dict !== field.acroField.dict &&
        w.getDefaultAppearance() !== undefined
      )
        w.setDefaultAppearance(appearance);
    field.updateAppearances(font);
    field.acroField.setValue(PDFHexString.fromText(value));
    expected.push({ field: name, value, readOnly: field.isReadOnly() });
  }

  for (const row of rows) {
    const name = row.field;
    const field = form.getFieldMaybe(name);
    if (!field) {
      issue(name, "模板中找不到对应字段。");
      continue;
    }
    const locations = widgetLocations(field, pages);
    if (
      !locations.length ||
      locations.length !== field.acroField.getWidgets().length
    ) {
      issue(name, "字段缺少可见的页面控件。");
      continue;
    }
    result.locations.set(name, locations);
    if (row.skipped && field.isRequired()) {
      issue(name, "当前路线无法填写模板的必填字段，请联系 MOD 作者调整绑定。");
      continue;
    }
    if (
      row.missing ||
      (field.isRequired() &&
        (!row.included || (typeof row.value === "string" && !row.value.trim())))
    ) {
      issue(name, "缺少必填值，请检查角色或恢复勾选。");
      continue;
    }
    if (row.readOnly) field.enableReadOnly();
    else if (field.isReadOnly()) {
      issue(name, "模板为只读，请在映射中确认只读属性。");
      continue;
    }
    if (typeof row.value === "boolean") {
      if (!(field instanceof PDFCheckBox)) {
        issue(name, "模板中应为复选框。");
        continue;
      }
      if (row.value) field.check();
      else field.uncheck();
      field.updateAppearances();
      expected.push(row);
      continue;
    }
    if (!(field instanceof PDFTextField)) {
      issue(name, "模板中应为文本框。");
      continue;
    }
    const value = row.value;
    const missing = [
      ...new Set(
        [...value].filter(
          (c) => c !== "\n" && c !== "\r" && !support.has(c.codePointAt(0)!),
        ),
      ),
    ];
    if (missing.length) {
      issue(
        name,
        "字体缺字 · " +
          missing.slice(0, 6).join(" ") +
          "，请换字或取消导出此项。",
        "PDF_FONT_MISSING",
      );
      continue;
    }
    // Image-based sheets may use thousands of PDF units for one paper page.
    const pageScale = Math.min(
      ...locations.map((l) => {
        const { width, height } = pdf.getPage(l.page - 1).getSize();
        return Math.min(
          Math.min(width, height) / 612,
          Math.max(width, height) / 792,
        );
      }),
    );
    const scale = pageScale > 2 ? pageScale : 1;
    const layout = fit(field, value, font, scale);
    if (layout) {
      write(field, value, layout);
      continue;
    }
    const max = field.getMaxLength();
    const limited = max !== undefined && value.length > max;
    if (row.type !== "text" || row.overflow !== "appendix" || !row.included) {
      issue(
        name,
        limited
          ? "超出表单长度限制（" + max + "）。"
          : "文字溢出，缩至最小字号仍放不下。请缩短文字或减少换行。",
        "PDF_OVERFLOW",
      );
      continue;
    }
    const first = pdf.getPageCount() + 1;
    const chunks = appendixParts(
      value,
      font,
      maxAppendixPages - (first - 1 - originals),
    );
    if (!chunks?.length) {
      issue(
        name,
        "附页合计最多 " + maxAppendixPages + " 页。请缩短正文或减少换行。",
        "PDF_APPENDIX_LIMIT",
      );
      continue;
    }
    const last = first + chunks.length - 1;
    const reference = appendixMarkers(first, last)
      .map((marker) => ({ marker, layout: fit(field, marker, font, scale) }))
      .find((x) => x.layout);
    if (!reference?.layout) {
      issue(
        name,
        "原框放不下附页页码。请缩短正文或让作者改用更大的文本框。",
        "PDF_APPENDIX_MARKER",
      );
      continue;
    }
    const original = [...new Set(locations.map((l) => l.page))].sort(
      (a, b) => a - b,
    );
    const appendix: Appendix = {
      field: name,
      marker: reference.marker,
      original,
      reason: limited ? "length" : "area",
      entries: [],
    };
    const index = result.appendices.push(appendix);
    write(field, reference.marker, reference.layout);
    for (const [i, chunk] of chunks.entries()) {
      const part = i + 1;
      const id = appendixName(reserved, index, part);
      const dest = addAppendixPage(pdf, font, support, {
        name: id,
        label: row.label,
        origin: original[0],
        index,
        part,
        count: chunks.length,
        readOnly: !!row.readOnly,
      });
      const page = first + i;
      const widget = dest.acroField.getWidgets()[0];
      const loc = widgetLocations(dest, new Map([[widget.dict, page]]));
      if (loc.length !== 1) throw Error("附页控件生成失败 · " + name);
      result.locations.set(id, loc);
      appendix.entries.push({ field: id, page });
      write(dest, chunk.value, { size: 12, appearance: chunk.appearance });
    }
  }
  if (result.issues.length) return result;
  const output = await pdf.save({
    updateFieldAppearances: false,
    useObjectStreams: false,
  });
  await verify(output, expected, result);
  return { ...result, bytes: output };
}

export async function fill(m: Mod, d: Draft, bytes: Uint8Array) {
  const result = await preparePdf(m, d, bytes, preset(m));
  if (!result.bytes) {
    const issue = result.issues[0];
    throw Error([issue.code, issue.field, issue.message].join(" "));
  }
  return result.bytes;
}
