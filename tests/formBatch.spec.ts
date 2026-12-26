import { test, expect, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { readFileSync } from "node:fs";
import { loadMod } from "../src/loader";
import { unpackProject } from "../src/studio/project";
import { studioServer, btn, panel, download } from "./studioHelpers";
import { formFixture } from "./formFixture";

const previewURL = studioServer();
const upload = async (count = 0) => ({
  name: "fields.pdf",
  mimeType: "application/pdf",
  buffer: Buffer.from(await formFixture(count)),
});
const dialog = (p: Page) => p.getByRole("dialog", { name: "从 PDF 批量新建" });
const head = (p: Page) => p.locator(".mapProgress");
const control = (p: Page, name: string) =>
  dialog(p).getByLabel(name, { exact: true });
const button = (p: Page, name: string) =>
  dialog(p).getByRole("button", { name, exact: true });
async function open(p: Page, count = 0) {
  await p.goto("/#/studio");
  await p.getByLabel("选择空白 PDF").setInputFiles(await upload(count));
  await expect(head(p)).toContainText("0 / " + (7 + count));
}
async function sizeCheck(p: Page) {
  const overflow = await dialog(p).evaluate((el) =>
    [
      el,
      ...el.querySelectorAll<HTMLElement>(
        ".fbBody,.fbHead,.fbFoot,.fbList,.fbSetup,.fbFields",
      ),
    ].map((box) => box.scrollWidth - box.clientWidth),
  );
  expect(Math.max(...overflow)).toBeLessThanOrEqual(1);
}

test("selects a shared widget only once, leaves existing bindings untouched, and discards a cancelled batch", async ({
  page: p,
}) => {
  await open(p);
  await p.getByLabel("绑定 Tag", { exact: true }).selectOption("name");
  await btn(p, "批量新建").click();
  const box = dialog(p);
  await expect(box).toContainText("全选匹配 6 项");
  await button(p, "纸面字段 Tag").click();
  await expect(box.getByRole("alert")).toContainText("已绑定");
  await expect(control(p, "选取 Tag")).toHaveCount(0);
  await button(p, "纸面字段 Traveler.Name 位置 1").click();
  await expect(control(p, "选取 Traveler.Name")).toBeChecked();
  await expect(
    control(p, "生成类型 Traveler.Name").locator('option[value="name"]'),
  ).toHaveCount(0);
  await control(p, "批量筛选页码").selectOption("2");
  await expect(button(p, "纸面字段 Traveler.Name 位置 2")).toHaveAttribute(
    "data-status",
    "picked",
  );
  await button(p, "纸面字段 Traveler.Name 位置 2").click();
  await expect(box).toContainText("已选 0 项");
  await button(p, "撤回上次字段修改").click();
  await expect(box).toContainText("已选 1 项");
  await control(p, "显示名称 Traveler.Name").fill("第二个名字");
  await button(p, "清空已选").click();
  await button(p, "撤回上次字段修改").click();
  await expect(control(p, "显示名称 Traveler.Name")).toHaveValue("第二个名字");
  await button(p, "核对与放置").click();
  await expect(button(p, "应用 1 个绑定")).toBeEnabled();
  await p.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
  await expect(head(p)).toContainText("1 / 7");
  await expect(p.getByLabel("绑定 Tag", { exact: true })).toHaveValue("name");
  await btn(p, "撤销").click();
  await expect(head(p)).toContainText("0 / 7");
});

test("turns an empty canvas into a linked flow, retaining a required name and an independent group on each PDF page", async ({
  page: p,
}) => {
  await p.goto("/#/studio");
  await btn(p, "新建空白工程").click();
  await panel(p, "PDF 映射");
  await p.getByLabel("添加 PDF 模板").setInputFiles(await upload());
  await btn(p, "批量新建").click();
  await control(p, "选取 Traveler.Name").check();
  await control(p, "显示名称 Traveler.Name").fill("旅者");
  await control(p, "批量筛选类型").selectOption("check");
  await button(p, "全选匹配 3 项").click();
  await button(p, "核对与放置").click();
  await expect(dialog(p)).toContainText("首个文本「旅者」将作为角色名");
  await expect(dialog(p)).toContainText("2 张表");
  await dialog(p).getByLabel("每页组件数").fill("1");
  await expect(dialog(p)).toContainText("新建 3 页");
  await button(p, "应用 4 个绑定").click();
  await expect(head(p)).toContainText("4 / 7");
  await expect(btn(p, "导出 MOD")).toBeEnabled();
  await btn(p, "撤销").click();
  await expect(head(p)).toContainText("0 / 7");
  await btn(p, "重做").click();
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await p.reload();
  await panel(p, "PDF 映射");
  await expect(head(p)).toContainText("4 / 7");
  await btn(p, "试跑").click();
  await p.getByRole("textbox", { name: "旅者", exact: true }).fill("岸");
  await btn(p, "下一步").click();
  await btn(p, "Mark.1").click();
  await btn(p, "Mark.2").click();
  await btn(p, "下一步").click();
  await btn(p, "Mark.3").click();
  await btn(p, "完成试跑").click();
  await expect(p.getByText("试跑完成", { exact: true })).toBeVisible();
});
test("previews pasted labels and rolls, publishes mixed fields, hides blanks on the card, and reopens exported values", async ({
  page: p,
  browser,
}, testInfo) => {
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await open(p);
  await btn(p, "批量新建").click();
  const box = dialog(p);
  await button(p, "全选匹配 7 项").click();
  await control(p, "生成类型 Traveler.Name").selectOption("name");
  await control(p, "显示名称 Roll").fill("行程");
  await control(p, "显示名称 Tag").fill("旅签");
  await control(p, "显示名称 Details").fill("行旅笔记");
  await button(p, "核对与放置").click();
  const search = control(p, "查找本批 PDF 字段");
  await search.fill("Roll");
  await button(p, "1 项输入改为掷骰").click();
  await box.getByLabel("骰点公式").fill("2d");
  await expect(button(p, "应用 7 个绑定")).toBeDisabled();
  await box.getByLabel("骰点公式").fill("2d6");
  await box.getByLabel("重掷次数").fill("1");
  await box.getByLabel("保留最高结果").check();
  await search.fill("Mark.");
  await button(p, "批量改名").click();
  const paste = box.getByLabel("粘贴名称");
  await paste.fill("纸张\n墨水");
  await expect(button(p, "采用名称")).toBeDisabled();
  await expect(button(p, "应用 7 个绑定")).toBeDisabled();
  await expect(search).toBeDisabled();
  await paste.fill("纸张\n墨水\n回函");
  await button(p, "采用名称").click();
  await expect(control(p, "显示名称 Mark.3")).toHaveValue("回函");
  await button(p, "撤回上次字段修改").click();
  await expect(control(p, "显示名称 Mark.3")).toHaveValue("Mark.3");
  await control(p, "批量筛选类型").selectOption("check");
  await button(p, "批量改名").click();
  await paste.fill("纸张\n墨水\n回函");
  await button(p, "采用名称").click();
  await box.getByLabel("选项列表名称").fill("携带物品");
  await box.getByLabel("勾选方式").selectOption("limit");
  await box.getByLabel("最多选几项").fill("4");
  await expect(box.getByRole("alert")).toContainText("1 至 3");
  await box.getByLabel("最多选几项").fill("2");
  await box.getByLabel("每组至少选一项").check();
  await box.getByLabel("放置页面").selectOption("");
  await box.getByLabel("每页组件数").fill("2");
  await box.getByLabel("新页面标题").fill("旅程");
  await expect(box).toContainText("新增 4 个组件");
  await expect(box).toContainText("新建 2 页");
  await button(p, "上一步").click();
  await expect(control(p, "生成类型 Roll")).toHaveValue("roll");
  await expect(control(p, "显示名称 Mark.1")).toHaveValue("纸张");
  await button(p, "核对与放置").click();
  await button(p, "应用 7 个绑定").click();
  await expect(head(p)).toContainText("7 / 7");
  await expect(btn(p, "批量新建")).toBeDisabled();
  await panel(p, "成卡展示");
  await btn(p, "按车卡页面生成").click();
  await expect(p.locator(".spotlightValue")).toHaveCount(1);
  await expect(btn(p, "按车卡页面生成")).toHaveCount(0);
  await btn(p, "撤销").click();
  await expect(btn(p, "按车卡页面生成")).toBeVisible();
  await btn(p, "重做").click();
  const project = testInfo.outputPath("journey.trpgproject"),
    file = testInfo.outputPath("journey.trpgmod");
  await download(p, "备份工程", project);
  await download(p, "导出 MOD", file);
  const d = unpackProject(readFileSync(project)).def,
    mod = await loadMod(readFileSync(file));
  expect(d.pdf).toEqual(mod.pdf);
  expect(d.manifest.specVersion).toBe("0.2.9");
  expect(d.model.fields).toHaveLength(5);
  expect(d.pages.map((pg) => pg.components.length)).toEqual([1, 2, 2]);
  expect(d.model.sheet?.sections[0]).toMatchObject({
    layout: "spotlight",
    hideEmpty: true,
  });
  expect(d.tables.collections![0].rows.map((r) => r.name)).toEqual([
    "纸张",
    "墨水",
    "回函",
  ]);
  const fresh = await browser.newPage({
    viewport: { width: 390, height: 860 },
  });
  fresh.on("pageerror", (e) => errors.push(e.message));
  await fresh.goto(previewURL("/#/rules"));
  const click = (name: string) => btn(fresh, name).click();
  await expect(btn(fresh, "导入规则包")).toBeEnabled();
  await fresh.getByLabel("规则包文件").setInputFiles(file);
  await click("确认安装");
  await click("开始车卡");
  await fresh
    .getByRole("textbox", { name: "角色名", exact: true })
    .fill("云杉");
  await click("下一步");
  await click("掷骰");
  await click("重掷");
  await fresh.getByRole("textbox", { name: /旅签/ }).fill("西岸");
  await click("下一步");
  await fresh.reload();
  await click("纸张");
  await click("回函");
  await expect(btn(fresh, "墨水")).toBeDisabled();
  await click("保存角色");
  const card = fresh.locator(".characterCard");
  await expect(card.locator(".spotlightValue")).toHaveText("云杉");
  await expect(card).toContainText("纸张、回函");
  await expect(card).not.toContainText("行旅笔记");
  await click("导出可填 PDF");
  const pdf = "output/studio/batch-form.pdf";
  await download(fresh, "下载 PDF", pdf);
  const form = (await PDFDocument.load(readFileSync(pdf))).getForm();
  expect(form.getTextField("Traveler.Name").getText()).toBe("云杉");
  expect(
    form.getTextField("Traveler.Name").acroField.getWidgets(),
  ).toHaveLength(2);
  expect(form.getTextField("Tag").getText()).toBe("西岸");
  expect(form.getTextField("Roll").isReadOnly()).toBe(true);
  expect(form.getCheckBox("Mark.1").isChecked()).toBe(true);
  expect(form.getCheckBox("Mark.2").isChecked()).toBe(false);
  expect(form.getCheckBox("Mark.3").isChecked()).toBe(true);
  expect(errors).toEqual([]);
  await fresh.close();
});
test("works across several result pages at phone width and preserves all picks through filtering, naming and review", async ({
  page: p,
}, ti) => {
  await open(p, 123);
  await p.setViewportSize({ width: 320, height: 720 });
  await btn(p, "批量新建").click();
  const box = dialog(p);
  await sizeCheck(p);
  await button(p, "看纸面").click();
  await button(p, "纸面字段 Traveler.Name 位置 1").click();
  await button(p, "看列表").click();
  await control(p, "生成类型 Traveler.Name").selectOption("name");
  await button(p, "下一批字段").click();
  await expect(box.locator(".fbPages")).toContainText("25–48 / 130");
  await control(p, "批量筛选页码").selectOption("2");
  await control(p, "批量筛选类型").selectOption("check");
  await control(p, "选取 Mark.3").check();
  await button(p, "Mark.3").click();
  await expect(button(p, "纸面字段 Mark.3")).toHaveAttribute(
    "data-status",
    "picked",
  );
  await button(p, "看列表").click();
  await control(p, "批量筛选页码").selectOption("");
  await control(p, "批量筛选类型").selectOption("");
  await button(p, "全选匹配 130 项").click();
  await control(p, "只看已选").check();
  await control(p, "查找本批 PDF 字段").fill("Entry.122");
  await control(p, "显示名称 Entry.122").fill("远途");
  await button(p, "核对与放置").click();
  await expect(box).toContainText("0.2.17");
  await expect(box).toContainText("新增 128 个组件");
  await expect(box).toContainText("新建 6 页");
  await box.getByLabel("放置页面").selectOption("profile");
  await expect(box.getByRole("alert")).toContainText("还可放置 119 个组件");
  await box.getByLabel("放置页面").selectOption("");
  await box.getByLabel("每页组件数").fill("1");
  await expect(button(p, "应用 130 个绑定")).toBeDisabled();
  await box.getByLabel("每页组件数").fill("45");
  await expect(box).toContainText("新建 3 页");
  await button(p, "126 项输入改为掷骰").click();
  await expect(box.getByRole("alert")).toContainText("最多 120 个");
  await button(p, "撤回上次字段修改").click();
  await control(p, "查找本批 PDF 字段").fill("Entry.122");
  await expect(control(p, "显示名称 Entry.122")).toHaveValue("远途");
  await sizeCheck(p);
  for (const width of [390, 820, 900, 1280]) {
    await p.setViewportSize({ width, height: 790 });
    await sizeCheck(p);
  }
  await button(p, "应用 130 个绑定").click();
  await expect(head(p)).toContainText("130 / 130");
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await p.reload();
  await panel(p, "PDF 映射");
  await expect(head(p)).toContainText("130 / 130");
  const out = ti.outputPath("large.trpgmod");
  await download(p, "导出 MOD", out);
  const mod = await loadMod(readFileSync(out));
  expect(mod.manifest.specVersion).toBe("0.2.17");
  expect(mod.pdf.bindings).toHaveLength(130);
  expect(mod.pages.map((pg) => pg.components.length)).toEqual([1, 45, 45, 38]);
  expect(mod.model.fields.at(-1)?.label).toBe("远途");
});
