import { expect, it } from "vitest";
import { pointSources } from "../examples/author/pointSources";
import { project } from "../src/engine";
import { fundedBudget } from "../src/mechanics";
import templates from "../templates/studio.json" with { type: "json" };
import { starterProject } from "../src/studio/start";
import { compile, packProject, unpackProject } from "../src/studio/project";
import { readRows, newTable } from "../src/studio/records";
import {
  applyBatch,
  asPairs,
  methods,
  previewBatch,
  rowMatches,
  targets,
  type Instruction,
  type Target,
} from "../src/studio/batchPlan";
import { reviewBatch } from "../src/studio/batchReview";
import { clipboardRows } from "../src/studio/tableCells";

it("keeps formula references and budget sources stable across a base-value revision and independent publishing", async () => {
  const p = pointSources();
  const d = p.def,
    table = d.tables.collections![1];
  const original = await compile(p);
  const base = targets(table).find((t) => t.key === "base")!;
  const plan = previewBatch(d, table, table.rows, base, {
    method: "paste",
    match: "id",
    value: "edu\t5",
    allowBlank: false,
    referenceIds: false,
    find: "",
  });
  expect(plan.entries).toHaveLength(1);
  const report = reviewBatch(p, table, base, plan.entries);
  expect(report.records.join(" ")).toContain("学识换算");
  expect(report.warnings).toEqual([]);
  applyBatch(table, base, plan.entries);
  d.manifest.version = "1.0.1";
  const revised = await compile(unpackProject(packProject(p)));
  const rolls = [{ id: "initial", total: 60, faces: [60] }];
  for (const [m, edu] of [
    [original.mod, 60],
    [revised.mod, 65],
  ] as const) {
    const { values } = project(m, { inputs: {}, ledger: {}, rolls });
    expect(values).toMatchObject({ raw: 60, edu, calculated: edu * 4 });
    expect(fundedBudget(m.rules, m.rules.pool, rolls)).toBe(240);
  }
});

function sample() {
  const p = pointSources(),
    d = p.def,
    t = newTable(d, "条目", "numbers", "items");
  t.noAllocation = true;
  t.columns = [
    { id: "label", type: "text", label: "说明" },
    { id: "power", type: "integer", label: "强度" },
    { id: "open", type: "boolean", label: "可见" },
    { id: "link", type: "reference", label: "分类", table: "steps" },
  ];
  t.rows = [
    {
      id: "a",
      name: "甲",
      description: "冷热交替，热",
      base: 0,
      values: { power: 0, open: false, link: "keep", label: "001" },
    },
    {
      id: "b",
      name: "乙",
      description: "",
      base: 10000,
      values: { power: -9, open: true, link: "raise" },
    },
    { id: "c", name: "丙", description: '木\\石\t"光"\n下一行', base: 10 },
    { id: "d", name: "丁", description: "热", base: 0, archived: true },
  ];
  const [desc, name, base, label, power, open, link] = targets(t);
  const active = t.rows.filter((r) => !r.archived);
  const preview = (target: Target, opts: Partial<Instruction>) =>
    previewBatch(d, t, active, target, {
      method: "paste",
      value: "",
      find: "",
      match: "name",
      allowBlank: false,
      referenceIds: false,
      ...opts,
    });
  return {
    p,
    d,
    t,
    desc,
    name,
    base,
    label,
    power,
    open,
    link,
    preview,
    active,
  };
}

it("replaces literal text without changing any other column, stable IDs, names, archived rows or unmodified cells", async () => {
  const { p, t, desc, preview } = sample();
  const before = structuredClone(t);
  const plan = preview(desc, { method: "replace", find: "热", value: "$&+1" });
  expect(t).toEqual(before);
  expect(plan.entries.map((e) => e.row.id)).toEqual(["a", "b", "c"]);
  expect(plan.entries[0].after).toBe("冷$&+1交替，$&+1");
  expect(plan.entries.slice(1).every((e) => e.before === e.after)).toBe(true);
  applyBatch(t, desc, plan.entries.slice(0, 1));
  before.rows[0].description = "冷$&+1交替，$&+1";
  expect(t).toEqual(before);
  expect(
    (await compile(unpackProject(packProject(p)))).mod.tables.collections!.at(
      -1,
    ),
  ).toEqual(t);
});

it("reconciles a reordered subset by stable IDs even if names repeat, and never renumbers or appends", () => {
  const { t, name, preview } = sample();
  t.rows[1].name = "甲";
  expect(preview(name, { value: "甲\t改" }).problem).toContain("名称重复");
  expect(
    preview(name, { match: "id", value: "a\t甲\nb\t乙\na\t丙" }).problem,
  ).toContain("与第 1 行");
  const entries = preview(name, {
    match: "id",
    value: "c\t最后一个\na\t第一个",
  }).entries;
  expect(entries.map((v) => v.line)).toEqual([2, 1]);
  applyBatch(t, name, entries);
  expect(t.rows.map((r) => [r.id, r.name])).toEqual([
    ["a", "第一个"],
    ["b", "甲"],
    ["c", "最后一个"],
    ["d", "丁"],
  ]);
  expect(preview(name, { value: "丁\t改" }).problem).toContain("已归档");
  expect(preview(name, { value: "戊\t改" }).problem).toContain("找不到");
  expect(preview(name, { value: "甲\t" }).problem).toContain("不能为空");
});

it("checks both ends of ranges, leaves absent integers unset, distinguishes false and zero and refuses partial writes", () => {
  const { t, base, power, open, preview } = sample(),
    before = structuredClone(t);
  const up = preview(base, { method: "offset", value: "+1" });
  expect(up.entries[1].problem).toContain("10000");
  expect(() => applyBatch(t, base, up.entries)).toThrow();
  expect(t).toEqual(before);
  expect(
    preview(base, { method: "offset", value: "-1" }).entries[0].problem,
  ).toContain("基础值");
  expect(preview(base, { method: "offset", value: "1.1" }).problem).toContain(
    "整数",
  );
  expect(
    preview(power, { value: "甲\t-1000001" }).entries[0].problem,
  ).toContain("整数");
  expect(
    preview(power, { method: "offset", value: "-2" }).entries.map(
      (e) => e.after,
    ),
  ).toEqual([-2, -11, undefined]);
  expect(
    preview(open, { value: "甲\t0\n乙\ttrue\n丙\t是" }).entries.map(
      (e) => e.after,
    ),
  ).toEqual([false, true, true]);
  expect(preview(open, { value: "乙\t错误" }).entries[0].problem).toContain(
    "是或否",
  );
  expect(preview(open, { value: "甲\t" }).entries[0].problem).toContain("空白");
  const blank = preview(open, { value: "甲\t", allowBlank: true });
  applyBatch(t, open, blank.entries);
  expect(t.rows[0].values).toEqual({ power: 0, link: "keep", label: "001" });
  expect(preview(power, { value: "甲\t0" }).entries[0].before).toBe(0);
});

it("keeps custom columns distinct from builtins, verifies targets by ID and handles archived and ambiguous links", () => {
  const { d, t, link, label, preview } = sample();
  const choices = d.tables.collections![0].rows;
  expect(preview(link, { value: "甲\t提升" }).entries[0].after).toBe("raise");
  choices[1].name = "keep";
  expect(preview(link, { value: "乙\tkeep" }).entries[0].problem).toContain(
    "唯一",
  );
  expect(
    preview(link, { value: "乙\tkeep", referenceIds: true }).entries[0].after,
  ).toBe("keep");
  expect(preview(link, { method: "set", value: "keep" }).entries[0].after).toBe(
    "keep",
  );
  choices[1].archived = true;
  expect(preview(link, { method: "set", value: "raise" }).problem).toContain(
    "关联记录",
  );
  applyBatch(t, label, preview(label, { value: "甲\t00000" }).entries);
  expect(t.rows[0].values?.label).toBe("00000");
  expect(t.rows[0].description).toContain("冷热");
});

it("round-trips quoted cells, line numbers, tabs, trailing blanks and malformed sources from a spreadsheet", () => {
  const { d, t, active, desc, label, base, name, power, open, link, preview } =
    sample();
  for (const target of [desc, label, base, name, power, open, link]) {
    const out = asPairs(active, target, "id");
    const { entries, problem } = preview(target, {
      value: out,
      match: "id",
      referenceIds: true,
    });
    expect(problem).toBeUndefined();
    expect(entries).toHaveLength(3);
    for (const item of entries) {
      expect(item.problem).toBeUndefined();
      expect(item.after).toBe(item.before);
    }
  }
  expect([...clipboardRows('甲\t"多行\r\n制表\t""注"""\r\n\r\n乙\t')]).toEqual([
    { line: 1, cells: ["甲", '多行\n制表\t"注"'] },
    { line: 4, cells: ["乙", ""] },
  ]);
  expect(preview(desc, { value: '甲\t"未结束' }).problem).toContain(
    "引号没有闭合",
  );
  expect(preview(desc, { value: '甲\t"引号"abc' }).problem).toContain("引号后");
  expect(preview(desc, { value: "甲\t内容\t多余" }).problem).toContain("两列");
  expect(preview(desc, { value: "甲" }).problem).toContain("两列");
  expect(
    readRows(d, t, '示例\t0\t"一\n二"\t001\t-2\t否\t提升')[0],
  ).toMatchObject({
    base: 0,
    description: "一\n二",
    values: { label: "001", power: -2, open: false, link: "raise" },
  });
  expect(() => readRows(d, t, '示例\t1\t"一\n二"\r\n错误\t1.5')).toThrow(
    "第 3 行",
  );
});

it("rejects accidental clears, oversized replacements, stale revisions and changes outside the selected scope", () => {
  const { d, t, name, desc, active, preview } = sample();
  expect(methods(name)).not.toContain("clear");
  expect(
    preview(name, { method: "replace", find: "甲", value: "" }).entries[0]
      .problem,
  ).toContain("名称");
  expect(
    preview(desc, { method: "replace", find: "热", value: "字".repeat(1200) })
      .entries[0].problem,
  ).toContain("2000");
  expect(
    preview(desc, { method: "replace", find: "", value: "字" }).hint,
  ).toBeTruthy();
  expect(preview(desc, { method: "set", value: "" }).hint).toBeTruthy();
  expect(
    previewBatch(d, t, [active[0]], desc, {
      method: "paste",
      value: "乙\t不属于筛选",
      find: "",
      match: "name",
      allowBlank: false,
      referenceIds: false,
    }).problem,
  ).toContain("不在当前筛选范围");
  const updates = preview(desc, { method: "set", value: "重写" }).entries;
  t.rows[1].description = "改过了";
  expect(() => applyBatch(t, desc, updates)).toThrow("记录已有变化");
  expect(t.rows[0].description).toContain("冷热");
  expect(rowMatches(d, t, active[0], "维持")).toBe(true);
  expect(rowMatches(d, t, active[0], "001")).toBe(true);
});

it("reviews the project's affected record, column and whole-table uses without changing the source project", () => {
  const p = starterProject(templates.branchJourney),
    table = p.def.tables.collections![0];
  const target = targets(table)[1],
    row = table.rows[0],
    entry = { row, before: row.name, after: "越岭" };
  const before = structuredClone(p.def);
  const explanation = reviewBatch(p, table, target, [entry]);
  expect(explanation.records).toHaveLength(3);
  expect(explanation.records.join(" ")).toContain("是否走山路");
  expect(explanation.whole.join(" ")).toContain("旅行路线");
  expect(explanation.warnings).toEqual([]);
  expect(p.def).toEqual(before);

  const deck = starterProject(templates.weightedDeck),
    cards = deck.def.tables.collections![0];
  const chance = targets(cards).find(
    (x) => x.key === "column" && x.column.id === "chance",
  )!;
  const result = reviewBatch(deck, cards, chance, [
    { row: cards.rows[0], before: 5, after: -1 },
  ]);
  expect(result.warnings.join(" ")).toContain("权重");
  expect(result.column.length).toBeGreaterThan(0);
  expect(cards.rows[0].values?.chance).toBe(5);
});

it("maintains a full 500-row table in one batch and checks global limits before adding", () => {
  const { d, t, desc, preview } = sample();
  const rows = Array.from({ length: 500 }, (_, i) => ({
    id: "r" + i,
    name: "名称" + i,
    description: i === 0 ? "a" : '"'.repeat(1999),
    base: 1,
  }));
  t.rows = rows;
  const input = asPairs(rows, desc, "id");
  const plan = previewBatch(d, t, rows, desc, {
    method: "paste",
    match: "id",
    find: "",
    value: input.replace("r0\ta", "r0\tb"),
    allowBlank: false,
    referenceIds: false,
  });
  expect(plan.problem).toBeUndefined();
  expect(plan.entries).toHaveLength(500);
  applyBatch(
    t,
    desc,
    plan.entries.filter((e) => e.after !== e.before),
  );
  expect(t.rows[0].description).toBe("b");
  expect(t.rows[499].description).toBe('"'.repeat(1999));
  expect(preview(desc, { value: "a".repeat(3000001) }).problem).toContain(
    "分批",
  );
  expect(() => readRows(d, t, "另一项")).toThrow("上限");
});
