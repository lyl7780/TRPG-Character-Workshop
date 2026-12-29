import { it, expect } from "vitest";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { PDFName, PDFDocument } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { pdfFontFile } from "../src/pdfFont";
import { loadMod } from "../src/loader";
import { appearanceLines, preparePdf } from "../src/pdf";
import { preset, pdfFilename, projectFields } from "../src/pdfPlan";
import { complete } from "./scenario";
import { project } from "../src/engine";

const mod = await loadMod(readFileSync("public/starlight.trpgmod"));
const face = readFileSync("public/form.ttf");
const draft = complete(mod);

it("keeps shared shapes addressable by their own Unicode values in both editable PDF fonts", () => {
  for (const data of [face, readFileSync("public/form-wide.ttf")]) {
    const font = fontkit.create(data);
    const ids = new Set<number>();
    const supported = font.characterSet.filter((cp) => cp !== 0xffff);
    for (const cp of supported) ids.add(font.glyphForCodePoint(cp).id);
    expect(ids.has(0)).toBe(false);
    expect(ids.size).toBe(supported.length);
    expect(font.glyphForCodePoint(0x4eba).id).not.toBe(
      font.glyphForCodePoint(0x2f08).id,
    );
  }
});
it("selects exactly the extended glyphs in the shipped faces", () => {
  const basic = new Set(fontkit.create(face).characterSet);
  const wide = new Set(
    fontkit.create(readFileSync("public/form-wide.ttf")).characterSet,
  );
  expect([...basic].every((c) => wide.has(c))).toBe(true);
  const choose = (value: string, included = true, skipped = false) =>
    pdfFontFile([{ value, included, skipped }]);
  const mismatches: number[] = [];
  for (let c = 0; c <= 0xffff; c++) {
    const extended = choose(String.fromCharCode(c)) === "form-wide.ttf";
    if (extended !== (wide.has(c) && !basic.has(c))) mismatches.push(c);
  }
  expect(mismatches).toEqual([]);
  expect(choose("蘇瀾", false)).toBe("form.ttf");
  expect(choose("蘇瀾", true, true)).toBe("form.ttf");
  expect(choose("🌕")).toBe("form.ttf");
  expect(choose("林澈 · Éva")).toBe("form.ttf");
  expect(choose("蘇瀾 · Éva")).toBe("form-wide.ttf");
});

it("chooses a font after applying exclusions, routes and export-only edits", () => {
  const edits = new Map([["Hero.Name", "蘇瀾·Éva"]]);
  const use = (options: ReturnType<typeof preset>) =>
    pdfFontFile(projectFields(mod, draft, { ...options, edits }));
  expect(use(preset(mod))).toBe("form-wide.ttf");
  expect(use(preset(mod, true))).toBe("form.ttf");
  expect(use({ ...preset(mod), excluded: new Set(["Hero.Name"]) })).toBe(
    "form.ttf",
  );
  edits.set("Hero.Name", "小满·Zoë");
  expect(use(preset(mod))).toBe("form.ttf");
});

it("keeps middle dots, accented names and uncommon Han editable and still rejects unsupported glyphs", async () => {
  const destination = "南湾 · 木栈桥尽头的蓝色信箱";
  const output = async (name: string) => {
    const options = {
      ...preset(mod),
      edits: new Map([
        ["Hero.Name", name],
        ["Hero.Story", destination],
      ]),
    };
    const file = pdfFontFile(projectFields(mod, draft, options));
    return preparePdf(mod, draft, readFileSync("public/" + file), options);
  };
  for (const name of ["小满·Zoë", "蘇瀾·Éva", "珮祐燁龘"]) {
    const report = await output(name);
    expect(report.issues).toEqual([]);
    const form = (await PDFDocument.load(report.bytes!)).getForm();
    expect(form.getTextField("Hero.Name").getText()).toBe(name);
    expect(form.getTextField("Hero.Name").isReadOnly()).toBe(false);
    expect(form.getTextField("Hero.Story").getText()).toBe(destination);
  }
  const sentinel = await output("测试\uffff");
  expect(sentinel.issues[0].code).toBe("PDF_FONT_MISSING");
  expect(sentinel.bytes).toBeUndefined();
  const failed = await output("蘇瀾🌕");
  expect(failed.issues).toHaveLength(1);
  expect(failed.issues[0].code).toBe("PDF_FONT_MISSING");
  expect(failed.issues[0].message).toContain("🌕");
  expect(failed.issues[0].message).not.toContain("蘇瀾");
  expect(failed.bytes).toBeUndefined();
}, 20000);

it("wraps CJK punctuation with adjacent text without dropping explicit breaks or splitting characters", () => {
  const lines = (s: string, width = 4) => appearanceLines(s, width, () => 1);
  expect(lines("远行手记。")).toEqual(["远行手", "记。"]);
  expect(lines("翻开了《手记》")).toEqual(["翻开了", "《手记》"]);
  expect(lines("山  海\r\n\r\n🌙星")).toEqual(["山  海", "", "🌙星"]);
  expect(lines("风。", 1)).toEqual(["风", "。"]);
  expect(lines("雨", 0)).toBeUndefined();
  expect(appearanceLines("A月光", 3, (c) => (c === "A" ? 1 : 2))).toEqual([
    "A月",
    "光",
  ]);
});

it("A10 omits text before serialization, including edits, and clears deselected checkboxes and numbers", async () => {
  const d = structuredClone(draft);
  d.inputs.story = "私密备注 TCW772";
  d.snapshot = project(mod, d);
  const start = structuredClone(d);
  const share = preset(mod, true);
  const reference = await preparePdf(mod, draft, face, share);
  mkdirSync("output/pdf", { recursive: true });
  writeFileSync("output/pdf/share-reference.pdf", reference.bytes!);
  const options = {
    excluded: new Set([...share.excluded, "Hero.Observer", "Skill.Observe"]),
    edits: new Map([
      ["Hero.Name", "隐藏姓名"],
      ["Hero.Story", "存档备注"],
    ]),
  };
  const a = await preparePdf(mod, d, face, options);
  const b = await preparePdf(mod, draft, face, {
    ...options,
    edits: new Map(),
  });
  expect(a.issues).toEqual([]);
  expect(Buffer.from(a.bytes!).equals(Buffer.from(b.bytes!))).toBe(true);
  expect(d).toEqual(start);
  const form = (await PDFDocument.load(a.bytes!)).getForm();
  for (const name of ["Hero.Name", "Hero.Story", "Skill.Observe"])
    expect(form.getTextField(name).getText() ?? "").toBe("");
  expect(form.getCheckBox("Hero.Observer").isChecked()).toBe(false);
  expect(form.getTextField("Skill.Note").getText()).toBe("3");
  expect(form.getTextField("Skill.Note").isReadOnly()).toBe(true);
});

it("combines missing glyph, overflow and mapping errors without offering partial bytes", async () => {
  const m = structuredClone(mod);
  m.pdf.bindings[1].field = "Absent";
  m.pdf.bindings[2].field = "Hero.Inspiration";
  const result = await preparePdf(m, draft, face, {
    excluded: new Set(),
    edits: new Map([
      ["Hero.Name", "🌕"],
      ["Hero.Story", "山\n".repeat(10)],
    ]),
  });
  expect(result.bytes).toBeUndefined();
  expect(result.issues.map((x) => x.code)).toEqual([
    "PDF_FONT_MISSING",
    "PDF_MAPPING",
    "PDF_MAPPING",
    "PDF_OVERFLOW",
  ]);
});

it("fits long text and handles a shared parent with two widgets on different pages", async () => {
  const pdf = await PDFDocument.load(mod.template);
  const text = pdf.getForm().createTextField("Repeated");
  for (const page of [pdf.getPage(0), pdf.addPage([595, 842])])
    text.addToPage(page, { x: 300, y: 20, width: 80, height: 33 });
  const m = structuredClone(mod);
  m.pdf.bindings.push({ field: "Repeated", type: "text", source: "name" });
  m.template = await pdf.save();
  const value = "天文台观星员";
  const report = await preparePdf(m, draft, face, {
    excluded: new Set(),
    edits: new Map([["Repeated", value]]),
  });
  expect(report.issues).toEqual([]);
  expect(report.locations.get("Repeated")?.map((l) => l.page)).toEqual([1, 2]);
  expect(report.sizes.get("Repeated")).toBeLessThan(14);
  const field = (await PDFDocument.load(report.bytes!))
    .getForm()
    .getTextField("Repeated");
  expect(field.getText()).toBe(value);
  expect(field.acroField.getWidgets()).toHaveLength(2);
});

it("fits compact fields across scaled pages, honors widget overrides, and never drops long or blank text", async () => {
  const pdf = await PDFDocument.load(mod.template);
  const form = pdf.getForm();
  const page = pdf.addPage([6120, 7920]);
  const compact = form.createTextField("Compact");
  for (const y of [220, 410])
    compact.addToPage(page, {
      x: 140,
      y,
      width: 160,
      height: 102,
      borderWidth: 0,
    });
  compact.acroField.getWidgets()[1].setDefaultAppearance("/Helv 240 Tf 0 g");
  const blank = form.createTextField("SmallBlank");
  blank.addToPage(page, {
    x: 350,
    y: 250,
    width: 50,
    height: 30,
    borderWidth: 0,
  });
  const m = structuredClone(mod);
  m.pdf.bindings.push(
    ...["Compact", "SmallBlank"].map((field) => ({
      type: "text" as const,
      field,
      source: "story",
    })),
  );
  m.template = await pdf.save({ updateFieldAppearances: false });
  const render = (value: string) =>
    preparePdf(m, draft, face, {
      excluded: new Set(),
      edits: new Map([
        ["Compact", value],
        ["SmallBlank", ""],
      ]),
    });
  const output = await render("12");
  expect(output.issues).toEqual([]);
  const size = output.sizes.get("Compact")!;
  expect(size).toBeGreaterThanOrEqual(80);
  expect(size).toBeLessThanOrEqual(100);
  const saved = (await PDFDocument.load(output.bytes!)).getForm();
  const f = saved.getTextField("Compact");
  expect(f.getText()).toBe("12");
  expect(f.acroField.getWidgets()[1].getDefaultAppearance()).toContain(
    size + " Tf",
  );
  expect(saved.getTextField("SmallBlank").getText() ?? "").toBe("");
  const overflow = await render("123456789");
  expect(overflow.issues).toEqual([
    expect.objectContaining({ field: "Compact", code: "PDF_OVERFLOW" }),
  ]);
  expect(overflow.bytes).toBeUndefined();
});

it("blocks missing widgets, required unbound fields, XFA and embedded attachments", async () => {
  const pdf = await PDFDocument.load(mod.template);
  const extra = pdf.getForm().createTextField("Unmapped");
  extra.enableRequired();
  pdf.getPage(0).node.delete(PDFName.of("Annots"));
  const report = await preparePdf(
    { ...mod, template: await pdf.save() },
    draft,
    face,
    preset(mod),
  );
  expect(report.bytes).toBeUndefined();
  expect(report.issues).toHaveLength(7);
  const xfa = await PDFDocument.load(mod.template);
  xfa.getForm().acroForm.dict.set(PDFName.of("XFA"), xfa.context.obj([]));
  await expect(
    preparePdf(
      { ...mod, template: await xfa.save({ updateFieldAppearances: false }) },
      draft,
      face,
      preset(mod),
    ).then((r) => r.issues),
  ).rejects.toThrow("AcroForm");
  const attached = await PDFDocument.load(mod.template);
  await attached.attach(new Uint8Array([1, 2]), "archive.bin");
  await expect(
    preparePdf(
      { ...mod, template: await attached.save() },
      draft,
      face,
      preset(mod),
    ).then((r) => r.issues),
  ).rejects.toThrow("附件");
});
it("respects hidden, adjusted and unmapped names in PDF filenames", () => {
  const m = structuredClone(mod);
  const file = (opts = preset(m)) =>
    pdfFilename(m, projectFields(m, draft, opts), 1, draft, opts.share);
  expect(file()).toBe("林澈-星灯档案-V1.pdf");
  expect(
    pdfFilename(m, projectFields(m, draft, preset(m)), 1, draft, false, true),
  ).toBe("林澈-星灯档案-v1.0.0-V1.pdf");
  const hidden = projectFields(m, draft, {
    ...preset(m),
    excluded: new Set(["Hero.Name"]),
  });
  expect(pdfFilename(m, hidden, 1, draft, false, true)).toBe(
    "角色卡-分享-V1.pdf",
  );
  expect(file({ ...preset(m), excluded: new Set(["Hero.Name"]) })).toBe(
    "角色卡-分享-V1.pdf",
  );
  m.pdf.bindings = m.pdf.bindings.filter((b) => b.type !== "text");
  expect(file()).toBe("林澈-星灯档案-V1.pdf");
  expect(file(preset(m, true))).toBe("角色卡-分享-V1.pdf");
});
