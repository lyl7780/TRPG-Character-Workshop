import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import { fieldRoom, checkSave } from "../src/contracts";
import { create, dispatch, verifyDraft, type Action } from "../src/engine";
import {
  checkBindings,
  templateInfo,
  preparePdf,
  type TemplateField,
} from "../src/pdf";
import { preset } from "../src/pdfPlan";
import { validate, loadMod } from "../src/loader";
import {
  blankProject,
  startWithForm,
  starterProject,
  starters,
} from "../src/studio/start";
import { packCharacter, unpackCharacter, verifyBackup } from "../src/backup";
import { sourceTable } from "../src/data";
import { rollRules } from "../src/mechanics";
import { sheetIssues, visibleSections } from "../src/characterSheet";
import { missingSources, sheetFromPages } from "../src/studio/cardDesign";
import { changeFieldType, createControl } from "../src/studio/components";
import {
  formControlCount,
  formSettings,
  itemFor,
  availableName,
  prepareFormBatch,
  type FormItem,
} from "../src/studio/formBatch";
import {
  packProject,
  unpackProject,
  compile,
  mainPath,
  insertFormPage,
  fromMod,
} from "../src/studio/project";
import { newTable, addRecord } from "../src/studio/records";
import { formFixture } from "./formFixture";

const bytes = await formFixture();
const info = await templateInfo(bytes);
const item = (key: string) => itemFor(info.fields.find((f) => f.name === key)!);
const fields = () => info.fields.map(itemFor);
const basic = () => startWithForm(bytes);
const attach = () => {
  const base = blankProject();
  base.template = bytes;
  base.def.pdf.mode = "editable";
  return base;
};
function rows(count: number, checkbox = false) {
  const fields: TemplateField[] = Array.from({ length: count }, (_, i) => ({
    name: "R." + i,
    checkbox,
    pages: [1],
    locations: [{ page: 1, rect: [0, 0, 80, 24] }],
    readOnly: false,
    required: false,
  }));
  return { info: { fields, pageCount: 1 }, items: fields.map(itemFor) };
}

it("builds mixed controls without touching the template or the current draft and round-trips the exact plan", async () => {
  const p = await basic(),
    initial = structuredClone(p),
    cfg = formSettings(p.def, "profile");
  const items = fields();
  items.find((r) => r.field === "Traveler.Name")!.kind = "name";
  items.find((r) => r.field === "Roll")!.kind = "roll";
  items.find((r) => r.field === "Tag")!.label = " 标签 ";
  const plan = prepareFormBatch(p, info, items, {
    ...cfg,
    expression: "2d8+1",
    rerolls: 2,
    highest: true,
  });
  expect(p).toEqual(initial);
  expect(plan.next.template).toBe(p.template);
  expect(plan).toMatchObject({
    groups: 2,
    options: 3,
    inputs: 2,
    rolls: 1,
    controls: 5,
    newPages: 0,
    versionChanged: false,
  });
  expect(
    formControlCount(
      items,
      new Map(info.fields.map((f) => [f.name, f])),
      "free",
    ),
  ).toBe(5);
  const d = plan.next.def;
  expect(d.pdf.bindings).toHaveLength(7);
  expect(d.pdf.bindings).toContainEqual({
    field: "Traveler.Name",
    source: "name",
    type: "text",
    readOnly: false,
  });
  expect(availableName(d)).toBeUndefined();
  const target = (key: string) =>
    d.pdf.bindings.find((b) => b.field === key)!.source;
  expect(d.model.fields.find((f) => f.id === target("Tag"))).toMatchObject({
    type: "text",
    limit: 6,
    label: "标签",
    required: false,
  });
  expect(d.model.fields.find((f) => f.id === target("Details"))).toMatchObject({
    limit: 500,
  });
  expect(d.pages[0].components).toContainEqual({
    type: "input",
    bind: target("Details"),
    wide: true,
  });
  expect(d.pdf.bindings.find((b) => b.field === "Roll")).toMatchObject({
    type: "integer",
    readOnly: true,
  });
  expect(rollRules(d.rules)[0]).toMatchObject({
    expression: "2d8+1",
    rerolls: 2,
    keep: "highest",
  });
  expect(sourceTable(d, target("Mark.1"))!.rows.map((r) => r.name)).toEqual([
    "Mark.1",
    "Mark.2",
  ]);
  expect(target("Mark.2")).not.toBe(target("Mark.3"));
  const copy = unpackProject(packProject(plan.next));
  expect(copy.def).toEqual(d);
  const packed = await compile(copy);
  await checkBindings(packed.mod);
  expect((await fromMod(packed.bytes)).def.pdf).toEqual(d.pdf);
});

it("starts from an empty canvas and splices multiple pages before the next step with intact back links", async () => {
  const p = attach();
  const cfg = { ...formSettings(p.def, ""), pageSize: 1, title: "资料" };
  const first = prepareFormBatch(
    p,
    info,
    [item("Traveler.Name"), item("Details")],
    cfg,
  );
  expect(first.name).toBe("Traveler.Name");
  expect(first.newPages).toBe(2);
  const original = structuredClone(first.next.layout);
  const batch = prepareFormBatch(
    first.next,
    info,
    [item("Tag"), item("Mark.3"), item("Mark.1")],
    { ...cfg, after: first.next.def.flows.start, title: "中间" },
  );
  const d = batch.next.def;
  expect(d.pages.map((pg) => pg.title)).toEqual([
    "资料 · 1",
    "中间 · 1",
    "中间 · 2",
    "中间 · 3",
    "资料 · 2",
  ]);
  const path = mainPath(d);
  expect(path).toHaveLength(6);
  expect(path.at(-1)?.type).toBe("end");
  for (let i = 1; i < 5; i++)
    expect(path[i]).toMatchObject({
      out: { back: path[i - 1].id, confirm: path[i + 1].id },
    });
  expect(batch.next.layout).toMatchObject(original);
  await expect(compile(batch.next)).resolves.toBeDefined();
});
it("protects existing bindings, limits, group names and duplicate picks even for a stale preview", async () => {
  const p = await basic(),
    cfg = formSettings(p.def, "profile");
  const name = { ...item("Traveler.Name"), kind: "name" as const };
  const build = (chosen: FormItem[], overrides: Partial<typeof cfg> = {}) =>
    prepareFormBatch(p, info, chosen, { ...cfg, ...overrides });
  expect(() => build([])).toThrow("选择");
  expect(() => build([item("Tag"), item("Tag")])).toThrow("重复");
  expect(() => build([{ ...item("Tag"), field: "unknown" }])).toThrow("找不到");
  expect(() => build([{ ...item("Tag"), kind: "option" }])).toThrow("类型");
  expect(() => build([name, { ...item("Tag"), kind: "name" }])).toThrow("复用");
  expect(() => build([{ ...item("Tag"), label: "  " }])).toThrow("名称");
  expect(() =>
    build([{ ...item("Tag"), kind: "roll" }], { expression: "1d" }),
  ).toThrow("公式");
  expect(() =>
    build([{ ...item("Roll"), kind: "roll" }], { rerolls: 21 }),
  ).toThrow("重掷");
  expect(() => build([name, item("Tag")], { page: "no" })).toThrow("失效");
  expect(() => build([item("Tag")], { page: "", after: "no" })).toThrow(
    "插入位置",
  );
  expect(() => build([item("Tag")], { page: "", pageSize: 0 })).toThrow("每页");
  const chosen = [item("Mark.1"), item("Mark.2")];
  expect(() => build(chosen, { group: " " })).toThrow("名称");
  expect(() => build(chosen.map((r) => ({ ...r, label: "同名" })))).toThrow(
    "重名",
  );
  expect(() => build(chosen, { mode: "limit", max: 3 })).toThrow("最多选择");
  const one = build([name]);
  expect(one.pages).toHaveLength(0);
  expect(() => prepareFormBatch(one.next, info, [name], cfg)).toThrow(
    "已有绑定",
  );
  expect(() =>
    prepareFormBatch(one.next, info, [{ ...item("Tag"), kind: "name" }], cfg),
  ).toThrow("复用");
  expect(p.def.pdf.bindings).toEqual([]);
  const old = JSON.stringify(p.def);
  expect(() => build(chosen, { page: "", pageSize: 121 })).toThrow();
  expect(JSON.stringify(p.def)).toEqual(old);
});

it("applies single, limited and free selection across pages without altering earlier user tables", async () => {
  const p = await basic();
  const table = newTable(p.def, "已有");
  addRecord(table, "保留");
  const cfg = { ...formSettings(p.def, ""), group: "已有" };
  const choices = fields().filter((f) => f.kind === "option");
  const single = prepareFormBatch(p, info, choices, {
    ...cfg,
    mode: "single",
    required: true,
  });
  const multi = prepareFormBatch(p, info, choices, {
    ...cfg,
    mode: "limit",
    max: 2,
  });
  expect(single.groups).toBe(1);
  expect(single.next.def.tables.collections?.[1].name).toBe("已有 2");
  expect(single.next.def.model.fields[1].required).toBe(true);
  expect(single.next.def.model.fields[1]).not.toHaveProperty("maxSelections");
  expect(multi.next.def.model.fields[1]).toMatchObject({
    required: false,
    maxSelections: 2,
  });
  expect(p.def.tables.collections).toEqual([table]);
  const bulk = rows(241, true);
  const free = prepareFormBatch(p, bulk.info, bulk.items, cfg);
  expect(free.groups).toBe(3);
  expect(
    free.next.def.tables.collections!.slice(1).map((t) => t.rows.length),
  ).toEqual([120, 120, 1]);
  expect(free.next.def.model.fields.slice(1, 3)).toMatchObject([
    { maxSelections: 120 },
    { maxSelections: 120 },
  ]);
  const tooMany = rows(501, true);
  expect(() =>
    prepareFormBatch(p, tooMany.info, tooMany.items, {
      ...cfg,
      mode: "single",
    }),
  ).toThrow("500 项");
  while (p.def.tables.collections!.length < 120) newTable(p.def, "资料");
  expect(() => prepareFormBatch(p, info, choices, cfg)).toThrow("120 张");
});

it("respects required PDF routes in both existing and newly inserted pages", () => {
  const base = starterProject(starters.find((s) => s.name === "条件分支")!);
  base.template = bytes;
  base.def.pdf.mode = "editable";
  const cross = base.def.pages.find((pg) => pg.id === "cross")!;
  const node = base.def.flows.nodes.find(
    (n) => n.type === "page" && n.page === cross.id,
  )!;
  const config = formSettings(base.def, cross.id);
  const items = [item("Traveler.Name")];
  expect(() => prepareFormBatch(base, info, items, config)).toThrow("所有路线");
  expect(() =>
    prepareFormBatch(base, info, items, {
      ...config,
      page: "",
      after: node.id,
    }),
  ).toThrow("所有路线");
  const next = prepareFormBatch(base, info, items, {
    ...config,
    page: base.def.pages[0].id,
  }).next;
  expect(next.def.model.fields.at(-1)).toMatchObject({
    required: true,
    type: "text",
  });
  expect(base.def.pdf.bindings).toHaveLength(0);
});

it("requires 0.2.17 only beyond 120 fields and blocks downgrades in both archived and published data", async () => {
  const p = attach();
  const a = rows(121);
  const config = { ...formSettings(p.def, ""), pageSize: 120 };
  const prev = prepareFormBatch(p, a.info, a.items.slice(0, 120), config).next;
  expect(prev.def.manifest.specVersion).toBe("0.2.4");
  const next = prepareFormBatch(p, a.info, a.items, config).next;
  expect(next.def.manifest.specVersion).toBe("0.2.17");
  expect(next.def.pages.map((pg) => pg.components.length)).toEqual([120, 1]);
  const files = unzipSync(packProject(next)),
    json = JSON.parse(strFromU8(files["project.json"]));
  json.def.manifest.specVersion = "0.2.16";
  files["project.json"] = strToU8(JSON.stringify(json));
  expect(() => unpackProject(zipSync(files))).toThrow("0.2.17");
  const mod = unzipSync((await compile(next)).bytes);
  mod["manifest.json"] = strToU8(JSON.stringify(json.def.manifest));
  await expect(loadMod(zipSync(mod))).rejects.toThrow("0.2.17");
  next.def.manifest.specVersion = "0.2.16";
  expect(() => validate(next.def)).toThrow("0.2.17");
  expect(() => packProject(next)).toThrow();
});

it("bounds text and rule fields independently at 500 and 120, including conversions and full pages", () => {
  const p = attach(),
    a = rows(501),
    cfg = { ...formSettings(p.def, ""), pageSize: 120 };
  expect(() => prepareFormBatch(p, a.info, a.items, cfg)).toThrow("500 个");
  const full = prepareFormBatch(p, a.info, a.items.slice(0, 500), cfg).next;
  expect(fieldRoom(full.def, "input")).toBe(0);
  expect(() => createControl(full.def, "input")).toThrow("上限");
  changeFieldType(full.def, full.def.model.fields[1].id, "choice");
  expect(full.def.model.fields[1].type).toBe("choice");
  const dice = a.items
    .slice(0, 121)
    .map((r) => ({ ...r, kind: "roll" as const }));
  expect(() => prepareFormBatch(p, a.info, dice, cfg)).toThrow("掷骰与选项");
  const max = prepareFormBatch(
    p,
    a.info,
    [...dice.slice(0, 120), a.items[120]],
    cfg,
  ).next;
  const d = max.def;
  expect(fieldRoom(d, "input")).toBe(379);
  expect(fieldRoom(d, "roll")).toBe(0);
  const text = d.model.fields.at(-1)!;
  changeFieldType(d, text.id, "choice");
  expect(d.model.fields.at(-1)?.type).toBe("text");
  expect(() =>
    prepareFormBatch(max, a.info, [a.items[121]], {
      ...cfg,
      page: d.pages[0].id,
    }),
  ).toThrow("还可放置 0");
  expect(() =>
    prepareFormBatch(p, a.info, a.items.slice(0, 120), { ...cfg, pageSize: 1 }),
  ).toThrow("节点");
  d.model.fields[d.model.fields.length - 1] = {
    id: text.id,
    type: "choice",
    label: "超限",
    required: false,
  };
  expect(() => validate(d)).toThrow("掷骰与选项");
  expect(() => packProject(max)).toThrow();
});
it("keeps cards generated from pages editable without duplicating reused values or losing data after 32 groups", () => {
  const p = attach(),
    a = rows(500);
  const ready = prepareFormBatch(p, a.info, a.items, {
    ...formSettings(p.def, ""),
    pageSize: 5,
  }).next;
  const d = ready.def;
  d.pages[2].components.push(d.pages[0].components[1]);
  const extra = insertFormPage(ready, "复用", d.flows.start);
  extra.components.push(d.pages[0].components[2]);
  for (let i = 0; i < 120; i++)
    addRecord(newTable(d, "全表 " + i, "numbers"), "记录 " + i);
  const before = JSON.stringify(d);
  const sheet = sheetFromPages(d);
  expect(JSON.stringify(d)).toBe(before);
  expect(sheet.sections.length).toBeLessThanOrEqual(32);
  expect(sheet.sections[0]).toMatchObject({
    layout: "spotlight",
    wide: true,
    items: [{ source: d.model.nameField }],
  });
  expect(sheet.sections[0]).not.toHaveProperty("title");
  expect(
    sheet.sections.every((s) => !!s.hideEmpty && s.items.length <= 500),
  ).toBe(true);
  const keys = sheet.sections.flatMap((s) =>
    s.items.map((i) => i.kind + ":" + i.source),
  );
  expect(new Set(keys).size).toBe(620);
  expect(keys.length).toBe(620);
  expect(missingSources(d, sheet)).toEqual([]);
  d.model.sheet = sheet;
  expect(sheetIssues(d)).toEqual([]);
  expect(unpackProject(packProject(ready)).def.model.sheet).toEqual(sheet);
});
it("plays a generated large MOD, restores the saved character and verifies text and checkboxes in a reopened PDF", async () => {
  const bytes = await formFixture(123),
    info = await templateInfo(bytes),
    p = await startWithForm(bytes);
  const items = info.fields.map(itemFor);
  items.find((i) => i.field === "Traveler.Name")!.kind = "name";
  items.find((i) => i.field === "Roll")!.kind = "roll";
  const cfg = {
    ...formSettings(p.def, ""),
    expression: "1d8",
    highest: true,
    page: "",
    pageSize: 30,
  };
  const project = prepareFormBatch(p, info, items, cfg).next;
  project.def.model.sheet = sheetFromPages(project.def);
  const { mod, bytes: pack } = await compile(
    unpackProject(packProject(project)),
  );
  await checkBindings(mod);
  const source = (name: string) =>
    mod.pdf.bindings.find((b) => b.field === name)!.source;
  let state = create(mod, "long");
  const rolls = [6, 3];
  function send(a: Action) {
    state = dispatch(
      mod,
      state,
      {
        ...a,
        draftId: state.draftId,
        actionId: "go-" + state.revision,
        expectedRevision: state.revision,
      },
      () => rolls.shift()!,
    ).draft;
  }
  for (const pg of mod.pages) {
    for (const c of pg.components) {
      if (c.type === "input" && c.bind === source("Traveler.Name"))
        send({
          action: "input.set",
          payload: { target: c.bind, value: "石青" },
        });
      if (c.type === "input" && c.bind === source("Entry.122"))
        send({ action: "input.set", payload: { target: c.bind, value: "A4" } });
      if (c.type === "roll")
        for (const action of ["roll", "reroll"] as const)
          send({ action, payload: { target: c.bind } });
      if (c.type === "choice")
        send({
          action: "choice.set",
          payload: {
            target: c.bind,
            value: sourceTable(mod, c.bind)!.rows[0].id,
          },
        });
    }
    send({ action: "exit", payload: { port: "confirm" } });
    expect(checkSave(state)).toBe(true);
    verifyDraft(mod, state);
  }
  const copy = unpackCharacter(packCharacter(state, true, pack));
  await verifyBackup(copy, pack);
  expect(copy.draft.snapshot.fields).toHaveLength(129);
  const sections = visibleSections(mod, mod.model.sheet!, copy.draft);
  expect(sections[0].values[0].value).toBe("石青");
  expect(sections.flatMap((s) => s.values).map((v) => v.value)).toEqual([
    "石青",
    "6",
    "Mark.1",
    "Mark.3",
    "A4",
  ]);
  const file = await preparePdf(
    mod,
    copy.draft,
    readFileSync("public/form.ttf"),
    preset(mod),
  );
  expect(file.issues).toEqual([]);
  const form = (await PDFDocument.load(file.bytes!)).getForm();
  expect(form.getTextField("Traveler.Name").getText()).toBe("石青");
  expect(form.getTextField("Entry.122").getText()).toBe("A4");
  expect(form.getTextField("Roll").getText()).toBe("6");
  expect(form.getTextField("Roll").isReadOnly()).toBe(true);
  expect(form.getCheckBox("Mark.1").isChecked()).toBe(true);
  expect(form.getCheckBox("Mark.2").isChecked()).toBe(false);
  expect(form.getCheckBox("Mark.3").isChecked()).toBe(true);
}, 20000);
