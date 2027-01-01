import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { PDFDocument, PDFName, PDFStream } from "pdf-lib";
import { unzipSync, zipSync, strToU8, strFromU8 } from "fflate";
import { voyageBook, voyageRoutes } from "../examples/cases/voyage";
import { preparePdf, templateInfo } from "../src/pdf";
import { preset } from "../src/pdfPlan";
import { textPages } from "../src/pdfText";
import { maxAppendixPages } from "../src/pdfAppendix";
import {
  compile,
  fromMod,
  packProject,
  unpackProject,
} from "../src/studio/project";
import { bindField, setAppendix } from "../src/studio/mappingData";
import { validate } from "../src/loader";
import { parse } from "../src/contracts";
import { releaseChanges } from "../src/ruleChanges";

const font = readFileSync("public/form.ttf");
it("keeps the policy on rebind to text, drops it for numeric destinations, and rejects bypassing the spec or field type", async () => {
  const p = voyageBook(),
    d = p.def;
  const old = await compile(p);
  const { fields } = await templateInfo(p.template);
  const notes = fields.find((f) => f.name === "Notes")!;
  expect(notes).toMatchObject({ multiline: true, maxLength: 48 });
  setAppendix(d, "Listen", true);
  expect(d.manifest.specVersion).toBe("0.2.33");
  setAppendix(d, "Notes", true);
  expect(d.manifest.specVersion).toBe("0.2.34");
  const next = await compile(unpackProject(packProject(p)));
  expect((await fromMod(next.bytes)).def.pdf).toEqual(d.pdf);
  expect(
    releaseChanges(old.mod, next.mod).find((x) => x.label === "Notes")?.detail,
  ).toContain("开启长文附页");
  const get = () => d.pdf.bindings.find((b) => b.field === "Notes")!;
  bindField(d, notes, "item");
  expect(get()).toMatchObject({ source: "item", overflow: "appendix" });
  bindField(d, notes, "listen");
  expect(get()).not.toHaveProperty("overflow");
  Object.assign(get(), { overflow: "appendix" });
  expect(() => validate(d)).toThrow("只有文本映射");
  expect(() => packProject(p)).toThrow("只有文本映射");
  Object.assign(get(), { overflow: "truncate" });
  expect(() => parse("pdf", "pdf.json", d.pdf)).toThrow();
  const files = unzipSync(packProject(voyageBook(true)));
  const raw = JSON.parse(strFromU8(files["project.json"]));
  raw.def.manifest.specVersion = "0.2.33";
  expect(() =>
    unpackProject(
      zipSync({ ...files, "project.json": strToU8(JSON.stringify(raw)) }),
    ),
  ).toThrow("0.2.34");
});

it("separates visual wraps from exact CRLF, blank lines, astral characters, whitespace and boundary punctuation", () => {
  const input = " 甲乙丙，丁\r\n\r\n第一节\n跨行  𠮷\r完\n";
  const chunks = textPages(input, 4, () => 1, 2, 6)!;
  expect(chunks.length).toBeGreaterThan(1);
  expect(chunks.map((c) => c.value).join("")).toBe(input);
  expect(chunks.every((c) => c.appearance.split("\n").length <= 2)).toBe(true);
  expect(chunks[0].appearance).toBe(" 甲乙\n丙，丁");
  expect(textPages("12\r\n34\r\n", 2, () => 1, 2, 1)).toEqual([
    { value: "12\r\n34\r\n", appearance: "12\n34" },
  ]);
  expect(textPages("1234567", 1, () => 1, 3, 2)).toBeUndefined();
  expect(textPages("x", 2, () => 1, 0, 2)).toBeUndefined();
  expect(textPages("x", 2, () => 1, 2, 0)).toBeUndefined();
});
it("adds a reference only when needed, never changes a legacy form or snapshot and preserves the original form and first-page metadata", async () => {
  const { mod, voyages } = await voyageRoutes(true);
  const before = structuredClone(voyages[2].t.draft);
  const { mod: old, voyages: legacy } = await voyageRoutes(false);
  const rejected = await preparePdf(old, legacy[2].t.draft, font, preset(old));
  expect(rejected.issues).toMatchObject([
    { field: "Notes", code: "PDF_OVERFLOW" },
  ]);
  expect(rejected.bytes).toBeUndefined();
  const normal = await preparePdf(mod, voyages[0].t.draft, font, preset(mod));
  expect(normal.appendices).toEqual([]);
  const short = await PDFDocument.load(normal.bytes!);
  expect(short.getPageCount()).toBe(1);
  expect(short.getForm().getTextField("Notes").getText()).toBe(
    voyages[0].t.draft.snapshot.values.notes,
  );
  const report = await preparePdf(mod, voyages[2].t.draft, font, preset(mod));
  expect(report.issues).toEqual([]);
  expect(report.appendices).toMatchObject([
    {
      field: "Notes",
      marker: "详见第 2 页",
      reason: "length",
      original: [1],
      entries: [{ page: 2 }],
    },
  ]);
  const saved = await PDFDocument.load(report.bytes!);
  expect(saved.getPageCount()).toBe(2);
  const form = saved.getForm(),
    field = form.getTextField(report.appendices[0].entries[0].field);
  expect(form.getTextField("Notes").getMaxLength()).toBe(48);
  expect(form.getTextField("Notes").getText()).toBe("详见第 2 页");
  expect(form.getCheckBox("Pilot").isChecked()).toBe(true);
  expect(form.getTextField("Listen").isReadOnly()).toBe(true);
  expect(form.acroForm.dict.has(PDFName.of("NeedAppearances"))).toBe(false);
  expect(field.isReadOnly()).toBe(false);
  expect(field.isMultiline()).toBe(true);
  expect(field.getText()).toBe(before.snapshot.values.notes);
  expect(
    field.acroField.getWidgets()[0].getAppearances()?.normal,
  ).toBeInstanceOf(PDFStream);
  expect(voyages[2].t.draft).toEqual(before);
  expect(mod.template).toEqual(voyageBook().template);
}, 16000);

it("preserves dense Chinese soft wraps without inserting line breaks and the exact source across editable multi-page fields", async () => {
  const { mod, voyages } = await voyageRoutes(true);
  const value =
    "返航时观察白塔，穿过浅滩。".repeat(145) + "\r\n\r\n" + "末尾\n".repeat(16);
  const report = await preparePdf(mod, voyages[1].t.draft, font, {
    ...preset(mod),
    edits: new Map([["Notes", value]]),
  });
  const doc = await PDFDocument.load(report.bytes!);
  const fields = report.appendices[0].entries;
  expect(fields.length).toBeGreaterThan(1);
  expect(
    fields.map((f) => doc.getForm().getTextField(f.field).getText()).join(""),
  ).toBe(value);
  expect(fields.map((f) => report.locations.get(f.field)![0].page)).toEqual(
    fields.map((_, i) => i + 2),
  );
  const second = doc.getForm().getTextField(fields[1].field).getText();
  doc.getForm().getTextField(fields[0].field).setText("OK");
  const reopened = await PDFDocument.load(
    await doc.save({ updateFieldAppearances: false }),
  );
  expect(reopened.getForm().getTextField(fields[1].field).getText()).toBe(
    second,
  );
});

it("keeps omitted and unselected export edits out of every page and reports missing glyphs without fallback", async () => {
  const { mod, voyages } = await voyageRoutes(true),
    d = voyages[2].t.draft;
  const edits = new Map([["Notes", "不应导出".repeat(40)]]);
  for (const options of [
    preset(mod, true),
    { ...preset(mod), excluded: new Set(["Notes"]) },
  ]) {
    const report = await preparePdf(mod, d, font, { ...options, edits });
    expect(report.appendices).toEqual([]);
    const doc = await PDFDocument.load(report.bytes!);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getForm().getTextField("Notes").getText() ?? "").toBe("");
    expect(doc.getForm().getFields()).toHaveLength(8);
  }
  edits.set("Notes", "🌌".repeat(50));
  const missing = await preparePdf(mod, d, font, { ...preset(mod), edits });
  expect(missing.issues[0].code).toBe("PDF_FONT_MISSING");
  expect(missing.appendices).toHaveLength(0);
  expect(missing.bytes).toBeUndefined();
});

it("honors shared widgets, the shorter field cap, existing names, read-only fields and exact page references for multiple notes", async () => {
  const { mod, voyages } = await voyageRoutes(true);
  const doc = await PDFDocument.create(),
    form = doc.getForm(),
    a = doc.addPage(),
    b = doc.addPage();
  const add = (field: string, y: number, count: number) => {
    const item = form.createTextField(field);
    item.setMaxLength(count);
    item.addToPage(a, { x: 42, y, width: 280, height: 36 });
    return item;
  };
  add("Shared", 610, 11).addToPage(b, {
    x: 42,
    y: 510,
    width: 140,
    height: 32,
  });
  add("Crowded", 490, 80);
  add("TCW_Appendix_1_1", 320, 7);
  add("TCW_Appendix_2_1.inside", 250, 7);
  mod.template = await doc.save();
  mod.pdf.bindings = [
    {
      type: "text",
      field: "Shared",
      source: "notes",
      readOnly: true,
      overflow: "appendix",
    },
    { type: "text", field: "Crowded", source: "item", overflow: "appendix" },
  ];
  const report = await preparePdf(mod, voyages[2].t.draft, font, {
    ...preset(mod),
    edits: new Map([["Crowded", "首日\n返航"]]),
  });
  expect(report.issues).toEqual([]);
  expect(report.appendices).toMatchObject([
    { original: [1, 2], entries: [{ page: 3, field: "TCW_Appendix_1_1_1" }] },
    {
      original: [1],
      reason: "area",
      entries: [{ page: 4, field: "TCW_Appendix_2_1_1" }],
    },
  ]);
  const saved = (await PDFDocument.load(report.bytes!)).getForm();
  expect(saved.getTextField("Shared").acroField.getWidgets()).toHaveLength(2);
  expect(saved.getTextField("TCW_Appendix_1_1_1").isReadOnly()).toBe(true);
  expect(saved.getTextField("TCW_Appendix_2_1_1").getText()).toBe("首日\n返航");
  expect(saved.getTextField("Crowded").getText()).toBe("详见第 4 页");
});

it("stops if even the marker cannot fit or the entire document exceeds the appendix count, without partial downloads", async () => {
  const { mod, voyages } = await voyageRoutes(true);
  const doc = await PDFDocument.load(mod.template);
  doc.getForm().getTextField("Notes").setMaxLength(1);
  mod.template = await doc.save();
  const result = await preparePdf(mod, voyages[2].t.draft, font, preset(mod));
  expect(result.bytes).toBeUndefined();
  expect(result.issues[0]).toMatchObject({
    field: "Notes",
    code: "PDF_APPENDIX_MARKER",
  });
  const limit = await preparePdf(mod, voyages[2].t.draft, font, {
    ...preset(mod),
    edits: new Map([["Notes", "一\n".repeat(60 * maxAppendixPages)]]),
  });
  expect(limit.bytes).toBeUndefined();
  expect(limit.issues[0].code).toBe("PDF_APPENDIX_LIMIT");
});
