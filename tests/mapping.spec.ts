import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { PDFDocument, degrees } from "pdf-lib";
import { loadMod } from "../src/loader";
import { unpackProject } from "../src/studio/project";
import { studioServer, btn, start, panel, download } from "./studioHelpers";

const previewURL = studioServer();

const upload = (bytes: Uint8Array) => ({
  name: "sheet.pdf",
  mimeType: "application/pdf",
  buffer: Buffer.from(bytes),
});
const binding = (p: Page, name: string) =>
  p.getByLabel("绑定 " + name, { exact: true });

async function sharedForm() {
  const pdf = await PDFDocument.create();
  const first = pdf.addPage([480, 600]);
  const second = pdf.addPage([500, 700]);
  second.setCropBox(30, 70, 400, 580);
  second.setRotation(degrees(90));
  pdf.addPage([400, 300]); // Include a page with no widgets.
  const form = pdf.getForm();
  const name = form.createTextField("Core.Name");
  name.enableRequired();
  name.addToPage(first, {
    x: 40,
    y: 480,
    width: 280,
    height: 44,
    borderWidth: 0,
  });
  name.addToPage(second, {
    x: 80,
    y: 160,
    width: 160,
    height: 45,
    borderWidth: 0,
  });
  const score = form.createTextField("Core.Score");
  score.enableReadOnly();
  score.addToPage(first, { x: 40, y: 370, width: 130, height: 44 });
  form
    .createCheckBox("Core.Role")
    .addToPage(first, { x: 40, y: 250, width: 22, height: 22 });
  for (let i = 0; i < 42; i++)
    form.createTextField("Extra." + i).addToPage(second, {
      x: 70 + (i % 7) * 46,
      y: 260 + Math.floor(i / 7) * 55,
      width: 35,
      height: 40,
    });
  return pdf.save();
}

test("Paper editing follows shared widgets, crop, rotation, large field lists and narrow screens", async ({
  page: p,
}) => {
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto("/#/studio");
  await p.getByLabel("选择空白 PDF").setInputFiles(upload(await sharedForm()));
  await expect(p.locator(".mapProgress")).toContainText("0 / 45");
  await btn(p, "为 Core.Score 新建数据").click();
  await p.getByLabel("组件类型").selectOption("roll");
  await p.getByLabel("字段名称").fill("检定");
  await btn(p, "创建并绑定").click();
  await expect(p.getByRole("status")).toContainText(
    "必填字段尚未绑定 · Core.Name",
  );
  await expect(btn(p, "导出 MOD")).toBeDisabled();
  await expect(btn(p, "试跑")).toBeEnabled();
  await expect(
    p
      .locator(".mappingLine")
      .filter({ has: binding(p, "Core.Score") })
      .getByRole("checkbox", { name: "只读", exact: true }),
  ).toBeDisabled();
  await p.getByLabel("筛选字段").selectOption("checkbox");
  await btn(p, "1 项必填未绑定").click();
  await expect(binding(p, "Core.Name")).toBeFocused();
  await binding(p, "Core.Name").selectOption("name");
  await expect(btn(p, "导出 MOD")).toBeEnabled();
  await btn(p, "切换位置 Core.Name").click();
  const widget = btn(p, "纸面字段 Core.Name 位置 2");
  await expect(widget).toHaveAttribute("aria-pressed", "true");
  await expect(widget).toHaveAttribute("data-status", "bound");
  await expect(p.getByLabel("预览页码")).toHaveValue("2");
  for (const action of ["放大", "适合整页", "适合宽度"]) {
    await btn(p, action).click();
    const field = (await widget.boundingBox())!,
      sheet = (await p.locator(".mapPaper canvas").boundingBox())!;
    for (const [actual, expected] of [
      [field.x - sheet.x, (90 / 580) * sheet.width],
      [field.y - sheet.y, (50 / 400) * sheet.height],
      [field.width, (45 / 580) * sheet.width],
      [field.height, (160 / 400) * sheet.height],
    ])
      expect(Math.abs(actual - expected)).toBeLessThan(1);
  }
  await p.getByLabel("搜索字段").fill("角色名");
  await expect(p.locator(".mappingLine")).toHaveCount(1);
  await btn(p, "纸面字段 Extra.41").click();
  await expect(binding(p, "Extra.41")).toBeFocused();
  await expect(p.getByLabel("搜索字段")).toHaveValue("");
  await btn(p, "上一组字段").click();
  await btn(p, "下一组字段").click();
  await expect(binding(p, "Extra.41")).toBeVisible();
  await btn(p, "下一页").click();
  await expect(p.getByLabel("第 3 页预览")).toBeVisible();
  await expect(p.locator(".mapWidget")).toHaveCount(0);
  await p.getByLabel("筛选页码").selectOption("2");
  await p.getByLabel("筛选字段").selectOption("bound");
  await expect(p.locator(".mappingLine")).toHaveCount(1);
  await btn(p, "定位 Core.Name").click();
  await expect(widget).toBeVisible();
  await p.setViewportSize({ width: 360, height: 800 });
  await btn(p, "纸面字段 Extra.41").click();
  await expect(binding(p, "Extra.41")).toBeInViewport();
  await btn(p, "定位 Extra.41").click();
  await expect(btn(p, "纸面字段 Extra.41")).toBeInViewport();
  await btn(p, "列表视图").click();
  await expect(binding(p, "Extra.41")).toBeInViewport();
  expect(
    await p
      .locator(".mappingWorkbench")
      .evaluate((e) => e.scrollWidth - e.clientWidth),
  ).toBe(0);
  await btn(p, "纸面视图").click();
  for (const n of [1, 2, 1, 3, 2])
    await p.getByLabel("预览页码").selectOption(String(n));
  await expect(p.getByLabel("第 2 页预览")).toBeVisible();
  expect(errors).toEqual([]);
});

test("A blank author can add data from paper, undo as a unit, pack, install and export both pages", async ({
  page: p,
  browser,
}, info) => {
  await p.route("**/starlight.trpgmod", (route) => route.abort());
  await p.goto("/#/studio");
  await btn(p, "新建空白工程").click();
  await btn(p, "展示页面").click();
  await btn(p, "连接确认").click();
  await btn(p, "添加节点").click();
  await btn(p, "创建完成").click();
  await panel(p, "PDF 映射");
  const source = await sharedForm();
  await p.getByLabel("添加 PDF 模板").setInputFiles(upload(source));
  await btn(p, "纸面字段 Core.Name 位置 1").click();
  await btn(p, "为 Core.Name 新建数据").click();
  await p.getByLabel("字段名称").fill("角色名");
  await btn(p, "创建并绑定").click();
  await expect(btn(p, "导出 MOD")).toBeEnabled();
  await btn(p, "撤销").click();
  await expect(binding(p, "Core.Name").locator("option")).toHaveCount(1);
  await expect(btn(p, "导出 MOD")).toBeDisabled();
  await btn(p, "重做").click();
  await btn(p, "为 Core.Score 新建数据").click();
  await p.getByLabel("组件类型").selectOption("roll");
  await p.getByLabel("字段名称").fill("专注");
  await p.getByLabel("骰点公式").fill("2d");
  await expect(btn(p, "创建并绑定")).toBeDisabled();
  await p.getByLabel("骰点公式").fill("2d6");
  await btn(p, "创建并绑定").click();
  await btn(p, "为 Core.Role 新建数据").click();
  await p.getByLabel("选择组名称").fill("身份");
  await p.getByLabel("选项名称").fill("旅人");
  await btn(p, "创建并绑定").click();
  await expect(p.locator(".mapProgress")).toContainText("3 / 45");
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await p.reload();
  await panel(p, "页面布局");
  await expect(p.getByLabel("骰点公式")).toHaveValue("2d6");
  const file = info.outputPath("paper.trpgmod");
  const backup = info.outputPath("paper.trpgproject");
  await download(p, "备份工程", backup);
  await download(p, "导出 MOD", file);
  const mod = await loadMod(readFileSync(file));
  expect(Buffer.from(mod.template).equals(Buffer.from(source))).toBeTruthy();
  expect(mod.pdf.bindings).toEqual(
    unpackProject(readFileSync(backup)).def.pdf.bindings,
  );
  expect(mod.pdf.bindings.map((b) => b.type)).toEqual([
    "text",
    "integer",
    "checkbox",
  ]);
  expect(mod.pages[0].components.map((c) => c.type)).toEqual([
    "input",
    "roll",
    "choice",
  ]);
  const fresh = await browser.newPage();
  await fresh.goto(previewURL("/#/rules"));
  await expect(btn(fresh, "导入规则包")).toBeEnabled();
  await fresh.getByLabel("规则包文件").setInputFiles(file);
  await btn(fresh, "确认安装").click();
  await btn(fresh, "开始车卡").click();
  await fresh.getByLabel("角色名").fill("苏遥");
  await btn(fresh, "掷骰").click();
  await fresh.getByRole("button", { name: /旅人/ }).click();
  await btn(fresh, "保存角色").click();
  await btn(fresh, "导出可填 PDF").click();
  await download(fresh, "下载 PDF", "output/studio/mapped.pdf");
  const pdf = await PDFDocument.load(readFileSync("output/studio/mapped.pdf"));
  const form = pdf.getForm();
  expect(form.getTextField("Core.Name").getText()).toBe("苏遥");
  expect(form.getTextField("Core.Name").acroField.getWidgets()).toHaveLength(2);
  expect(form.getTextField("Core.Score").isReadOnly()).toBe(true);
  expect(form.getCheckBox("Core.Role").isChecked()).toBe(true);
  await btn(fresh, "返回工作区").click();
  await panel(p, "工程信息");
  await p.getByLabel("规则包简介").fill("第二版在附页重复显示姓名。");
  await btn(p, "递增版本").click();
  await panel(p, "PDF 映射");
  await binding(p, "Extra.0").selectOption({ index: 1 });
  const update = info.outputPath("paper-update.trpgmod");
  await download(p, "导出 MOD", update);
  const revised = await loadMod(readFileSync(update));
  expect(revised.lock.id).toBe(mod.lock.id);
  expect(revised.lock.version).toBe("1.0.1");
  expect(revised.lock.digest).not.toBe(mod.lock.digest);
  expect(revised.pdf.bindings).toHaveLength(4);
  await btn(fresh, "规则库").click();
  await expect(btn(fresh, "导入规则包")).toBeEnabled();
  await fresh.getByLabel("规则包文件").setInputFiles(update);
  await btn(fresh, "确认安装").click();
  await expect(btn(fresh, "开始车卡")).toHaveCount(2);
  await btn(fresh, "角色仓库").click();
  await fresh.locator(".openSheet").click();
  await expect(fresh.getByText(/规则 v1\.0\.0/)).toBeVisible();
  await btn(fresh, "导出可填 PDF").click();
  const old = info.outputPath("after-update.pdf");
  await download(fresh, "下载 PDF", old);
  const restored = (await PDFDocument.load(readFileSync(old))).getForm();
  expect(restored.getTextField("Core.Score").getText()).toBe(
    form.getTextField("Core.Score").getText(),
  );
  expect(restored.getTextField("Extra.0").getText() ?? "").toBe("");
  await fresh.close();
});

test("Template changes retain only exact compatible names with consent and do not destroy drafts on cancel or failure", async ({
  page: p,
}) => {
  await start(p);
  await panel(p, "PDF 映射");
  await p.getByLabel("保留匹配绑定").check();
  const form = await PDFDocument.create();
  const pg = form.addPage();
  const name = form.getForm().createTextField("Hero.Name");
  name.enableReadOnly();
  name.addToPage(pg, { x: 40, y: 450, width: 200, height: 50 });
  form
    .getForm()
    .createTextField("Hero.Observer")
    .addToPage(pg, { x: 40, y: 350 });
  form.getForm().createCheckBox("Hero.Story").addToPage(pg, { x: 40, y: 250 });
  form
    .getForm()
    .createTextField("Hero.inspiration")
    .addToPage(pg, { x: 40, y: 150 });
  const valid = upload(await form.save());
  const replace = p.getByLabel("更换模板");
  await replace.setInputFiles(upload(new Uint8Array([1, 2, 3])));
  await expect(p.getByRole("alert")).toContainText("无法替换模板");
  await expect(binding(p, "Hero.Story")).toHaveValue("story");
  let question = "";
  p.once("dialog", async (d) => {
    question = d.message();
    await d.dismiss();
  });
  await replace.setInputFiles(valid);
  await expect.poll(() => question).toContain("保留 1 个");
  expect(question).toContain("将移除 5 项");
  expect(question).toContain("改为只读 1 项");
  await expect(binding(p, "Hero.Story")).toHaveValue("story");
  p.once("dialog", (dialog) => dialog.accept());
  await replace.setInputFiles(valid);
  await expect(p.locator(".mapProgress")).toContainText("1 / 4");
  await expect(binding(p, "Hero.Name")).toHaveValue("name");
  await expect(
    p
      .locator(".mappingLine")
      .filter({ has: binding(p, "Hero.Name") })
      .getByRole("checkbox", { name: "只读", exact: true }),
  ).toBeChecked();
  await expect(binding(p, "Hero.Observer")).toHaveValue("");
  await expect(binding(p, "Hero.inspiration")).toHaveValue("");
  await btn(p, "撤销").click();
  await expect(binding(p, "Hero.Story")).toHaveValue("story");
  await expect(p.locator(".mapProgress")).toContainText("6 / 6");
});

test("Sequential mapping protects other bindings, crosses pages and commits only after review", async ({
  page: p,
}) => {
  await start(p);
  await panel(p, "PDF 映射");
  p.once("dialog", (dialog) => dialog.accept());
  await p.getByLabel("更换模板").setInputFiles(upload(await sharedForm()));
  await binding(p, "Core.Name").selectOption("name");
  const dialog = p.getByRole("dialog");
  const pick = (name: string) =>
    dialog.getByRole("button", { name, exact: true }).click();
  async function begin() {
    await btn(p, "连续绑定").click();
    await dialog.getByLabel("数据类别").selectOption("数值项");
    await pick("全选");
    await pick("开始点选");
  }
  await begin();
  await pick("纸面字段 Core.Name 位置 1");
  await expect(dialog.getByRole("alert")).toContainText("已有绑定");
  await pick("纸面字段 Core.Role");
  await expect(dialog.getByRole("alert")).toContainText("请选择文本框");
  await pick("纸面字段 Core.Score");
  await pick("取消");
  await expect(binding(p, "Core.Score")).toHaveValue("");
  await begin();
  await pick("纸面字段 Core.Score");
  await pick("下一页");
  await pick("纸面字段 Extra.41");
  await pick("退一步");
  await expect(dialog.getByRole("button", { name: "应用绑定" })).toBeDisabled();
  await dialog.getByLabel("按字段名点选").selectOption("Extra.1");
  await pick("应用绑定");
  await expect(binding(p, "Core.Score")).toHaveValue("skill.observe");
  await expect(binding(p, "Extra.1")).toHaveValue("skill.note");
  await btn(p, "撤销").click();
  await expect(p.locator(".mapProgress")).toContainText("1 / 45");
  await btn(p, "重做").click();
  await expect(p.locator(".mapProgress")).toContainText("3 / 45");
  await p.setViewportSize({ width: 360, height: 800 });
  await btn(p, "连续绑定").click();
  await dialog.getByLabel("数据类别").selectOption("选项");
  await dialog.getByRole("checkbox").first().check();
  await pick("开始点选");
  await pick("纸面字段 Core.Role");
  await expect(
    dialog.getByRole("button", { name: "应用绑定" }),
  ).toBeInViewport();
  expect(await dialog.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
  await pick("应用绑定");
  await btn(p, "列表视图").click();
  await expect(binding(p, "Core.Role")).toHaveValue(
    "identity:identity.observer",
  );
});
