import { expect, it } from "vitest";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { create, dispatch, verifyDraft, type Action } from "../src/engine";
import { packCharacter, unpackCharacter, verifyBackup } from "../src/backup";
import { numericRows, selection } from "../src/data";
import { eligible } from "../src/mechanics";
import { validate, loadMod } from "../src/loader";
import { compileModifier, type Modifier } from "../src/formula";
import { starterProject, starters } from "../src/studio/start";
import { createControl, createRollSet } from "../src/studio/components";
import { addRecord, newTable, rowUses } from "../src/studio/records";
import {
  compile,
  inspectProject,
  packProject,
  unpackProject,
  fromMod,
} from "../src/studio/project";
import {
  createConversions,
  conversionPreview,
  type Conversion,
} from "../src/studio/derive";
import { simpleRule, writeSimple } from "../src/studio/conditions";

function sample() {
  const p = starterProject(starters[0]);
  const d = p.def;
  const table = newTable(d, "原始值", "numbers");
  const a = addRecord(table, "辨路"),
    b = addRecord(table, "抄写");
  a.base = 8;
  b.base = 9;
  d.pages[0].components.push(createControl(d, "pool"));
  const pool = d.rules.pool;
  pool.budget = 6;
  const batch: Conversion = {
    table: table.id,
    rows: [b.id, a.id],
    name: "换算结果",
    suffix: "修正",
    baseline: "10",
    every: "2",
    rate: "1",
  };
  return { p, d, table, a, b, pool, batch };
}

it("builds ordinary rules in table order, protects named references, and excludes generated results from future allocation", async () => {
  const { p, d, table, a, b, batch, pool } = sample();
  const preview = conversionPreview(d, batch);
  expect(preview.items.map((i) => [i.label, i.sample])).toEqual([
    ["辨路修正", -1],
    ["抄写修正", -1],
  ]);
  expect(d.manifest.specVersion).toBe("0.2.4");
  const first = createConversions(d, batch);
  const results = d.tables.collections![1];
  expect(d.manifest.specVersion).toBe("0.2.6");
  expect(results.noAllocation).toBe(true);
  expect(d.rules.modifiers![0]).toMatchObject({
    id: first,
    sourceRecord: a.id,
    when: "1 == 1",
    amount: "floor((source - 10) / 2)",
  });
  expect(numericRows(d, undefined, "allocation").map((r) => r.id)).toEqual([
    a.id,
    b.id,
  ]);
  expect(eligible(d, pool, results.rows[0].id)).toBe(false);
  expect(eligible(d, pool, addRecord(table, "巡查").id)).toBe(true);
  expect(rowUses(d, table, a)).toContain("条件 · 辨路修正");
  a.name = "追踪";
  const { mod, bytes } = await compile(unpackProject(packProject(p)));
  expect((await fromMod(bytes)).def.rules.modifiers).toEqual(d.rules.modifiers);
  expect(mod.tables.collections![1]).toEqual(results);
  const initial = create(mod, "trial");
  expect(initial.snapshot.values[results.rows[0].id]).toBe(-1);
  const target = results.rows[0].id;
  expect(() =>
    dispatch(
      mod,
      initial,
      {
        actionId: "test",
        draftId: "trial",
        expectedRevision: 0,
        action: "allocation.set",
        payload: { pool: pool.id, target, amount: 1 },
      },
      () => 1,
    ),
  ).toThrow("ALLOCATION_INVALID");
  initial.ledger[target] = 1;
  expect(() => verifyDraft(mod, initial)).toThrow("SAVE_ALLOCATION_INVALID");
  pool.targets = [{ skill: target }];
  expect(() => validate(d)).toThrow("targets/0");
  delete pool.targets;
  pool.table = results.id;
  expect(() => validate(d)).toThrow("/table");
  delete results.noAllocation;
  expect(eligible(d, pool, target)).toBe(true);
  validate(d);
});

it("uses final values across a reversed dependency chain, preserves display order and verifies saved provenance after a refund", async () => {
  const { p, d, a, b, batch, pool } = sample();
  pool.pricing = [
    { from: 1, cost: 1 },
    { from: 3, cost: 2 },
  ];
  const page = d.pages[0];
  const choice = createControl(d, "choice");
  page.components.push(choice);
  const f = selection(d, d.model.fields.at(-1)!.id)!;
  const options = newTable(d, "路线");
  f.table = options.id;
  const short = addRecord(options, "直行"),
    long = addRecord(options, "绕路");
  d.rules.effects = [{ field: f.id, source: short.id, target: a.id, add: 2 }];
  createRollSet(d, page.id, [{ name: "起步", skill: a.id }], "1d6", 1, false);
  createConversions(d, { ...batch, rows: [a.id] });
  const mid = d.rules.modifiers![0].target;
  d.rules.modifiers!.push(
    {
      id: "extra",
      label: "额外",
      target: a.id,
      when: "paid >= 6",
      amount: "1",
    },
    {
      id: "gate",
      label: "连动",
      target: b.id,
      sourceRecord: mid,
      when: "source >= 3",
      amount: "source * 2",
    },
    {
      id: "second",
      label: "额外二",
      target: b.id,
      sourceRecord: a.id,
      when: "source == 19",
      amount: "1",
    },
  );
  d.tables.collections!.reverse();
  d.tables.collections!.at(-1)!.rows.reverse();
  const { mod, bytes } = await compile(p);
  let draft = create(mod, "player");
  const send = (action: Action) =>
    (draft = dispatch(
      mod,
      draft,
      {
        ...action,
        actionId: "step" + draft.revision,
        draftId: draft.draftId,
        expectedRevision: draft.revision,
      },
      () => 4,
    ).draft);
  const buy = (amount: number) =>
    send({
      action: "allocation.set",
      payload: { pool: pool.id, target: a.id, amount },
    });
  send({ action: "input.set", payload: { target: "name", value: "云" } });
  send({ action: "choice.set", payload: { target: f.id, value: short.id } });
  send({ action: "roll.page", payload: {} });
  buy(4);
  const order = [mid, b.id, a.id];
  expect(draft.snapshot.skills.map((row) => row.id)).toEqual(order);
  expect(Object.keys(draft.snapshot.values).slice(-3)).toEqual(order);
  // 8 + 2 from choice + 4 from dice + 4 ranks + 1 from pricing = 19.
  expect(draft.snapshot.skills.map((row) => row.total)).toEqual([4, 18, 19]);
  expect(draft.snapshot.skills[1].sources.map((s) => s.read)).toEqual([
    { record: mid, value: 4 },
    { record: a.id, value: 19 },
  ]);
  buy(1);
  expect(draft.snapshot.skills.map((row) => row.total)).toEqual([2, 9, 15]);
  send({ action: "choice.set", payload: { target: f.id, value: long.id } });
  expect(draft.snapshot.skills.map((row) => row.total)).toEqual([1, 9, 13]);
  buy(4);
  send({ action: "exit", payload: { port: "confirm" } });
  const backup = unpackCharacter(packCharacter(draft, true, bytes));
  await verifyBackup(backup, bytes);
  expect(backup.draft.snapshot.skills.map((row) => row.total)).toEqual([
    3, 15, 17,
  ]);
  backup.draft.snapshot.skills[0].sources[0].read!.value = 99;
  expect(() => verifyDraft(mod, backup.draft)).toThrow("SAVE_SNAPSHOT_INVALID");
});

it("locates missing, archived, self and circular references, even if a condition is currently false", () => {
  const { d, a, b } = sample();
  d.manifest.specVersion = "0.2.6";
  const r: Modifier = {
    id: "read",
    target: a.id,
    label: "起点",
    amount: "source",
    when: "1 == 0",
  };
  d.rules.modifiers = [r];
  const check = (id: string, text: string) => {
    expect(inspectProject(d)).toContainEqual(
      expect.objectContaining({
        anchor: "formula:" + id,
        panel: "计算与条件",
        message: expect.stringContaining(text),
      }),
    );
    expect(() => validate(d)).toThrow(text);
  };
  check("read", "请选择引用数值项");
  r.sourceRecord = "gone";
  check("read", "不存在");
  r.sourceRecord = a.id;
  check("read", "不能引用目标自身");
  r.sourceRecord = b.id;
  b.archived = true;
  check("read", "归档");
  delete b.archived;
  d.rules.modifiers.push({
    id: "back",
    target: b.id,
    label: "回环",
    sourceRecord: a.id,
    amount: "1",
    when: "source > 0",
  });
  check("back", "辨路 → 抄写 → 辨路");
  // Picking a source in an unfinished editor must not add a phantom dependency.
  r.amount = "3";
  expect(inspectProject(d)).toEqual([]);
  validate(d);
});

it("checks possible magnitudes across the whole graph before accepting a change, without any partial additions", () => {
  const { d, batch, a, b } = sample();
  const old = structuredClone(d);
  // The base value alone fits, while a legally allocated value can overflow.
  const risky = {
    ...batch,
    rows: [a.id],
    baseline: "0",
    every: "1",
    rate: "100000000000",
  };
  expect(conversionPreview(d, risky).items[0].sample).toBe(800000000000);
  expect(() => createConversions(d, risky)).toThrow("超出范围");
  for (const invalid of [
    { name: " 原始值 " },
    { rows: [] },
    { rows: ["missing"] },
    { rows: [a.id, a.id] },
    { baseline: "-1" },
    { every: "0" },
    { rate: "2.5" },
  ])
    expect(() => createConversions(d, { ...batch, ...invalid })).toThrow();
  expect(d).toEqual(old);
  d.manifest.specVersion = "0.2.6";
  d.rules.modifiers = [
    {
      id: "first",
      target: a.id,
      label: "变动",
      when: "1 == 1",
      amount: "-1000000",
    },
    {
      id: "second",
      target: b.id,
      label: "放大",
      when: "1 == 1",
      amount: "source * 1000000",
      sourceRecord: a.id,
    },
  ];
  expect(() => validate(d)).toThrow("超出范围");
  d.rules.modifiers[1].amount = "floor(source / 2)";
  validate(d);
  const read = compileModifier(d.rules.modifiers[1]);
  const inputs = {
    source: -3,
    spent: 0,
    paid: 0,
    base: 0,
    remaining: 0,
    roll: 0,
    bonus: 0,
  };
  expect(read(inputs)).toBe(-2);
  expect(() => read({ ...inputs, source: 0.1 })).toThrow("整数");
  expect(() => read({ ...inputs, source: 1e13 })).toThrow("范围");
});

it("keeps source-based tests and adjustments reversible between manual and visual authoring", () => {
  const rule = {
    id: "m",
    label: "换算",
    sourceRecord: "from",
    target: "to",
    when: "source>=-2 || paid > 4",
    amount: "min(6,floor((source-3)/2)*2)",
  };
  const simple = simpleRule(rule)!;
  expect(simple.clauses[0]).toMatchObject({ metric: "source", value: "-2" });
  expect(writeSimple(rule, simple)).toEqual({
    when: rule.when,
    amount: rule.amount,
  });
  expect(simple.amount).toMatchObject({
    type: "steps",
    metric: "source",
    baseline: "3",
    rate: "2",
    cap: "6",
  });
  simple.clauses[0].value = "4";
  expect(writeSimple(rule, simple)).toEqual({
    when: "source >= 4 or paid > 4",
    amount: rule.amount,
  });
  expect(simpleRule({ ...rule, amount: "max(source,base)" })).toBeUndefined();
});

it("requires the new contract for an isolated allocation flag, an unused source and a linked formula in workspaces and MODs", async () => {
  const { d, p, a, b, table, batch } = sample();
  d.manifest.specVersion = "0.2.5";
  table.noAllocation = true;
  expect(() => validate(d)).toThrow("specVersion");
  expect(() => packProject(p)).toThrow();
  delete table.noAllocation;
  d.rules.modifiers = [
    {
      id: "m",
      label: "引用",
      target: b.id,
      sourceRecord: a.id,
      when: "1 == 1",
      amount: "0",
    },
  ];
  expect(() => validate(d)).toThrow("specVersion");
  delete d.rules.modifiers;
  createConversions(d, batch);
  const archive = unzipSync((await compile(p)).bytes);
  const meta = JSON.parse(strFromU8(archive["manifest.json"]));
  meta.specVersion = "0.2.5";
  archive["manifest.json"] = strToU8(JSON.stringify(meta));
  await expect(loadMod(zipSync(archive))).rejects.toThrow("specVersion");
  const backup = unzipSync(packProject(p));
  const raw = JSON.parse(strFromU8(backup["project.json"]));
  raw.def.manifest.specVersion = "0.2.5";
  backup["project.json"] = strToU8(JSON.stringify(raw));
  expect(() => unpackProject(zipSync(backup))).toThrow("0.2.6");
  newTable(d, "资料").noAllocation = true;
  expect(() => validate(d)).toThrow("是资料表");
});

it("validates all table, row and rule limits before committing a conversion", () => {
  const { d, table, a, batch } = sample();
  while (table.rows.length < 121) addRecord(table, "项");
  expect(() =>
    createConversions(d, { ...batch, rows: table.rows.map((r) => r.id) }),
  ).toThrow("120 条");
  while (table.rows.length < 500) addRecord(table, "项");
  expect(() => createConversions(d, batch)).toThrow("500 个数值项");
  table.rows.slice(-2).forEach((r) => (r.archived = true));
  while (d.tables.collections!.length < 120) newTable(d, "分类");
  expect(() => createConversions(d, batch)).toThrow("120 张表");
  d.tables.collections!.pop();
  a.name = "天".repeat(500);
  expect(() => createConversions(d, batch)).toThrow("后缀");
  expect(d.manifest.specVersion).toBe("0.2.4");
  expect(d.rules.modifiers).toBeUndefined();
});
