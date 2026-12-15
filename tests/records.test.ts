import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { type Mod } from "../src/contracts";
import {
  create,
  verifyDraft,
  dispatch,
  type Draft,
  type Action,
  project,
} from "../src/engine";
import { loadMod, validate } from "../src/loader";
import {
  characterName,
  numericRows,
  selectedText,
  sourceTable,
  selection,
  optionsFor,
  optionKey,
  cellText,
  dataIssue,
} from "../src/data";
import { packCharacter, unpackCharacter, verifyBackup } from "../src/backup";
import { projectFields, preset, pdfFilename } from "../src/pdfPlan";
import {
  compile,
  packProject,
  unpackProject,
  checkProject,
  fromMod,
} from "../src/studio/project";
import { starterProject, starters } from "../src/studio/start";
import {
  readRows,
  addRecord,
  newTable,
  tableUses,
  rowUses,
  upgradeTables,
  bindTable,
  optionUses,
} from "../src/studio/records";
import {
  createControl,
  changeFieldType,
  removeDefinition,
} from "../src/studio/components";
import { bindField, mappingSources, sourceId } from "../src/studio/mappingData";
import { templateInfo } from "../src/pdf";
import { complete } from "./scenario";

const step = (m: Mod, d: Draft, action: Action) =>
  dispatch(
    m,
    d,
    {
      ...action,
      draftId: d.draftId,
      expectedRevision: d.revision,
      actionId: "action" + d.revision,
    },
    () => 3,
  ).draft;
const pick = (target: string, value: string): Action => ({
  action: "choice.set",
  payload: { target, value },
});
const name: Action = {
  action: "input.set",
  payload: { target: "name", value: "明溪" },
};
const confirm: Action = { action: "exit", payload: { port: "confirm" } };
function shared() {
  const p = starterProject(starters[1]),
    d = p.def;
  const n = newTable(d, "里程", "numbers", "miles");
  const r = addRecord(n, "行程");
  r.id = "length";
  r.base = 3;
  d.rules.effects.push(
    { field: "first", source: "river", target: "length", add: 5 },
    { field: "other", source: "river", target: "length", add: 2 },
  );
  d.rules.modifiers = [
    {
      id: "test",
      label: "路径",
      selected: { field: "other", row: "wood" },
      when: "base >= 3",
      amount: "3",
      target: "length",
    },
  ];
  return p;
}
it("writes neutral table and rule documents with no placeholder tables, primary role, dice or allocation rules", async () => {
  const p = starterProject(starters[0]);
  const { mod, bytes } = await compile(p),
    files = unzipSync(bytes);
  expect(JSON.parse(strFromU8(files[mod.manifest.files.tables]))).toEqual({
    collections: [],
  });
  expect(JSON.parse(strFromU8(files[mod.manifest.files.rules]))).toEqual({
    rolls: [],
    pools: [],
    effects: [],
    validation: { id: "required" },
  });
  expect(mod.manifest.specVersion).toBe("0.2.4");
  expect(mod.model.fields).toHaveLength(1);
  expect(mod.model.subtitleField).toBeUndefined();
  expect((await compile(unpackProject(packProject(p)))).mod.lock.digest).toBe(
    mod.lock.digest,
  );
  expect((await compile(await fromMod(bytes))).mod.manifest.version).toBe(
    "1.0.1",
  );
});
it("scopes bonuses, conditions, limits, toggles and backups to the selected field even for the same row", async () => {
  const p = shared();
  const { mod: m, bytes } = await compile(p);
  let d = step(m, create(m, "save"), name);
  expect(() => step(m, d, confirm)).toThrow("首选路线");
  expect(() => step(m, d, pick("first", "length"))).toThrow("CHOICE_INVALID");
  d = step(m, d, pick("first", "river"));
  expect(d.snapshot.values.length).toBe(8);
  d = step(m, d, pick("other", "river"));
  expect(d.snapshot.values.length).toBe(10);
  d = step(m, d, pick("other", "wood"));
  expect(d.snapshot.values.length).toBe(13);
  expect(d.snapshot.values.other).toBe("沿河、穿林");
  expect(d.snapshot.skills[0].sources.map((x) => x.field)).toEqual([
    "first",
    "other",
    undefined,
  ]);
  expect(() => step(m, d, pick("other", "hill"))).toThrow("CHOICE_LIMIT");
  d = step(m, d, pick("other", "river"));
  expect(d.snapshot.values.length).toBe(11);
  d = step(m, d, pick("first", "hill"));
  expect(d.snapshot.values.length).toBe(6);
  d = step(m, d, { action: "choice.clear", payload: { target: "other" } });
  expect(d.snapshot.values.length).toBe(3);
  d = step(m, d, pick("other", "river"));
  d = step(m, step(m, d, confirm), confirm);
  verifyDraft(m, d);
  const backup = unpackCharacter(packCharacter(d, true, bytes));
  expect(backup.draft.picks).toEqual({ other: ["river"] });
  expect((await verifyBackup(backup, bytes)).lock.digest).toBe(m.lock.digest);
  expect(characterName(backup.draft.snapshot)).toBe("明溪");
  const invalidPicks: Record<string, string[]>[] = [
    { other: ["river", "river"] },
    { other: ["river", "wood", "hill"] },
    { first: ["river"] },
    { other: ["length"] },
    { unknown: ["wood"] },
  ];
  for (const picks of invalidPicks) {
    const forged: Draft = { ...d, picks };
    forged.snapshot = project(m, forged);
    expect(() => verifyDraft(m, forged)).toThrow("SAVE_INPUT_INVALID");
  }
});
it("exports each field independently as checkboxes, display text and typed column values", async () => {
  const p = shared(),
    d = p.def;
  p.template = readFileSync("examples/starlight/pdf/standard.pdf");
  d.pdf.mode = "editable";
  const fields = (await templateInfo(p.template)).fields;
  const bind = (name: string, id: string) =>
    bindField(
      d,
      fields.find((f) => f.name === name)!,
      id,
    );
  bind("Hero.Name", "name");
  bind("Hero.Story", "other");
  bind("Hero.Inspiration", "other:days");
  bind("Hero.Observer", "other:river");
  expect(
    mappingSources(d)
      .checks.filter((c) => c.name === "沿河")
      .map((o) => o.id),
  ).toEqual(["first:river", "other:river"]);
  expect(d.pdf.bindings.map(sourceId)).toEqual([
    "name",
    "other",
    "other:days",
    "other:river",
  ]);
  const { mod: m } = await compile(p);
  let x = step(m, step(m, create(m, "pdf"), name), pick("first", "river"));
  x = step(m, x, pick("other", "wood"));
  expect(projectFields(m, x, preset(m)).map((r) => r.value)).toEqual([
    "明溪",
    "穿林",
    "4",
    false,
  ]);
  x = step(m, x, pick("other", "river"));
  expect(projectFields(m, x, preset(m)).map((r) => r.value)).toEqual([
    "明溪",
    "穿林、沿河",
    "4、2",
    true,
  ]);
  expect(projectFields(m, x, preset(m, true)).map((r) => r.value)).toEqual([
    "",
    "",
    "",
    true,
  ]);
  const masked = { ...preset(m), excluded: new Set(["Hero.Observer"]) };
  expect(projectFields(m, x, masked)[3].value).toBe(false);
  expect(d.pdf.bindings[3]).toMatchObject({ source: "other", equals: "river" });
  const before = optionUses(d, "other");
  expect(before).toHaveLength(4);
  const t = newTable(d, "去处");
  addRecord(t, "海边");
  bindTable(d, "other", t.id);
  expect(d.rules.effects.map((e) => e.field)).toEqual(["first"]);
  expect(d.rules.modifiers).toEqual([]);
  expect(d.pdf.bindings.map(sourceId)).toEqual(["name", "other"]);
  expect(sourceTable(d, "first")?.rows).toHaveLength(3);
  expect(checkProject(d)).toBe("");
});
it("can select scored records and remove or replace a selector without removing the shared source", async () => {
  const p = shared(),
    d = p.def;
  bindTable(d, "other", "miles");
  expect(optionsFor(d, "other").map((r) => r.id)).toEqual(["length"]);
  expect(optionKey("other", "length")).toBe("other:length");
  const c = d.pages[0].components.pop()!;
  removeDefinition(d, c);
  expect(d.model.fields.find((f) => f.id === "other")).toBeUndefined();
  expect(numericRows(d)).toHaveLength(1);
  expect(d.rules.effects.map((e) => e.field)).toEqual(["first"]);
  expect(tableUses(d, d.tables.collections![1])).toEqual([]);
  expect(checkProject(d)).toBe("");
  const control = createControl(d, "choice");
  d.pages[0].components.push(control);
  expect(checkProject(d)).toContain("数据表");
  if (control.type !== "choice") throw Error();
  bindTable(d, control.bind, "miles");
  const { mod } = await compile(p);
  const s = step(mod, create(mod, "test"), pick(control.bind, "length"));
  expect(s.snapshot.values[control.bind]).toBe("行程");
  expect(s.snapshot.values.length).toBe(3);
});
it("accepts arbitrary typed columns and linked tables, rejects invalid rows, duplicate IDs, wrong references and invalid display fields", async () => {
  const p = shared(),
    d = p.def;
  const table = newTable(d, "集市", "records", "market");
  table.columns = [
    { id: "cost", label: "花费", type: "integer" },
    { id: "shared", label: "可共享", type: "boolean" },
    { id: "note", label: "备注", type: "text", shown: false },
    { id: "road", label: "位置", type: "reference", table: "routes" },
  ];
  const text = "风铃\t沿岸小店\t-9\t否\t内部\t沿河\n纸鸢\t\t0\t是\t\thill";
  const rows = readRows(d, table, text);
  expect(rows[0].values).toEqual({
    cost: -9,
    shared: false,
    note: "内部",
    road: "river",
  });
  expect(rows[1].values).toEqual({ cost: 0, shared: true, road: "hill" });
  table.rows = rows;
  expect(
    rowUses(d, d.tables.collections![0], d.tables.collections![0].rows[0]),
  ).toContain("集市 · 风铃 / 位置");
  expect(cellText(d, rows[0], table.columns[1])).toBe("否");
  expect(cellText(d, rows[1], table.columns[0])).toBe("0");
  expect(cellText(d, rows[0], table.columns[3])).toBe("沿河");
  const a = sourceTable(d, "first")!.rows[0];
  a.name = "沿岸";
  expect(cellText(d, rows[0], table.columns[3])).toBe("沿岸");
  expect(() => readRows(d, table, "记录\t\t-1.1")).toThrow("整数");
  expect(() => readRows(d, table, "记录\t\t1\t错误")).toThrow("是或否");
  expect(() => readRows(d, table, "记录\t\t1\ttrue\t\t无")).toThrow("关联记录");
  expect(rows).toHaveLength(2);
  rows[1].archived = true;
  bindTable(d, "other", table.id);
  const { mod } = await compile(unpackProject(packProject(p)));
  expect(optionsFor(mod, "other")).toHaveLength(1);
  expect(() =>
    step(mod, create(mod, "save"), pick("other", rows[1].id)),
  ).toThrow("CHOICE_INVALID");
  expect(
    selectedText(
      mod,
      { inputs: {}, picks: { other: [rows[0].id] } },
      "other",
      "road",
    ),
  ).toBe("沿岸");
  expect(mappingSources(mod).texts.some((t) => t.id === "other:note")).toBe(
    false,
  );
  table.rows[0].values!.cost = "9";
  expect(dataIssue(d)).toContain("类型不匹配");
  table.rows[0].values!.cost = 9;
  a.archived = true;
  expect(dataIssue(d)).toContain("关联已失效");
  delete a.archived;
  table.rows.push(rows[0]);
  expect(dataIssue(d)).toContain("标识重复");
  table.rows.pop();
  d.model.nameField = "other";
  expect(() => validate(d)).toThrow("nameField");
  delete d.model.nameField;
  d.model.subtitleField = "absent";
  expect(() => validate(d)).toThrow("subtitleField");
});
it("uses only the declared text field for titles and export filenames regardless of field order", async () => {
  const p = shared(),
    d = p.def;
  d.model.fields.push(d.model.fields.shift()!);
  const { mod: m } = await compile(p);
  const s = step(m, step(m, create(m, "names"), pick("first", "hill")), name);
  expect(characterName(s.snapshot)).toBe("明溪");
  expect(pdfFilename(m, [], 1, s)).toMatch(/^明溪-/);
  expect(pdfFilename(m, [], 1, s, true)).not.toContain("明溪");
  delete d.model.nameField;
  const { mod: m2 } = await compile(p);
  const state = step(
    m2,
    step(m2, create(m2, "names"), pick("first", "hill")),
    name,
  );
  expect(characterName(state.snapshot)).toBe("未命名角色");
  expect(pdfFilename(m2, [], 1, state)).not.toMatch(/明溪|越岭/);
});
it("upgrades editor copies once and leaves old package bytes, locked saves and source IDs intact", async () => {
  const bytes = readFileSync("public/starlight.trpgmod");
  const legacy = await loadMod(bytes);
  const final = complete(legacy);
  const backup = packCharacter(final, true, bytes);
  const p = await fromMod(bytes);
  const d = p.def;
  d.rules.modifiers = [
    {
      id: "criterion",
      label: "旧条件",
      identity: "identity.observer",
      when: "spent >= 1",
      amount: "1",
      target: "skill.observe",
    },
  ];
  upgradeTables(d);
  const once = structuredClone(d);
  upgradeTables(d);
  expect(d).toEqual(once);
  expect(d.model.nameField).toBe("name");
  expect(d.model.subtitleField).toBe("identity");
  expect(d.rules.effects[0]).toMatchObject({
    source: "identity.observer",
    field: "identity",
  });
  expect(d.rules.modifiers?.[0].selected).toEqual({
    field: "identity",
    row: "identity.observer",
  });
  expect(legacy.tables.choices).toHaveLength(2);
  expect(legacy.tables.collections).toBeUndefined();
  const { mod: m } = await compile(p);
  expect(m.pdf.bindings).toEqual(legacy.pdf.bindings);
  expect(numericRows(m)).toEqual(legacy.tables.skills);
  expect(project(m, final).skills[0].total).toEqual(
    final.snapshot.skills[0].total + 1,
  );
  expect(
    (await verifyBackup(unpackCharacter(backup), bytes)).lock.digest,
  ).toEqual(legacy.lock.digest);
});
it("enforces strict wire formats and rejects inconsistent version declarations", async () => {
  const p = shared(),
    d = p.def;
  const { bytes } = await compile(p);
  const files = unzipSync(bytes);
  const mutate = (path: string, patch: Record<string, unknown>) =>
    loadMod(
      zipSync({
        ...files,
        [path]: strToU8(
          JSON.stringify({ ...JSON.parse(strFromU8(files[path])), ...patch }),
        ),
      }),
    );
  await expect(
    mutate(d.manifest.files.rules, { choice: "first" }),
  ).rejects.toThrow("MOD_SCHEMA");
  await expect(mutate(d.manifest.files.tables, { skills: [] })).rejects.toThrow(
    "MOD_SCHEMA",
  );
  await expect(
    mutate("manifest.json", { specVersion: "0.2.3" }),
  ).rejects.toThrow();
  d.rules.effects[0].field = "name";
  expect(() => validate(d)).toThrow("effects");
  d.rules.effects.shift();
  selection(d, "other")!.table = "absent";
  expect(() => validate(d)).toThrow("fields");
  selection(d, "other")!.table = "routes";
  d.rules.modifiers![0].selected!.row = "length";
  expect(() => validate(d)).toThrow("selected");
});
it("keeps automatic pool membership within the chosen numeric table as records are added and verifies saves against that boundary", async () => {
  const p = starterProject(starters[0]),
    d = p.def;
  const first = newTable(d, "成长", "numbers", "growth");
  const other = newTable(d, "消耗", "numbers", "cost");
  addRecord(first, "进度");
  const excluded = addRecord(other, "时间");
  const c = createControl(d, "pool");
  d.pages[0].components.push(c);
  d.rules.pool.table = first.id;
  d.rules.pool.budget = 4;
  const added = addRecord(first, "经验");
  const { mod: m, bytes } = await compile(p);
  expect(
    JSON.parse(strFromU8(unzipSync(bytes)[m.manifest.files.rules])).pools[0],
  ).toMatchObject({ table: "growth", budget: 4 });
  const spend = (target: string): Action => ({
    action: "allocation.set",
    payload: { pool: m.rules.pool.id, target, amount: 4 },
  });
  const state = step(m, create(m, "pool"), name);
  expect(() => step(m, state, spend(excluded.id))).toThrow(
    "ALLOCATION_INVALID",
  );
  const final = step(m, step(m, state, spend(added.id)), confirm);
  expect(final.snapshot.values[added.id]).toBe(4);
  expect(final.snapshot.values[excluded.id]).toBe(0);
  expect(tableUses(d, first)).toContain("点数池 · 点数池");
  const forged = { ...state, ledger: { [excluded.id]: 4 } };
  forged.snapshot = project(m, forged);
  expect(() => verifyDraft(m, forged)).toThrow("SAVE_ALLOCATION_INVALID");
  d.rules.pool.targets = [{ skill: excluded.id }];
  expect(() => validate(d)).toThrow("targets");
  delete d.rules.pool.targets;
  d.rules.pool.table = "missing";
  expect(() => validate(d)).toThrow("table");
});
it("replaces every use of a text control in place, retains matching PDF links and preserves the source table", async () => {
  const p = starterProject(starters[0]),
    d = p.def;
  const component = createControl(d, "input");
  if (component.type !== "input") throw Error();
  const id = component.bind;
  d.pages[0].components.push({ ...component, wide: true });
  d.pages.push({ id: "another", title: "复用", components: [component] });
  d.pdf.bindings = [{ type: "text", source: id, field: "Hero.Name" }];
  changeFieldType(d, id, "choice");
  expect(d.pages.flatMap((p) => p.components).slice(1)).toEqual([
    { type: "choice", bind: id },
    { type: "choice", bind: id },
  ]);
  const table = newTable(d, "记录");
  const row = addRecord(table, "第一条");
  bindTable(d, id, table.id);
  d.pdf.bindings.push({
    type: "checkbox",
    field: "Hero.Observer",
    source: id,
    equals: row.id,
  });
  changeFieldType(d, id, "text");
  expect(d.pdf.bindings).toEqual([
    { type: "text", source: id, field: "Hero.Name" },
  ]);
  expect(d.tables.collections![0].rows).toEqual([row]);
  expect(d.pages.flatMap((p) => p.components).slice(1)).toEqual([
    component,
    component,
  ]);
});
it("keeps editable project archives neutral and restores an unfinished roll and incomplete record", () => {
  const p = shared(),
    d = p.def;
  d.pages[0].components.push(createControl(d, "roll"));
  d.rules.roll.expression = "";
  d.tables.collections![0].rows[0].name = "";
  const bytes = packProject(p);
  const doc = JSON.parse(strFromU8(unzipSync(bytes)["project.json"]));
  expect(doc.format).toBe("tcw.project/2");
  expect(Object.keys(doc.def.tables)).toEqual(["collections"]);
  expect(doc.def.rules).not.toHaveProperty("choice");
  expect(doc.def.rules.rolls).toHaveLength(1);
  expect(doc.def.rules.pools).toEqual([]);
  const draft = unpackProject(bytes);
  expect(draft.def.rules.roll.expression).toBe("");
  expect(draft.def.tables.collections).toEqual(d.tables.collections);
  expect(checkProject(draft.def)).toContain("骰点");
});
it("migrates old multiple option groups without routing later effects and modifiers to the first one", async () => {
  const p = await fromMod(readFileSync("public/starlight.trpgmod")),
    d = p.def;
  const c = createControl(d, "choice");
  if (c.type !== "choice") throw Error();
  d.pages[1].components.push(c);
  d.tables.choices.push({
    id: "second",
    name: "附加项",
    description: "附加说明",
    group: c.bind,
  });
  const target = d.tables.skills[0].id;
  d.rules.effects.push({ source: "second", target, add: 4 });
  d.rules.modifiers = [
    {
      id: "special",
      label: "附加条件",
      identity: "second",
      target,
      amount: "1",
      when: "base >= 0",
    },
  ];
  const before = await compile(p);
  upgradeTables(d);
  expect(d.rules.effects[1].field).toBe(c.bind);
  expect(d.rules.modifiers[0].selected?.field).toBe(c.bind);
  const after = await compile(unpackProject(packProject(p)));
  const state = { inputs: { [c.bind]: "second" }, ledger: {}, rolls: [] };
  expect(project(after.mod, state).skills[0].total).toBe(
    project(before.mod, state).skills[0].total,
  );
  expect(project(after.mod, state).skills[0].total).toBe(7);
});
it("enforces exact counts on page exits and blocks a minimum exceeding the live table size", async () => {
  const p = shared(),
    f = selection(p.def, "other")!;
  f.required = true;
  f.minSelections = 2;
  const { mod } = await compile(p);
  let d = step(mod, create(mod, "required"), name);
  d = step(mod, d, pick("first", "river"));
  d = step(mod, d, pick("other", "hill"));
  expect(() => step(mod, d, confirm)).toThrow("至少选择 2 项");
  d = step(mod, d, pick("other", "wood"));
  expect(step(mod, d, confirm).node).toBe("step1");
  f.maxSelections = 4;
  f.minSelections = 4;
  expect(checkProject(p.def)).toContain("至少需要 4 条");
  f.minSelections = 3;
  f.maxSelections = 2;
  expect(() => validate(p.def)).toThrow("fields");
});
