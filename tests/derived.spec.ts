import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { btn, download, panel, studioServer } from "./studioHelpers";
import { loadMod } from "../src/loader";
import { unpackProject } from "../src/studio/project";

studioServer();
const phone = { width: 360, height: 800 };
const desktop = { width: 1280, height: 900 };
async function open(p: Page) {
  await p.route("**/catalog.json", (router) => router.fulfill({ json: [] }));
  await p.goto("/#/studio");
  await btn(p, "从模板新建").click();
  await btn(p, "选择通用 · 分段购点").click();
  await btn(p, "用此模板创建").click();
  await panel(p, "计算与条件");
}
async function convert(p: Page) {
  await btn(p, "批量换算").click();
  const dialog = p.getByRole("dialog", { name: "批量换算" });
  await dialog.getByLabel("新数值表名称").fill("加成");
  await dialog.getByLabel("记录名后缀").fill("修正");
  await dialog.getByLabel("基准值").fill("3");
  await dialog.getByLabel("每档点数").fill("2");
  return dialog;
}
test("Batch conversion is reversible and individually editable. Invalid selections, missing inputs and loops stay in Studio", async ({
  page: p,
}) => {
  await open(p);
  const click = (name: string) => btn(p, name).click();
  const d = await convert(p);
  const cards = p.locator(".formulaCard");
  const derived = cards.nth(1);
  await d.getByLabel("新数值表名称").fill("研习项目");
  await expect(d.getByRole("alert")).toContainText("表名已存在");
  await expect(btn(p, "生成 2 项")).toBeDisabled();
  await d.getByLabel("新数值表名称").fill("加成");
  await d.getByLabel("每档点数").fill("0");
  await expect(d.getByRole("alert")).toContainText("正整数");
  await d.getByLabel("每档点数").fill("2");
  await d.getByRole("button", { name: "清空选择" }).click();
  await expect(btn(p, "生成 0 项")).toBeDisabled();
  await d.getByLabel("换算 调查").check();
  await expect(btn(p, "生成 1 项")).toBeEnabled();
  await p.keyboard.press("Escape");
  await expect(cards).toHaveCount(1);
  await expect(p.getByText("规约 0.2.5")).toBeVisible();
  await convert(p);
  await expect(d.locator(".conversionList")).toContainText("调查修正 -1");
  await p.screenshot({ path: "output/studio/conversion-desktop.png" });
  await p.setViewportSize(phone);
  for (const item of [d, d.locator(".conditionBody")])
    expect(await item.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
  await expect(btn(p, "生成 2 项")).toBeInViewport();
  await p.screenshot({ path: "output/studio/conversion-phone.png" });
  await click("生成 2 项");
  await expect(derived).toBeFocused();
  await expect(cards).toHaveCount(3);
  await p.setViewportSize(desktop);
  await expect(p.getByText("规约 0.2.6")).toBeVisible();
  await click("撤销");
  await expect(cards).toHaveCount(1);
  await expect(p.getByText("规约 0.2.5")).toBeVisible();
  await click("重做");
  const source = derived.getByLabel("引用数值项");
  await expect(source).toHaveValue("search");
  await derived.getByLabel("模拟引用值").fill("7");
  await expect(derived.locator("output")).toContainText("触发 +2");
  await derived.getByLabel("模拟引用值").fill("-2");
  await expect(derived.locator("output")).toContainText("触发 -3");
  await derived.getByRole("button", { name: "配置条件" }).click();
  const editor = p.getByRole("dialog", { name: "可视配置" });
  await expect(editor.getByLabel("计算依据")).toHaveValue("source");
  await editor.getByLabel("每档加值").fill("2");
  await click("应用配置");
  await expect(derived.locator("output")).toContainText("触发 -6");
  await expect(cards.nth(2).locator("output")).toContainText("触发 -1");
  await source.selectOption("");
  await expect(btn(p, "试跑")).toBeDisabled();
  await expect(derived.getByRole("alert")).toContainText("请选择其他数值项");
  await source.selectOption("search");
  const first = cards.first();
  await first
    .getByLabel("引用数值项")
    .selectOption(await derived.getByLabel("目标数值项").inputValue());
  await first.getByRole("button", { name: "手写公式" }).click();
  await first.getByLabel("加值公式").fill("source");
  await expect(btn(p, "导出 MOD")).toBeDisabled();
  await click("工程检查");
  await p
    .getByRole("dialog")
    .getByRole("button", { name: /循环引用/ })
    .click();
  await expect(derived).toBeFocused();
  await first.getByLabel("加值公式").fill("1");
  await expect(btn(p, "导出 MOD")).toBeEnabled();
  await panel(p, "规则数据");
  const table = (s: string) =>
    p.locator(".tableRail button").filter({ hasText: s });
  await table("研习项目").click();
  const toggle = p.getByLabel("允许点数分配");
  await expect(toggle).toBeDisabled();
  await expect(btn(p, "归档记录")).toBeDisabled();
  await table("加成").click();
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await panel(p, "计算与条件");
  await p.getByLabel("分配来源").selectOption("");
  await expect(p.getByLabel("允许分配给调查修正")).toBeChecked();
  await panel(p, "规则数据");
  await table("加成").click();
  await toggle.uncheck();
  await panel(p, "计算与条件");
  await expect(p.getByLabel("允许分配给调查修正")).toHaveCount(0);
  await expect(btn(p, "导出 MOD")).toBeEnabled();
});

test("Generated results follow paid bonuses, refunds, PDF output, installed role creation and source navigation", async ({
  page: p,
  browser,
}) => {
  await open(p);
  await convert(p);
  await btn(p, "生成 2 项").click();
  const cards = p.locator(".formulaCard");
  await expect(cards).toHaveCount(3);
  const adjustment = await cards.nth(1).getByLabel("目标数值项").inputValue();
  const second = await cards.nth(2).getByLabel("目标数值项").inputValue();
  await panel(p, "工程信息");
  await p.getByLabel("规则包名称").fill("远行手记 · 研习修正");
  await p.getByLabel("包标识").fill("journey.derived");
  await p.getByLabel("许可").fill("Apache-2.0");
  await panel(p, "PDF 映射");
  await p
    .getByLabel("添加 PDF 模板")
    .setInputFiles("examples/journey/record.pdf");
  await p.getByLabel("绑定 Skill.Observe").selectOption(adjustment);
  await p.getByLabel("绑定 Skill.Note").selectOption(second);
  await p.getByLabel("绑定 Hero.Name").selectOption("name");
  await p.getByLabel("绑定 Hero.Inspiration").selectOption("inspiration");
  await p.getByLabel("绑定 Hero.Story").selectOption("home");
  await p.getByLabel("绑定 Hero.Observer").selectOption("role:reader");
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await p.reload();
  const project = "output/studio/derived.trpgproject",
    file = "output/studio/derived.trpgmod";
  await download(p, "备份工程", project);
  await download(p, "导出 MOD", file);
  const m = await loadMod(readFileSync(file));
  expect(m.manifest.specVersion).toBe("0.2.6");
  expect(unpackProject(readFileSync(project)).def.tables).toEqual(m.tables);
  expect(m.rules.modifiers?.[1]).toMatchObject({
    target: adjustment,
    sourceRecord: "search",
  });
  const player = await browser.newPage({ viewport: phone });
  const errors: string[] = [];
  player.on("pageerror", (e) => errors.push(e.message));
  await player.goto(new URL("/#/rules", p.url()).href);
  await expect(btn(player, "导入规则包")).toBeEnabled();
  await player.getByLabel("规则包文件").setInputFiles(file);
  const play = (name: string) => btn(player, name).click();
  await play("确认安装");
  await play("开始车卡");
  await player.getByLabel("姓名").fill("青槐");
  await player.getByLabel("故乡").fill("望山镇");
  await player.getByRole("button", { name: /观星员/ }).click();
  await play("掷骰");
  await play("下一步");
  await expect(player.locator(".skill")).toHaveCount(2);
  const totals = player.locator(".relatedTotals b");
  await expect(totals).toHaveText(["-1", "-1"]);
  const buy = player.getByLabel("给研习项目 · 调查购买等级");
  await buy.fill("4");
  await expect(totals).toHaveText(["2", "-1"]);
  await buy.fill("2");
  await expect(totals).toHaveText(["0", "-1"]);
  await buy.fill("5");
  await expect(totals).toHaveText(["2", "-1"]);
  await player.reload();
  await expect(totals).toHaveText(["2", "-1"]);
  expect(
    await player.evaluate(() => document.documentElement.scrollWidth),
  ).toBe(phone.width);
  await play("保存角色");
  await player.locator(".skillChoice").filter({ hasText: "调查修正" }).click();
  const jump = btn(player, "查看研习项目 · 调查的数值来源");
  await expect(jump).toContainText("调查 · 8");
  await expect(jump).toBeInViewport();
  await jump.click();
  const detail = player.locator(".breakdown");
  await expect(detail.locator("h2")).toBeInViewport();
  await expect(detail).toContainText("专精 · 条件加值");
  await expect(detail.locator("dd").last()).toHaveText("8");
  await play("返回选中项");
  await expect(player.locator(".skillChoice").first()).toBeFocused();
  await expect(player.locator(".skillChoice").first()).toBeInViewport();
  await player.setViewportSize(desktop);
  await player.locator(".skillChoice").last().click();
  await expect(detail.locator("h2")).toBeInViewport();
  await play("导出可填 PDF");
  const path = "output/studio/derived.pdf";
  await download(player, "下载 PDF", path);
  const pdf = (await PDFDocument.load(readFileSync(path))).getForm();
  expect(pdf.getTextField("Skill.Observe").getText()).toBe("2");
  expect(pdf.getTextField("Skill.Note").getText()).toBe("-1");
  expect(errors).toEqual([]);
  await player.close();
});
