import { expect, it } from "vitest";
import { localVersion, VersionConflict } from "../src/studio/publication";
import { starterProject, starters } from "../src/studio/start";
import { compile } from "../src/studio/project";
import { releaseChanges } from "../src/studio/releaseChanges";
import { selection } from "../src/data";
const lock = { id: "expedition", version: "1.0.0", digest: "incoming" };
const sample = async (name = "联动选择") =>
  (await compile(starterProject(starters.find((s) => s.name === name)!))).mod;
it("accepts identical exports and installs while keeping each reservation independent", () => {
  const history = [{ published: { "expedition@1.0.0": "incoming" } }];
  expect(localVersion(lock, history, [])).toEqual({
    exported: true,
    present: false,
    conflict: undefined,
  });
  expect(localVersion(lock, [], [lock])).toEqual({
    exported: false,
    present: true,
    conflict: undefined,
  });
  expect(localVersion(lock, history, [lock])).toEqual({
    exported: true,
    present: true,
    conflict: undefined,
  });
  const changed = { ...lock, digest: "different" };
  expect(localVersion(changed, history, []).conflict?.message).toContain(
    "导出记录",
  );
  expect(localVersion(changed, [], [lock]).conflict?.message).toContain(
    "规则库",
  );
  expect(localVersion(changed, history, [lock]).conflict).toBeInstanceOf(
    VersionConflict,
  );
});
it("skips patch numbers from both stores, including prior projects, without reserving other package IDs", () => {
  const history: { published: Record<string, string> }[] = [
    { published: { "expedition@1.0.1": "a", "expedition@1.0.3": "a" } },
    { published: { "expedition@1.0.2": "b", "expedition.2@1.0.5": "b" } },
  ];
  const versions = [
    { ...lock, digest: "prior" },
    { ...lock, version: "1.0.4", digest: "c" },
    { ...lock, id: "expedition.2", version: "1.0.5", digest: "d" },
  ];
  expect(localVersion(lock, history, versions).conflict?.suggested).toBe(
    "1.0.5",
  );
  expect(
    localVersion({ ...lock, id: "other" }, history, versions).conflict,
  ).toBeUndefined();
  const huge = { ...lock, version: "2.11.9007199254740993" };
  expect(
    localVersion(huge, [], [{ ...huge, digest: "old" }]).conflict?.suggested,
  ).toBe("2.11.9007199254740994");
});
it("excludes version numbers, packaging and property order from author-facing changes", async () => {
  const before = await sample();
  const after = structuredClone(before);
  after.manifest.version = "1.1.0";
  after.lock = {
    ...after.lock,
    version: after.manifest.version,
    digest: "different",
  };
  after.manifest.files.rules = "new/rules.json";
  const f = after.model.fields[0];
  after.model.fields[0] = Object.fromEntries(
    Object.entries(f).reverse(),
  ) as typeof f;
  expect(releaseChanges(before, after)).toEqual([]);
});
it("matches row IDs within their own tables and does not report shifted indices as moves", async () => {
  const before = await sample();
  const [categories, gear] = before.tables.collections!;
  gear.rows[0].id = categories.rows[0].id;
  const after = structuredClone(before);
  const [groups, items, stats] = after.tables.collections!;
  groups.rows.unshift({ name: "观察", id: "observe", description: "" });
  items.rows[0].name = "编绳";
  items.rows.splice(1, 1);
  stats.rows[0].base = 3;
  const rows = releaseChanges(before, after);
  expect(rows).toHaveLength(4);
  expect(rows).toContainEqual(
    expect.objectContaining({ type: "新增", label: "准备类别 · 观察" }),
  );
  expect(rows).toContainEqual(
    expect.objectContaining({
      type: "调整",
      label: "装备清单 · 绳索 → 装备清单 · 编绳",
    }),
  );
  expect(rows).toContainEqual(
    expect.objectContaining({ type: "移除", label: "装备清单 · 岩钉" }),
  );
  expect(rows).toContainEqual(
    expect.objectContaining({
      type: "调整",
      label: "旅途能力 · 攀越",
      detail: "基础值 1 → 3",
    }),
  );
  groups.rows.reverse();
  expect(
    releaseChanges(before, after).filter((c) => c.label === "数据记录顺序"),
  ).toHaveLength(1);
});
it("reports the actual text of a revised description and only one change for a table move", async () => {
  const before = await sample();
  const after = structuredClone(before);
  after.tables.collections!.reverse();
  const item = after.tables.collections![0].rows[0];
  item.description = "用于攀登陡坡";
  expect(releaseChanges(before, after)).toEqual([
    expect.objectContaining({ group: "数据表", label: "数据表顺序" }),
    expect.objectContaining({
      group: "数据记录",
      detail: "说明 空白 → 用于攀登陡坡",
    }),
  ]);
});

it("shows linked choices, page controls, flow, conditions, spotlight and PDF revisions", async () => {
  const before = await sample();
  const after = structuredClone(before);
  selection(after, "gear")!.groupBy!.max = 1;
  after.pages[0].components.reverse();
  after.flows.start = after.flows.nodes[1].id;
  after.rules.effects = [];
  delete after.model.sheet!.sections[0].wide;
  after.pdf.mode = "editable";
  after.pdf.bindings.push({ field: "Hero.Name", source: "name", type: "text" });
  after.template = new Uint8Array([1, 2]);
  const changes = releaseChanges(before, after);
  expect(changes).toContainEqual(
    expect.objectContaining({ group: "字段", detail: "联动与名额已调整" }),
  );
  expect(changes).toContainEqual(
    expect.objectContaining({ group: "页面", detail: "页面组件已调整" }),
  );
  expect(changes).toContainEqual(
    expect.objectContaining({ group: "车卡流程", label: "流程入口" }),
  );
  expect(changes).toContainEqual(
    expect.objectContaining({ group: "计算与条件", label: "选项加值" }),
  );
  expect(changes).toContainEqual(
    expect.objectContaining({ group: "成卡展示", label: "单项特写" }),
  );
  expect(changes).toContainEqual(
    expect.objectContaining({
      group: "PDF 映射",
      label: "Hero.Name",
      type: "新增",
    }),
  );
  expect(changes).toContainEqual(
    expect.objectContaining({ group: "PDF 模板", type: "新增" }),
  );
  const next = structuredClone(after);
  next.template[1] = 4;
  next.pdf.bindings[0].readOnly = true;
  expect(releaseChanges(after, next).map((c) => [c.type, c.group])).toEqual([
    ["调整", "PDF 映射"],
    ["调整", "PDF 模板"],
  ]);
  expect(releaseChanges(next, before)).toContainEqual(
    expect.objectContaining({ group: "PDF 模板", type: "移除" }),
  );
});
it("reports dice, rerolls, weighted budgets and payment changes against the compiled rules", async () => {
  const before = await sample("联合购点");
  const after = structuredClone(before);
  after.rules.roll.expression = "2d4";
  after.rules.roll.rerolls = 2;
  after.rules.pool.extraBudgetRolls![0].multiplier = 3;
  delete after.rules.pool.jointCosts;
  after.rules.validation.spendAll = true;
  expect(releaseChanges(before, after)).toEqual([
    expect.objectContaining({
      group: "掷骰",
      detail: "骰点公式 1d4 → 2d4，重掷次数 1 → 2",
    }),
    expect.objectContaining({
      group: "点数池",
      detail: "额外预算来源已调整，必须用完 否 → 是，联合扣费已调整",
    }),
  ]);
});
