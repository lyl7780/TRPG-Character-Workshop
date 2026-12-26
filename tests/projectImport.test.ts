import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { strFromU8, strToU8, zipSync, unzipSync } from "fflate";
import {
  compile,
  fromMod,
  packProject,
  unpackProject,
  previewProject,
} from "../src/studio/project";
import { starters, starterProject, blankProject } from "../src/studio/start";
import {
  explainImport,
  prepareFile,
  type ImportProblem,
} from "../src/studio/fileImport";
import { SchemaProblem } from "../src/schemaProblem";
import { selection, sourceTable } from "../src/data";

const sample = () =>
  starterProject(starters.find((s) => s.name === "无放回抽取")!);
const name = "档案.trpgproject";
const file = (bytes: Uint8Array, n = name) =>
  new File([new Uint8Array(bytes)], n);
const legacy = readFileSync("public/starlight.trpgmod");
function change(
  data: Uint8Array,
  changes: Record<string, unknown>,
  part = "project.json",
) {
  const files = unzipSync(data);
  const raw = JSON.parse(strFromU8(files[part]));
  for (const [path, value] of Object.entries(changes)) {
    const keys = path.split("/"),
      last = keys.pop()!;
    const obj = keys.reduce((v, k) => v[k], raw);
    if (value === undefined) delete obj[last];
    else obj[last] = value;
  }
  files[part] = strToU8(JSON.stringify(raw));
  return zipSync(files);
}
const patch = (changes: Record<string, unknown>) =>
  change(
    packProject(sample()),
    Object.fromEntries(
      Object.entries(changes).map(([key, v]) => ["def/" + key, v]),
    ),
  );
async function failure(
  bytes: Uint8Array,
  filename = name,
): Promise<ImportProblem> {
  try {
    await prepareFile(file(bytes, filename));
  } catch (e) {
    return explainImport(e, filename);
  }
  throw Error("expected import to fail");
}

it("keeps legacy and current drafts, incomplete labels, PDF bytes and case-insensitive file types intact", async () => {
  const old = await fromMod(legacy);
  for (const p of [structuredClone(old), sample(), blankProject()]) {
    p.def.manifest.name = "";
    const bytes = packProject(p);
    const { project, fixes } = await prepareFile(
      file(bytes, "草稿.TRPGPROJECT"),
    );
    expect(fixes).toEqual([]);
    expect(project).toEqual(unpackProject(bytes));
    expect(project.def.manifest.name).toBe("");
    expect(project.template).toEqual(p.template);
  }
  expect((await prepareFile(file(legacy, "包.TRPGMOD"))).project.def).toEqual(
    old.def,
  );
});
it("only proposes deleting false optional switches, never data booleans, live settings, or original bytes", async () => {
  const p = sample(),
    d = p.def,
    table = sourceTable(d, "kit")!;
  table.columns.push({
    id: "archived",
    type: "boolean",
    label: "已交接",
    shown: false,
  });
  table.rows[0].values = { archived: false };
  selection(d, "cache")!.required = false;
  d.pdf.mode = "editable";
  p.template = readFileSync("examples/journey/record.pdf");
  d.pdf.bindings = [
    { type: "text", field: "Hero.Name", source: "name", readOnly: false },
  ];
  const bytes = change(packProject(p), {
    "def/model/sheet/sections/2/wide": false,
    "def/model/sheet/sections/2/details": false,
    "def/model/sheet/sections/2/hideEmpty": false,
    "def/model/sheet/sections/2/items/0/signed": false,
    "def/tables/collections/0/noAllocation": false,
    "def/tables/collections/0/rows/0/archived": false,
    "def/pages/0/components/0/wide": false,
  });
  const original = bytes.slice();
  expect(() => unpackProject(bytes)).toThrow(SchemaProblem);
  const { project, fixes } = previewProject(bytes);
  expect(fixes).toHaveLength(7);
  expect(fixes).toContain("/def/model/sheet/sections/2/wide");
  expect(fixes).toContain("/def/tables/collections/0/rows/0/archived");
  expect(bytes).toEqual(original);
  expect(project.template).toEqual(new Uint8Array(p.template));
  delete d.model.sheet!.sections[2].wide;
  expect(project.def).toEqual(d);
  expect(unpackProject(packProject(project))).toEqual(project);
  expect(() => unpackProject(bytes)).toThrow("MOD_SCHEMA");
});
it("refuses other invalid booleans even when a repairable switch is present", async () => {
  for (const key of [
    "model/fields/1/wide",
    "pages/0/components/1/wide",
    "model/sheet/sections/0/items/0/signed",
    "tables/collections/0/rows/1/invalid",
    "model/fields/1/deck/redraws",
  ]) {
    const broken = patch({ "pages/0/components/0/wide": false, [key]: false });
    expect((await failure(broken)).detail).toBe("project.json#/def/" + key);
  }
  const msg = await failure(
    patch({ "model/sheet/sections/0/hideEmpty": "false" }),
  );
  expect(msg.title).toContain("省略");
  expect(msg.where).toContain("成卡展示");
});
it("reports the correct choice, branch, group or binding variant without dumping record values", async () => {
  const cases: [string, unknown, string, string][] = [
    ["model/fields/1/deck/redraws", 21, "20", "行前装备"],
    [
      "model/fields/1/deck/redrawMode",
      "private-input",
      "single、either",
      "重抽方式",
    ],
    ["model/fields/1/deck/scope", "missing", "table、field", "牌堆范围"],
    ["model/fields/1/deck/empty", undefined, "缺少", "牌堆用尽"],
    ["model/fields/1/type", "xyz", "text、roll、choice", "类型"],
    ["model/fields/1/type", undefined, "缺少", "类型"],
    ["model/fields/0/limit", "12", "整数", "字数上限"],
    ["pages/0/components/1/bind", undefined, "缺少", "出发准备"],
    ["flows/nodes/2/when/expected", "private-input", "布尔值", "是否抽到补给"],
    ["flows/nodes/2/when/type", "private-input", "可用值", "类型"],
    ["model/sheet/sections/0/layout", "private-input", "spotlight", "展示方式"],
    ["tables/collections/1/rows/0/base", -3, "小于 0", "行装"],
    ["tables/collections/0/rows/1/description", 101, "文本", "绳索"],
    ["pdf/bindings/0/readOnly", "private-input", "布尔值", "只读"],
    ["pdf/bindings/0/type", "private-input", "checkbox", "类型"],
  ];
  for (const [key, value, reason, label] of cases) {
    const data = patch({
      "pdf/bindings": [{ field: "Name", source: "name", type: "text" }],
      [key]: value,
    });
    const issue = await failure(data);
    expect(issue.detail, key).toBe("project.json#/def/" + key);
    expect(issue.where, key).toContain(label);
    expect(issue.title, key).toContain(reason);
    if (/\/redraw(s|Mode)$/.test(key)) expect(issue.help).toContain("编辑抽牌");
    expect(JSON.stringify(issue)).not.toContain("private-input");
  }
});
it("keeps the canonical escaped pointer for additional properties and omits field contents", async () => {
  const issue = await failure(
    patch({ "model/fields/1/deck/foo~bar": "hidden-value" }),
  );
  expect(issue.detail).toBe("project.json#/def/model/fields/1/deck/foo~0bar");
  expect(issue.where).toContain("foo~bar");
  expect(JSON.stringify(issue)).not.toContain("hidden-value");
});
it("distinguishes missing, unreadable, unrecognized and incompatible project metadata", async () => {
  const src = packProject(sample());
  for (const result of [
    await failure(zipSync({ "other.json": strToU8("{}") })),
    await failure(
      zipSync({ "project.json": strToU8('{"hidden-key":"hidden-value"') }),
    ),
    await failure(zipSync({ "project.json": new Uint8Array([255, 254]) })),
  ]) {
    expect(result.detail).toBe("project.json");
    expect(JSON.stringify(result)).not.toContain("hidden");
  }
  expect((await failure(change(src, { format: "other" }))).detail).toBe(
    "project.json#/format",
  );
  expect(
    (await failure(change(src, { format: "tcw.project/1" }))).title,
  ).toContain("不匹配");
  expect(
    (await failure(patch({ "manifest/specVersion": "0.8.0" }))).help,
  ).toContain("0.2.20");
  expect((await failure(legacy)).title).toContain("MOD 清单");
});
it("keeps project format issues separate from a missing, corrupt or extraneous template", async () => {
  const plain = packProject(sample()),
    need = change(plain, { "def/pdf/mode": "editable" });
  const missing = await failure(need);
  expect(missing).toMatchObject({
    detail: "template.pdf",
    title: expect.stringContaining("缺少模板"),
  });
  const broken = await failure(
    zipSync({ ...unzipSync(need), "template.pdf": strToU8("not-a-pdf") }),
  );
  expect(broken.title).toContain("文件头");
  expect(
    (
      await failure(
        zipSync({ ...unzipSync(plain), "unused.pdf": strToU8("%PDF-") }),
      )
    ).detail,
  ).toBe("unused.pdf");
});
it("does not repair published packages, keeps MOD_SCHEMA diagnostics and names the failing part", async () => {
  const { bytes } = await compile(sample());
  const parts = sample().def.manifest.files;
  for (const [part, key, val] of [
    [parts.model, "sheet/sections/1/wide", false],
    [parts.model, "fields/1/deck/redraws", 26],
    [parts.tables, "collections/0/rows/0/archived", false],
    [parts.rules, "effects/0/add", "invalid"],
    ["manifest.json", "specVersion", "0.5.0"],
  ] as const) {
    const bad = change(bytes, { [key]: val }, part);
    await expect(fromMod(bad)).rejects.toThrow("MOD_SCHEMA");
    const issue = await failure(bad, "demo.trpgmod");
    expect(issue.detail, key).toBe(part + "#/" + key);
  }
  const bad = change(bytes, { "fields/1/table": "missing" }, parts.model);
  expect((await failure(bad, "demo.trpgmod")).detail).toContain("#");
  const files = unzipSync(bytes);
  delete files[parts.flows];
  expect((await failure(zipSync(files), "demo.trpgmod")).detail).toBe(
    parts.flows,
  );
  files[parts.flows] = strToU8("{");
  expect((await failure(zipSync(files), "demo.trpgmod")).title).toMatch(/JSON/);
});
it("routes role backups away from the project importer and handles common file selection errors", async () => {
  expect((await failure(new Uint8Array(), "sample.TRPGCHAR")).character).toBe(
    true,
  );
  expect((await failure(new Uint8Array(), "empty.trpgmod")).title).toContain(
    "为空",
  );
  expect((await failure(legacy, "bundle.zip")).help).toContain("解压");
  expect((await failure(new Uint8Array(12_000_001))).title).toContain("12 MB");
  expect((await failure(strToU8("sensitive garbage"))).title).toContain(
    "无法读取",
  );
});
it("identifies real prefilled text and checkboxes by name and page, without emitting the input or editing the file", async () => {
  const pdf = await PDFDocument.create(),
    a = pdf.addPage(),
    b = pdf.addPage(),
    form = pdf.getForm();
  const text = form.createTextField("Notes");
  text.addToPage(b);
  text.setText("do-not-copy-this");
  const box = form.createCheckBox("Symbols.2");
  box.addToPage(a);
  box.addToPage(b);
  box.check();
  const before = await pdf.save(),
    original = before.slice();
  const bad = await failure(before, "test.PDF");
  expect(bad.where).toBe("Notes（第 2 页）");
  expect(JSON.stringify(bad)).not.toContain("do-not-copy-this");
  expect(before).toEqual(original);
  text.setText("");
  expect((await failure(await pdf.save(), "test.pdf")).where).toBe(
    "Symbols.2（第 1、2 页）",
  );
  box.uncheck();
  const ready = await prepareFile(file(await pdf.save(), "test.PDF"));
  expect(ready.project.def.pdf.mode).toBe("editable");
});
it("offers specific next steps for flat documents, encrypted documents and invalid bytes", async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage();
  expect((await failure(await pdf.save(), "flat.pdf")).help).toContain(
    "AcroForm",
  );
  expect(
    explainImport(Error("input is encrypted"), "lock.pdf").title,
  ).toContain("受保护");
  expect((await failure(strToU8("private input"), "flat.pdf")).title).toContain(
    "无法解析",
  );
});
