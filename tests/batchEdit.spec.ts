import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import {
  btn,
  download,
  panel,
  studioServer,
  openStarter,
} from "./studioHelpers";
import templates from "../templates/studio.json" with { type: "json" };
import { starterProject } from "../src/studio/start";
import {
  packProject,
  unpackProject,
  type Project,
} from "../src/studio/project";
import { loadMod } from "../src/loader";

studioServer();
const modal = (p: Page) => p.getByRole("dialog", { name: /批量修改 ·/ });
const control = (p: Page, name: string) =>
  ["修改列", "修改方式", "统一新值"].includes(name)
    ? modal(p).getByRole("combobox", { name, exact: true })
    : modal(p).getByLabel(name, { exact: true });
const column = (p: Page, label: string) =>
  control(p, "修改列").selectOption({ label });
const method = (p: Page, label: string) =>
  control(p, "修改方式").selectOption({ label });
const click = (p: Page, name: string) => btn(p, name).click();
const openBatch = (p: Page) => click(p, "批量修改");
const apply = (p: Page) => click(p, "确认修改");
const review = (p: Page) => click(p, "核对修改");
async function load(p: Page, project: Project) {
  await p.goto("/#/studio");
  await p.getByLabel("选择工程或 MOD").setInputFiles({
    name: "测试.trpgproject",
    mimeType: "application/zip",
    buffer: Buffer.from(packProject(project)),
  });
  await panel(p, "规则数据");
}
async function fits(p: Page) {
  for (const el of [
    modal(p),
    modal(p).locator(".revisionBody"),
    modal(p).locator(".revisionList"),
  ]) {
    await expect
      .poll(() => el.evaluate((e) => e.scrollWidth - e.clientWidth))
      .toBeLessThanOrEqual(1);
  }
}

test("Replace text, follow the three direct uses and table-wide field, return, confirm once, undo/redo and reopen", async ({
  page: p,
}, info) => {
  await openStarter(p, "条件分支");
  await panel(p, "规则数据");
  await openBatch(p);
  await column(p, "名称");
  await control(p, "查找文字").fill("路");
  await control(p, "替换为").fill("道");
  await expect(modal(p).getByRole("status")).toContainText("将修改 2 条");
  await control(p, "选择 水路 · river").uncheck();
  await review(p);
  await expect(modal(p)).toContainText("记录引用 3");
  await modal(p).locator("summary").click();
  await expect(modal(p)).toContainText("是否走山路");
  await expect(modal(p)).toContainText("旅行路线");
  await p.mouse.move(2, 2);
  await p.screenshot({ path: "output/studio/batch-review.png" });
  await click(p, "返回调整");
  await expect(control(p, "选择 水路 · river")).not.toBeChecked();
  await control(p, "选择 水路 · river").check();
  await review(p);
  await p.keyboard.press("Escape");
  await expect(btn(p, "撤销")).toBeDisabled();
  await openBatch(p);
  await column(p, "名称");
  await control(p, "查找文字").fill("路");
  await control(p, "替换为").fill("道");
  await review(p);
  await apply(p);
  const labels = p.locator(".recordList button span");
  await expect(labels).toHaveText(["山道", "水道"]);
  await click(p, "撤销");
  await expect(labels).toHaveText(["山路", "水路"]);
  await expect(btn(p, "撤销")).toBeDisabled();
  await click(p, "重做");
  await expect(labels).toHaveText(["山道", "水道"]);
  await click(p, "查看记录引用");
  await expect(p.getByRole("dialog")).toContainText("山间行装");
  await p.keyboard.press("Escape");
  const file = info.outputPath("revised.trpgmod");
  await download(p, "导出 MOD", file);
  const m = await loadMod(readFileSync(file));
  expect(m.tables.collections![0].rows.map((r) => [r.id, r.name])).toEqual([
    ["hill", "山道"],
    ["river", "水道"],
  ]);
  await p.reload();
  await expect(p.locator(".studioRail")).toBeVisible();
  await panel(p, "规则数据");
  await expect(labels).toHaveText(["山道", "水道"]);
});

test("Spreadsheet updates keep row order, support embedded newlines and protect the search scope, duplicate/archived names and blank cells", async ({
  page: p,
}, info) => {
  const project = starterProject(templates.branchJourney);
  project.def.tables.collections![0].rows.push({
    id: "old",
    name: "山路",
    description: "不要改我",
    archived: true,
  });
  await load(p, project);
  await p.getByLabel("搜索记录").fill("山路");
  await openBatch(p);
  await method(p, "粘贴两列");
  await expect(control(p, "筛选记录")).toHaveValue("山路");
  const text = control(p, "粘贴修改内容");
  await text.fill("山路\t测试");
  await expect(modal(p).getByRole("alert")).toContainText("名称重复");
  await control(p, "第一列匹配方式").selectOption("id");
  await expect(text).toHaveValue("山路\t测试");
  await text.fill("river\t新");
  await expect(modal(p).getByRole("alert")).toContainText("筛选范围");
  await control(p, "筛选记录").fill("");
  await text.fill("river\t新\nold\t不要改");
  await expect(modal(p).getByRole("alert")).toContainText("已归档");
  await text.fill("river\t新\nriver\t重复");
  await expect(modal(p).getByRole("alert")).toContainText("第 2 行");
  await expect(btn(p, "核对修改")).toBeDisabled();
  await click(p, "清空输入");
  await click(p, "带入本列");
  await expect(text).toHaveValue(/^hill\t.*\nriver\t/);
  await control(p, "第一列匹配方式").selectOption("name");
  await expect(text).toHaveValue(/^山路\t.*\n水路\t/);
  await expect(modal(p).getByRole("alert")).toContainText("名称重复");
  await control(p, "第一列匹配方式").selectOption("id");
  await expect(text).toHaveValue(/^hill\t.*\nriver\t/);
  await expect(btn(p, "核对修改")).toBeDisabled();
  await text.fill('river\t"水上\t""晨光""\n天青"\nhill\t');
  await expect(modal(p)).toContainText("请补填或允许清空");
  await expect(btn(p, "核对修改")).toBeDisabled();
  await control(p, "允许空白清除原值").check();
  await expect(modal(p).getByRole("status")).toContainText("将修改 2 条");
  await review(p);
  await apply(p);
  const file = info.outputPath("edited.trpgproject");
  await download(p, "备份工程", file);
  const t = unpackProject(readFileSync(file)).def.tables.collections![0];
  expect(t.rows.map((r) => [r.id, r.description])).toEqual([
    ["hill", ""],
    ["river", '水上\t"晨光"\n天青'],
    ["old", "不要改我"],
  ]);
});

test("Integer and boolean edits display project warnings before saving an incomplete draft", async ({
  page: p,
}) => {
  const project = starterProject(templates.weightedDeck);
  // Stopping at an empty deck is valid. A reshuffle needs at least one card.
  for (const f of project.def.model.fields)
    if (f.type === "choice" && f.deck) f.deck.empty = "shuffle";
  await load(p, project);
  await openBatch(p);
  await column(p, "自定义 · 出现权重");
  await control(p, "增减值").fill("-1");
  await review(p);
  await expect(modal(p).getByRole("alert")).toContainText("权重");
  await expect(btn(p, "保存到草稿")).toBeVisible();
  await click(p, "返回调整");
  await control(p, "增减值").fill("+2");
  await p.mouse.move(2, 2);
  await p.screenshot({ path: "output/studio/batch-edit.png" });
  await review(p);
  await expect(modal(p).getByRole("alert")).toHaveCount(0);
  await apply(p);
  await expect(p.getByLabel("出现权重", { exact: true })).toHaveValue("7");
  await openBatch(p);
  await column(p, "自定义 · 本季开放");
  await control(p, "统一新值").selectOption("false");
  await review(p);
  await expect(modal(p).getByRole("alert")).toBeVisible();
  await click(p, "保存到草稿");
  await expect(btn(p, "试跑")).toBeDisabled();
  await click(p, "撤销");
  await expect(btn(p, "试跑")).toBeEnabled();
  await expect(p.getByLabel("出现权重", { exact: true })).toHaveValue("7");
  await click(p, "撤销");
  await expect(p.getByLabel("出现权重", { exact: true })).toHaveValue("5");
});

test("The reference picker stores IDs and previewing a single cleared link does not mutate the table", async ({
  page: p,
}, info) => {
  const project = starterProject(templates.linkedChoices);
  await load(p, project);
  await p
    .locator(".tableRail")
    .getByRole("button", { name: /装备清单/ })
    .click();
  await openBatch(p);
  await column(p, "自定义 · 用途");
  await control(p, "筛选记录").fill("绳索");
  // The description of 岩钉 also contains 绳索.
  await expect(modal(p).locator(".revisionRow:not(.revisionHead)")).toHaveCount(
    2,
  );
  await control(p, "选择 岩钉 · piton").uncheck();
  const target = project.def.tables.collections![0].rows[1];
  await control(p, "统一新值").selectOption(target.id);
  await expect(
    modal(p).locator(".revisionRow[data-included=true] .revisionValue.next"),
  ).toContainText(target.name);
  await review(p);
  await expect(modal(p)).toContainText("列引用");
  await apply(p);
  const file = info.outputPath("link.trpgproject");
  await download(p, "备份工程", file);
  const rows = unpackProject(readFileSync(file)).def.tables.collections![1]
    .rows;
  expect(rows[0].values?.category).toBe(target.id);
  expect(rows.slice(1)).toEqual(
    project.def.tables.collections![1].rows.slice(1),
  );
  await openBatch(p);
  await column(p, "自定义 · 用途");
  await method(p, "清空选中项");
  await control(p, "全选当前范围").uncheck();
  await expect(btn(p, "核对修改")).toBeDisabled();
  await control(p, "选择 绳索 · rope").check();
  await review(p);
  await expect(modal(p)).toContainText("将清空");
  await click(p, "关闭");
  await expect(
    p.getByRole("combobox", { name: "用途", exact: true }),
  ).toHaveValue(target.id);
});

test("Full tables remain editable and protect hidden bounds. Selection spans paged results on compact layouts", async ({
  page: p,
}) => {
  test.setTimeout(55000);
  const project = starterProject(templates.pricing),
    t = project.def.tables.collections![1];
  t.rows = Array.from(
    { length: 500 },
    (_, i) =>
      t.rows[i] ?? {
        id: "r" + i,
        name: "研习" + i,
        description: "说明",
        base: i === 78 ? 10000 : 1,
      },
  );
  t.rows[79].name = "长名称".repeat(68);
  await load(p, project);
  await p
    .locator(".tableRail")
    .getByRole("button", { name: /研习项目/ })
    .click();
  await expect(btn(p, "批量添加")).toBeDisabled();
  await openBatch(p);
  await column(p, "基础值");
  await control(p, "增减值").fill("+1");
  await expect(btn(p, "核对修改")).toBeDisabled();
  await modal(p).locator(".revisionLocate").click();
  await expect(modal(p)).toContainText("第 41–80 条");
  await control(p, "选择 研习78 · r78").uncheck();
  await expect(modal(p).getByRole("status")).toContainText("将修改 499 条");
  for (const size of [
    { width: 320, height: 640 },
    { width: 390, height: 820 },
    { width: 760, height: 370 },
    { width: 1440, height: 900 },
  ]) {
    await p.setViewportSize(size);
    await fits(p);
    await expect(btn(p, "核对修改")).toBeInViewport();
    if (size.width === 390)
      await p.screenshot({ path: "output/studio/batch-mobile.png" });
  }
  await control(p, "全选当前范围").check();
  await control(p, "全选当前范围").uncheck();
  await control(p, "选择 研习74 · r74").check();
  await click(p, "上一组");
  await control(p, "选择 调查 · search").check();
  await review(p);
  await expect(modal(p).locator(".revisionList .revisionRow")).toHaveCount(3);
  await apply(p);
  await expect(p.getByLabel("基础值", { exact: true })).toHaveValue("3");
  await p.getByLabel("搜索记录").fill("研习74");
  await expect(p.getByLabel("基础值", { exact: true })).toHaveValue("2");
  await click(p, "撤销");
  await expect(p.getByLabel("基础值", { exact: true })).toHaveValue("1");
});
