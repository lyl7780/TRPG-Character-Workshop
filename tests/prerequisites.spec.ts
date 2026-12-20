import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import {
  btn,
  panel,
  download,
  studioServer,
  openStarter,
} from "./studioHelpers";
import { starterProject, starters } from "../src/studio/start";
import { packProject, unpackProject } from "../src/studio/project";
import { selection, sourceTable } from "../src/data";
import { loadMod } from "../src/loader";
import { unpackCharacter, verifyBackup } from "../src/backup";

studioServer();
const editor = (p: Page) => p.getByRole("dialog", { name: "选择前置条件" });
const option = (p: Page, row: string) =>
  p.locator("button.option").filter({ hasText: new RegExp("^" + row) });
const sample = (name = "前置条件") =>
  starterProject(starters.find((s) => s.name === name)!);
const input = (p: Page, name: string) =>
  editor(p).getByLabel(name, { exact: true });
async function openProject(p: Page, project: ReturnType<typeof sample>) {
  await p.goto("/#/studio");
  await p.getByLabel("选择工程或 MOD").setInputFiles({
    name: "test.trpgproject",
    mimeType: "application/octet-stream",
    buffer: Buffer.from(packProject(project)),
  });
  await expect(p.locator(".studioRail")).toBeVisible();
}
test("An author adds a requirement alongside linked quotas, fixes an impossible combination and round-trips the original project", async ({
  page: p,
}, info) => {
  const click = (s: string) => btn(p, s).click();
  await openStarter(p, "联动选择");
  await panel(p, "页面布局");
  await click("整理背包");
  await click("前置条件");
  const dialog = editor(p),
    alert = dialog.getByRole("alert");
  await expect(input(p, "前置来源")).toHaveValue("needs");
  await expect(alert).toContainText("请选择受限选项");
  await input(p, "筛选受限项").fill("绳索");
  // The description of 岩钉 also mentions 绳索. A stable row ID disambiguates.
  await expect(dialog.locator(".exclusiveChoice")).toHaveCount(2);
  await input(p, "筛选受限项").fill("rope");
  await dialog.getByLabel("全选当前 1 项").check();
  await expect(alert).toContainText("请选择前置选项");
  await click("前置选项 · 0");
  await input(p, "前置匹配方式").selectOption("none");
  await input(p, "前置项攀登").check();
  await expect(alert).toContainText("冲突");
  await expect(btn(p, "应用前置条件")).toBeDisabled();
  await input(p, "前置项攀登").uncheck();
  await input(p, "前置项照明").check();
  await input(p, "前置匹配方式").selectOption("any");
  await dialog.getByLabel(/给玩家的补充提示/).fill("搭配光源");
  await expect(dialog.locator(".requirementExample")).toContainText(
    "需选「照明」",
  );
  await click("应用前置条件");
  await expect(p.locator(".prerequisiteSummary")).toContainText(
    "1 条前置条件 · 限制 1 项",
  );
  await click("撤销");
  await expect(btn(p, "前置条件")).toBeVisible();
  await click("重做");
  await click("编辑前置条件");
  await click("新增条件");
  await click("取消");
  await expect(p.locator(".prerequisiteSummary")).toContainText("1 条前置条件");
  await panel(p, "规则数据");
  await p
    .locator(".tableRail")
    .getByRole("button", { name: /装备清单/ })
    .click();
  await expect(p.getByText(/先解除.*前置条件 · 随身装备/)).toBeVisible();
  await expect(btn(p, "归档记录")).toBeDisabled();
  const file = info.outputPath("gate.trpgproject");
  await download(p, "备份工程", file);
  const d = unpackProject(readFileSync(file)).def;
  expect(d.manifest.specVersion).toBe("0.2.13");
  expect(selection(d, "gear")?.prerequisites).toEqual([
    {
      source: "needs",
      table: "categories",
      match: "any",
      options: ["light"],
      rows: ["rope"],
      hint: "搭配光源",
    },
  ]);
  await click("返回工程列表");
  await p.getByLabel("选择工程或 MOD").setInputFiles(file);
  await click("试跑");
  await p.getByLabel("角色名", { exact: true }).fill("小满");
  await option(p, "攀登").click();
  await option(p, "救护").click();
  await click("下一步");
  await expect(option(p, "绳索")).toBeDisabled();
  await expect(option(p, "绳索")).toContainText("搭配光源");
  await click("上一步");
  await option(p, "救护").click();
  await option(p, "照明").click();
  await click("下一步");
  await expect(option(p, "绳索")).toBeEnabled();
  for (const row of ["绳索", "岩钉", "风灯"]) await option(p, row).click();
  await click("下一步");
  await click("完成试跑");
  await expect(p.locator(".characterCard")).toContainText("绳索、岩钉、风灯");
});
test("Authors can search, remove, dismiss and undo prerequisites on narrow screens without changing referenced tables", async ({
  page: p,
}) => {
  const click = (s: string) => btn(p, s).click();
  await openStarter(p, "前置条件");
  await panel(p, "页面布局");
  await expect(p.getByLabel("来源数据表")).toBeDisabled();
  await expect(p.getByText(/先解除前置条件 · 进阶技艺/)).toBeVisible();
  await click("学习进阶");
  await click("编辑前置条件");
  const dialog = editor(p);
  await click("前置选项 · 2");
  await click("只看已选");
  await expect(dialog.locator(".exclusiveChoice")).toHaveCount(2);
  await input(p, "筛选前置项").fill("听风");
  await expect(dialog.locator(".exclusiveChoice")).toHaveCount(0);
  await click("显示全部");
  await input(p, "前置项听风").check();
  await expect(dialog.getByRole("alert")).toContainText("冲突");
  await input(p, "前置项听风").uncheck();
  await dialog.getByLabel(/给玩家的补充提示/).fill("行".repeat(100));
  for (const [width, height] of [
    [320, 740],
    [375, 810],
    [520, 745],
    [560, 810],
    [580, 830],
    [768, 680],
    [812, 375],
    [1200, 900],
  ]) {
    await p.setViewportSize({ width, height });
    for (const el of [
      dialog,
      dialog.locator(".rollSetBody"),
      dialog.locator("footer"),
    ])
      expect(
        await el.evaluate((x) => x.scrollWidth - x.clientWidth),
        String(width),
      ).toBeLessThanOrEqual(1);
    if (height >= 525) await expect(btn(p, "应用前置条件")).toBeInViewport();
  }
  await p.keyboard.press("Escape");
  await click("编辑前置条件");
  await expect(dialog.getByLabel(/给玩家的补充提示/)).toHaveValue(
    "需要两项基础配合",
  );
  for (let i = 0; i < 6; i++) await click("移除此条");
  await expect(dialog).toContainText("解除本字段的全部前置条件");
  await click("应用前置条件");
  await expect(btn(p, "前置条件")).toBeVisible();
  await click("撤销");
  await expect(btn(p, "编辑前置条件")).toBeVisible();
  await click("重做");
  await click("试跑");
  await p.getByLabel("角色名", { exact: true }).fill("小满");
  await option(p, "寻迹").click();
  await option(p, "结绳").click();
  await click("下一步");
  await expect(option(p, "听雷")).toBeEnabled();
});
test("A project without other choices offers instructions rather than a self-reference", async ({
  page: p,
}) => {
  await openStarter(p, "互斥选择");
  await panel(p, "页面布局");
  await btn(p, "前置条件").click();
  await expect(editor(p)).toContainText("添加另一张选项列表");
  await expect(btn(p, "新增条件")).toBeDisabled();
  await expect(btn(p, "应用前置条件")).toBeDisabled();
  await btn(p, "取消").click();
  await expect(btn(p, "编辑互斥组")).toBeVisible();
});
const firstRun = async (p: Page) => {
  const click = (s: string) => btn(p, s).click();
  await p.getByLabel("角色名", { exact: true }).fill("小满");
  await option(p, "寻迹").click();
  await option(p, "结绳").click();
  await click("下一步");
  await expect(option(p, "听雷")).toBeDisabled();
  await expect(option(p, "听雷")).toContainText("需选「听风」");
  await option(p, "合围").click();
  await option(p, "藏息").click();
};
const swap = async (p: Page) => {
  await btn(p, "上一步").click();
  await option(p, "结绳").click();
  await option(p, "听风").click();
  await btn(p, "下一步").click();
  await expect(p.locator(".pausedPicks")).toContainText("已暂停 2 项");
  await expect(option(p, "合围")).toContainText("需选「结绳」");
  await expect(option(p, "藏息")).toContainText("不能包含「听风」");
};
const secondRun = async (p: Page) => {
  await btn(p, "移除全部暂停项").click();
  await option(p, "夜行").click();
  await option(p, "听雷").click();
  await btn(p, "下一步").click();
};
test("A supplied project replays gates, restores paused selections on return and exports only the effective skills to PDF", async ({
  page: p,
}) => {
  const click = (s: string) => btn(p, s).click();
  await openStarter(p, "前置条件");
  await panel(p, "PDF 映射");
  await p
    .getByLabel("添加 PDF 模板")
    .setInputFiles("examples/journey/record.pdf");
  for (const [id, key] of Object.entries({
    "Hero.Name": "name",
    "Hero.Story": "advanced",
    "Hero.Inspiration": "move",
    "Hero.Observer": "advanced:circle",
    "Skill.Observe": "sense",
    "Skill.Note": "move",
  }))
    await p.getByLabel("绑定 " + id).selectOption(key);
  await click("试跑");
  await firstRun(p);
  await swap(p);
  await click("上一步");
  await option(p, "听风").click();
  await option(p, "结绳").click();
  await click("下一步");
  await expect(p.locator(".pausedPicks")).toHaveCount(0);
  await expect(option(p, "合围")).toHaveAttribute("aria-pressed", "true");
  await swap(p);
  await secondRun(p);
  await click("完成试跑");
  const card = p.locator(".characterCard");
  await expect(card).toContainText("夜行、听雷");
  await expect(card).toContainText(/行动\s*1/);
  await expect(card).toContainText(/察觉\s*4/);
  await click("测试导出 PDF");
  const file = "output/studio/prerequisites.pdf";
  await download(p, "下载 PDF", file);
  const form = (await PDFDocument.load(readFileSync(file))).getForm();
  for (const [id, value] of Object.entries({
    "Hero.Name": "小满",
    "Hero.Story": "夜行、听雷",
    "Hero.Inspiration": "1",
    "Skill.Observe": "4",
    "Skill.Note": "1",
  }))
    expect(form.getTextField(id).getText()).toBe(value);
  expect(form.getCheckBox("Hero.Observer").isChecked()).toBe(false);
});
test("Installation, a paused edit on reload, history backup, fresh import and restoration keep the correct effective skills", async ({
  page: p,
  browser,
}, info) => {
  const click = (s: string) => btn(p, s).click(),
    errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await openStarter(p, "前置条件");
  await panel(p, "工程信息");
  await p.getByLabel("许可").fill("Apache-2.0");
  const file = info.outputPath("skills.trpgmod");
  await download(p, "导出 MOD", file);
  expect((await loadMod(readFileSync(file))).manifest.specVersion).toBe(
    "0.2.13",
  );
  await click("安装到本机");
  await click("确认安装");
  await click("开始车卡");
  await firstRun(p);
  await click("下一步");
  await click("保存角色");
  await expect(p.locator(".characterCard")).toContainText("合围、藏息");
  await click("编辑角色");
  await p
    .getByRole("navigation", { name: "跳转到编辑步骤" })
    .getByRole("button", { name: /学习进阶/ })
    .click();
  await swap(p);
  await p.reload();
  await p.setViewportSize({ width: 320, height: 825 });
  await expect(p.locator(".pausedPicks")).toContainText("已暂停 2 项");
  await expect(option(p, "听雷")).toBeDisabled();
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1);
  await click("移除暂停项合围");
  await option(p, "夜行").click();
  await click("移除暂停项藏息");
  await option(p, "听雷").click();
  await click("下一步");
  await click("保存为 V2");
  await expect(p.locator(".characterCard")).toContainText("夜行、听雷");
  await click("返回工作区");
  await click("角色仓库");
  await click("备份角色");
  const backup = info.outputPath("skills.trpgchar");
  await download(p, "完整备份（含规则包）", backup);
  const saved = unpackCharacter(readFileSync(backup));
  await verifyBackup(saved, readFileSync(file));
  expect(saved.draft.picks?.advanced).toEqual(["night", "thunder"]);
  expect(saved.history?.ancestors).toHaveLength(1);
  const fresh = await browser.newPage({
    viewport: { width: 360, height: 820 },
  });
  fresh.on("pageerror", (e) => errors.push(e.message));
  await fresh.goto(new URL("/", p.url()).href);
  await expect(btn(fresh, "导入角色")).toBeEnabled();
  await fresh.getByLabel("角色档文件").setInputFiles(backup);
  await btn(fresh, "确认导入副本").click();
  await fresh.getByRole("button", { name: /小满/ }).first().click();
  await expect(fresh.locator(".characterCard")).toContainText("夜行、听雷");
  await btn(fresh, "版本历史").click();
  await fresh.locator(".versionRow").filter({ hasText: "初始版本" }).click();
  fresh.once("dialog", (d) => d.accept());
  await btn(fresh, "恢复为 V3").click();
  await expect(fresh.locator(".characterCard")).toContainText("合围、藏息");
  await expect(fresh.locator(".characterCard")).toContainText(/行动\s*3/);
  await fresh.close();
  expect(errors).toEqual([]);
});
test("A table lookup gates a single choice after a reroll and explicit removal", async ({
  page: p,
}) => {
  const base = sample("掷骰查表"),
    d = base.def,
    training = sample().def;
  d.manifest.specVersion = "0.2.13";
  d.tables.collections!.push(sourceTable(training, "basics")!);
  const f = selection(training, "basics")!;
  f.minSelections = f.maxSelections = 1;
  f.prerequisites = ["boat", "bridge", "path"].map((id, i) => ({
    source: "encounter",
    table: "places",
    match: "any",
    rows: [["trace", "rope", "wind"][i]],
    options: [id],
  }));
  d.model.fields.push(f);
  d.pages[1].components.unshift({ type: "choice", bind: "basics" });
  await openProject(p, base);
  const click = (s: string) => btn(p, s).click();
  await click("试跑");
  await p.getByLabel("试跑骰点").selectOption("fixed");
  await p.getByLabel("待用骰面").fill("1 6");
  await p.getByLabel("角色名", { exact: true }).fill("小满");
  await click("掷骰");
  await click("下一步");
  await expect(option(p, "结绳")).toBeDisabled();
  await option(p, "寻迹").click();
  await click("上一步");
  await click("重掷");
  await click("确认重掷");
  await click("下一步");
  await expect(p.locator(".pausedPicks")).toContainText("寻迹");
  await expect(option(p, "听风")).toBeDisabled();
  await click("移除暂停项寻迹");
  await option(p, "听风").click();
  await click("完成试跑");
  await expect(p.locator(".characterCard")).toContainText("石径");
});
