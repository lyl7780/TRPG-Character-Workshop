import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import {
  btn,
  panel,
  download,
  studioServer,
  openStarter,
  paste,
  table,
} from "./studioHelpers";
import { unpackProject } from "../src/studio/project";

studioServer();
test("Start from a blank table, diagnose invalid intervals, preview the match and switch between manual and rolled results", async ({
  page: p,
}, info) => {
  const click = (name: string) => btn(p, name).click();
  await p.goto("/#/studio");
  await click("新建空白工程");
  await panel(p, "规则数据");
  await table(p, "旅途见闻");
  await paste(p, "渡船\n旧桥\n石径");
  await click("掷骰查表");
  const dialog = p.getByRole("dialog");
  const mode = dialog.getByLabel("匹配方式");
  const expr = dialog.getByLabel("骰点公式");
  await expect(expr).toHaveValue("1d3");
  await expr.fill("1d6");
  await expect(dialog.getByRole("alert")).toContainText("4 点");
  await expect(btn(p, "创建查表")).toBeDisabled();
  await mode.selectOption("range");
  await expect(dialog.getByLabel("旧桥 · 起点")).toHaveValue("3");
  await dialog.getByLabel("旧桥 · 起点").fill("2");
  await expect(dialog.getByRole("alert")).toContainText("重叠");
  await click("重新均分");
  await dialog.getByLabel("试查点数").fill("4");
  await expect(dialog.getByRole("status")).toHaveText("4 点 → 旧桥");
  for (const width of [320, 360, 1366]) {
    await p.setViewportSize({ width, height: width === 1366 ? 900 : 680 });
    expect(
      await dialog.evaluate((n) => n.scrollWidth - n.clientWidth),
    ).toBeLessThanOrEqual(1);
    const row = dialog.locator(".lookupRows .lookupHit span");
    expect(await row.evaluate((n) => n.clientWidth)).toBeGreaterThan(70);
    await expect(btn(p, "创建查表")).toBeVisible();
  }
  await click("创建查表");
  await expect(btn(p, "编辑查表")).toBeVisible();
  await expect(p.getByLabel("选择方式")).toHaveCount(0);
  const file = info.outputPath("lookup.trpgproject");
  await download(p, "备份工程", file);
  const { def } = unpackProject(readFileSync(file));
  expect(def.manifest.specVersion).toBe("0.2.9");
  expect(
    def.tables.collections![0].columns.map((c) => [c.label, c.shown]),
  ).toEqual([
    ["起点", false],
    ["终点", false],
  ]);
  expect(def.pages[0].components.map((c) => c.type)).toEqual([
    "roll",
    "choice",
  ]);
  await click("改为手动选择");
  await p.getByLabel("选择方式").selectOption("many");
  await click("掷骰查表");
  await expect(dialog).toContainText("从多选改为");
  await dialog.getByLabel("骰点来源").selectOption({ index: 1 });
  await mode.selectOption("range");
  await expect(dialog.getByLabel("起点列")).toHaveValue(
    def.tables.collections![0].columns[0].id,
  );
  await click("应用查表");
  await click("试跑");
  await p.getByLabel("试跑骰点").selectOption("fixed");
  await p.getByLabel("待用骰面").fill("2 5");
  await click("掷骰");
  await expect(p.locator(".lookupResult")).toContainText("渡船");
  await expect(p.locator(".option")).toHaveCount(0);
  await click("重掷");
  await click("确认重掷");
  await expect(p.locator(".lookupResult")).toContainText("石径");
  await expect(p.locator(".lookupResult")).not.toContainText("渡船");
  await click("完成试跑");
  await expect(p.getByText("试跑完成")).toBeVisible();
});
test("Auto-fill exact integer keys for sparse totals and create a usable new page", async ({
  page: p,
}) => {
  const click = (name: string) => btn(p, name).click();
  await p.goto("/#/studio");
  await click("新建空白工程");
  await panel(p, "规则数据");
  await table(p, "风向");
  await paste(p, "东\n南\n西");
  await click("掷骰查表");
  const dialog = p.getByRole("dialog");
  await dialog.getByLabel("匹配方式").selectOption("exact");
  await dialog.getByLabel("骰点公式").fill("1d3*2");
  await expect(dialog.getByLabel("西 · 点数")).toHaveValue("6");
  await dialog.getByLabel("试查点数").fill("3");
  await expect(dialog.getByRole("status")).toContainText("无法掷出");
  await dialog.getByLabel("试查点数").fill("4");
  await expect(dialog.getByRole("status")).toContainText("南");
  await click("创建查表");
  await click("试跑");
  await p.getByLabel("试跑骰点").selectOption("high");
  await click("掷骰");
  await expect(p.locator(".lookupResult")).toContainText("西");
});
test("One reroll updates the accepted record, its bonus, sheet, PDF field and checkbox together", async ({
  page: p,
}) => {
  const click = (name: string) => btn(p, name).click();
  await openStarter(p, "掷骰查表");
  await panel(p, "PDF 映射");
  await p
    .getByLabel("添加 PDF 模板")
    .setInputFiles("examples/journey/record.pdf");
  const outputs = {
    "Hero.Name": "name",
    "Hero.Inspiration": "roadDie",
    "Skill.Observe": "sail",
    "Skill.Note": "navigate",
    "Hero.Story": "encounter:gift",
    "Hero.Observer": "encounter:path",
  };
  for (const [key, val] of Object.entries(outputs))
    await p.getByLabel("绑定 " + key).selectOption(val);

  await click("试跑");
  await p.getByLabel("试跑骰点").selectOption("fixed");
  await p.getByLabel("待用骰面").fill("2 6");
  await p.getByLabel("角色名", { exact: true }).fill("行舟");
  await click("掷骰");
  await expect(p.locator(".lookupResult")).toContainText("渡船");
  await click("重掷");
  await click("确认重掷");
  await expect(p.locator(".lookupResult")).toContainText("石径");
  await expect(p.locator(".lookupResult")).toContainText("一枚罗盘");
  await click("下一步");
  await p.getByLabel("旅途笔记").fill("风从北边吹来。");
  await click("完成试跑");
  await expect(p.getByText("试跑完成")).toBeVisible();
  const card = p.locator(".characterCard");
  await expect(card.locator(".cardSpotlight")).toHaveText("行舟");
  await expect(card).toContainText("石径");
  await expect(card).not.toContainText("渡船");
  await expect(card).toContainText(/辨向\s*3/);
  await click("测试导出 PDF");
  const file = "output/studio/lookup.pdf";
  await download(p, "下载 PDF", file);
  const form = (await PDFDocument.load(readFileSync(file))).getForm();
  for (const [key, value] of Object.entries({
    "Hero.Name": "行舟",
    "Hero.Story": "一枚罗盘",
    "Hero.Inspiration": "6",
    "Skill.Observe": "1",
    "Skill.Note": "3",
  }))
    expect(form.getTextField(key).getText()).toBe(value);
  expect(form.getCheckBox("Hero.Observer").isChecked()).toBe(true);
});
