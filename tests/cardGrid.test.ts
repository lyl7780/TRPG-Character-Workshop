import { it, expect } from "vitest";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { chartBook, chartRoutes } from "../examples/cases/grid";
import {
  compile,
  fromMod,
  inspectProject,
  packProject,
  unpackProject,
} from "../src/studio/project";
import { packCharacter, unpackCharacter, verifyBackup } from "../src/backup";
import { parse, type CardSection, type Definition } from "../src/contracts";
import { validate } from "../src/loader";
import { project } from "../src/engine";
import { visibleSections } from "../src/characterSheet";
import { minimumCardSpec } from "../src/characterTests";
import {
  availableColumns,
  gridSource,
  gridIssue,
  gridProblem,
  gridRows,
  referencesGridColumn,
} from "../src/cardGrid";
import { cardUses } from "../src/studio/cardDesign";
import { bindGrid, gridInPlace } from "../src/studio/gridDesign";
import { releaseChanges } from "../src/ruleChanges";
const group = (d: Definition) => d.model.sheet!.sections[3];
const grid = (d: Definition) => group(d).grid!;

it("promotes only table projects, round-trips the model and restores all three characters without a display ledger", async () => {
  const original = chartBook(),
    { project, mod, bytes, voyages } = await chartRoutes(true);
  expect(minimumCardSpec(original.def)).toBe("0.2.32");
  expect(minimumCardSpec(project.def)).toBe("0.2.33");
  const saved = unpackProject(packProject(project));
  expect((await compile(saved)).mod.lock).toEqual(mod.lock);
  expect((await fromMod(bytes)).def.model).toEqual(mod.model);
  const old = (await compile(original)).mod;
  expect(old.rules).toEqual(mod.rules);
  expect(old.model.sheet!.responsive).toEqual(mod.model.sheet!.responsive);
  expect(old.model.sheet!.canvas).toEqual(mod.model.sheet!.canvas);
  for (const v of voyages) {
    const copy = unpackCharacter(packCharacter(v.t.draft, true, bytes));
    await verifyBackup(copy, bytes);
    expect(copy.draft).toEqual({ ...v.t.draft, receipts: {} });
    const parts = visibleSections(mod, mod.model.sheet!, copy.draft);
    expect(parts).toEqual(v.parts);
    expect(parts[3].values).toHaveLength(23);
    expect(parts[3].table!.heads).toEqual([
      "名称",
      "领域",
      "基础值",
      "修正",
      "投入",
      "合计",
    ]);
    expect(JSON.stringify(parts)).not.toMatch(/内部校对|停用旗语|内部备注/);
    const second = v.name === "港口记录";
    expect(parts[3].table!.cells[2].map((c) => c.text)).toEqual([
      "观测",
      "1",
      second ? "0" : "+1",
      "2",
      second ? "3" : "4",
    ]);
    expect(parts[3].table!.cells[1].at(-1)?.number).toBe(second ? 2 : 0);
  }
  saved.def.manifest.specVersion = "0.2.32";
  expect(() => packProject(saved)).toThrow("0.2.33");
  expect(() => validate(saved.def)).toThrow();
});

it("resolves public cell types and omits archived rows, hidden metadata and columns that were subsequently hidden", () => {
  const d = chartBook(true).def;
  const table = gridSource(d, group(d))!;
  const cols = availableColumns(d, table);
  expect(
    cols.filter((c) => c.group === "数据表列").map((c) => c.title),
  ).toEqual(["领域", "适合值夜", "训练级别", "带队职务"]);
  grid(d).columns = [
    { kind: "property", column: "watch" },
    { kind: "property", column: "level" },
    { kind: "property", column: "guide" },
    { kind: "description" },
    { kind: "total" },
  ];
  const view = () => visibleSections(d, d.model.sheet!)[3].table!;
  expect(view().cells[0].map((x) => x.text)).toEqual([
    "是",
    "1",
    "领航员",
    "借助星位判断方向。",
    "1",
  ]);
  expect(view().cells[1][0].text).toBe("否");
  expect(view().cells[0][1].number).toBe(1);
  expect(referencesGridColumn(d, "skills", "watch")).toEqual(["航行本领"]);
  table.columns[1].shown = false;
  expect(gridIssue(d)?.message).toMatch(/未公开/);
  expect(view().cells[0][0]).toEqual({ text: "—" });
});

it("projects rolls and growth exactly once, separates ranks from tier prices and counts joint costs without granting extra ranks", async () => {
  const { mod, voyages } = await chartRoutes(true);
  const draft = structuredClone(voyages[0].t.draft);
  const s = group(mod);
  s.items = [{ kind: "table", source: "skills", signed: true }];
  grid(mod).columns = [
    { kind: "adjustment" },
    { kind: "invested" },
    { kind: "growth" },
    { kind: "allocation", pool: "learning" },
    { kind: "cost", pool: "learning" },
    { kind: "allocation", pool: "time" },
    { kind: "cost", pool: "time" },
    { kind: "total" },
  ];
  Object.assign(mod.rules.pool, {
    budget: 12,
    pricing: [
      { from: 1, cost: 1 },
      { from: 2, cost: 3 },
    ],
    jointCosts: [{ pool: "time", basis: "rank", cost: 3 }],
  });
  mod.rules.extraPools = [
    { id: "time", table: "skills", label: "工时", budget: 20, spendAll: false },
  ];
  mod.rules.roll.skill = "listen";
  draft.advances = [
    {
      revision: 1,
      session: "回港",
      entries: [{ record: "listen", amount: 3, paid: 3 }],
    },
  ];
  draft.snapshot = project(mod, draft);
  const before = structuredClone(draft);
  const row = () =>
    visibleSections(mod, mod.model.sheet!, draft)[3].table!.cells[2].map(
      (x) => x.text,
    );
  expect(row()).toEqual(["+6", "2", "+3", "2", "4", "0", "6", "+12"]);
  expect(draft).toEqual(before);
  expect(cardUses(mod, { kind: "pool", id: "time" })).toContain(
    "成卡展示 · 航行本领",
  );
  draft.snapshot.suspended = ["learning"];
  expect(row().slice(3, 7)).toEqual(["—", "—", "0", "0"]);
});

it("retains the original group when a mixed section needs a separate table", () => {
  const d = chartBook().def,
    sections = d.model.sheet!.sections;
  const source = gridSource(d, sections[3])!;
  expect(gridInPlace(d, sections[0])).toBe(false);
  expect(gridInPlace(d, sections[2])).toBe(false);
  expect(gridInPlace(d, sections[3])).toBe(true);
  const old = structuredClone(sections[3]);
  const changed = bindGrid({ ...sections[3], details: true }, source, "new");
  expect(changed.id).toBe("skills");
  expect(changed.grid?.columns.at(-1)?.kind).toBe("description");
  expect(changed.details).toBeUndefined();
  expect(sections[3]).toEqual(old);
  expect(bindGrid(undefined, source, "new").id).toBe("new");
});
it("rejects malformed settings with a precise section anchor and an explicit message during import", () => {
  const p = chartBook(true),
    d = p.def,
    s = group(d);
  const invalid: Array<[Partial<CardSection>, string]> = [
    [{ grid: undefined }, "缺少表格"],
    [{ layout: "list" }, "只能用于表格"],
    [{ items: [{ kind: "field", source: "name" }] }, "数值表"],
    [{ items: [...s.items, ...s.items] }, "数值表"],
    [{ details: true }, "说明列"],
    ...(
      [
        [[{ kind: "total" }, { kind: "total" }], "同一来源"],
        [[{ kind: "total" }, { kind: "property", column: "memo" }], "未公开"],
        [[{ kind: "base" }], "保留最终值"],
        [[{ kind: "total" }, { kind: "cost", pool: "no-such-pool" }], "失效"],
        [
          [
            { kind: "total", label: "Ａ " },
            { kind: "base", label: "a" },
          ],
          "列名重复",
        ],
        [[{ kind: "total", label: "  " }], "填写列名"],
      ] as [NonNullable<CardSection["grid"]>["columns"], string][]
    ).map(([columns, m]): [Partial<CardSection>, string] => [
      { grid: { columns, pageSize: 5 } },
      m,
    ]),
  ];
  for (const [v, msg] of invalid)
    expect(gridProblem(d, { ...s, ...v })).toContain(msg);
  for (const mutation of [
    { pageSize: 4 },
    { pageSize: 51 },
    { pageSize: 6.5 },
    { columns: [{ kind: "property", column: "area", extra: "x" }] },
    { columns: Array(9).fill({ kind: "total" }) },
    { columns: [{ kind: "cost" }] },
    { nameLabel: "a".repeat(49) },
  ]) {
    const model = structuredClone(d.model);
    Object.assign(model.sheet!.sections[3].grid!, mutation);
    expect(() => parse("model", "model.json", model)).toThrow();
  }
  const files = unzipSync(packProject(p));
  const raw = JSON.parse(strFromU8(files["project.json"]));
  raw.def.model.sheet.sections[3].grid.columns[0].column = "memo";
  expect(() =>
    unpackProject(
      zipSync({ ...files, "project.json": strToU8(JSON.stringify(raw)) }),
    ),
  ).toThrow("未公开");
  grid(d).nameLabel = "合计";
  expect(() => validate(d)).toThrow("列名重复");
  expect(inspectProject(d).some((i) => i.anchor === "sheet:skills")).toBe(true);
});

it("filters all rows by independent normalized terms, sorts by number and preserves source order for ties with blanks last", () => {
  const labels = ["左", "右", "末", "前"],
    view = {
      heads: ["名称", "分数", "编号"],
      cells: [
        { number: 2, text: "+2" },
        { number: 10, text: "10" },
        { text: "—" },
        { number: 2, text: "+2" },
      ].map((c) => [c, { text: "Area 3" }]),
    };
  const sorted = (descending: boolean, by = 1) =>
    gridRows(labels, view, "", { by, descending }).map((x) => x.index);
  expect(sorted(false)).toEqual([0, 3, 1, 2]);
  expect(sorted(true)).toEqual([1, 0, 3, 2]);
  expect(sorted(true, 2)).toEqual([0, 1, 2, 3]);
  expect(gridRows(labels, view, "  ＡＲＥＡ  右  １０ ")).toMatchObject([
    { index: 1 },
  ]);
  expect(gridRows(labels, view, "3 +2").map((x) => x.index)).toEqual([0, 3]);
  expect(gridRows(labels, view, "前 +1")).toEqual([]);
  expect(gridRows(labels, view, "").map((x) => x.index)).toEqual([0, 1, 2, 3]);
});

it("indexes the final row in a 500-row card even when only the first page is rendered", () => {
  const d = chartBook(true).def,
    table = gridSource(d, group(d))!;
  table.rows = Array.from({ length: 500 }, (_, i) => ({
    id: "row" + i,
    name: "记录" + (i + 1),
    description: "序号 " + i,
    base: i,
  }));
  const { table: view, values } = visibleSections(d, d.model.sheet!)[3];
  const labels = values.map((v) => v.label);
  expect(view!.cells).toHaveLength(500);
  expect(gridRows(labels, view!, "记录５００")[0].index).toBe(499);
  expect(
    gridRows(labels, view!, "", { by: 5, descending: true })[0].index,
  ).toBe(499);
});

it("recognizes a pagination-only edit and a column title edit in version comparison", async () => {
  const { mod } = await compile(chartBook(true));
  for (const mutate of [
    () => {
      grid(mod).pageSize++;
    },
    () => {
      grid(mod).columns[1].label = "起始";
    },
  ]) {
    const before = structuredClone(mod);
    mutate();
    const changes = releaseChanges(before, mod);
    expect(changes).toHaveLength(1);
    expect(changes[0].label).toContain("航行本领");
    expect(changes[0].detail).toContain("数值表格");
  }
});
