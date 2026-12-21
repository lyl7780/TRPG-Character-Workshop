import { test, expect, type Page } from "@playwright/test";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { btn, download, panel, studioServer } from "./studioHelpers";
import { starterProject, starters } from "../src/studio/start";
import { packProject, unpackProject, compile } from "../src/studio/project";
import { selection } from "../src/data";
studioServer();
const sample = () =>
  starterProject(starters.find((s) => s.name === "无放回抽取")!);
const input = (p: Page) => p.getByLabel("选择工程或 MOD");
const feedback = (p: Page) => p.locator(".importNotice");
function data(name: string, bytes: Uint8Array) {
  return {
    name,
    mimeType: "application/octet-stream",
    buffer: Buffer.from(bytes),
  };
}
function backup(issue = false) {
  const z = unzipSync(packProject(sample()));
  const raw = JSON.parse(strFromU8(z["project.json"]));
  raw.def.model.sheet.sections[2].wide = false;
  raw.def.pages[0].components[0].wide = false;
  raw.def.model.fields[2].required = false;
  if (issue) raw.def.model.fields[1].deck.redraws = 26;
  z["project.json"] = strToU8(JSON.stringify(raw));
  return data("试用规则.TRPGPROJECT", zipSync(z));
}
async function retry(
  p: Page,
  file: Parameters<ReturnType<typeof input>["setInputFiles"]>[0],
) {
  const wait = p.waitForEvent("filechooser");
  await btn(p, "重新选择文件").click();
  await (await wait).setFiles(file);
}
async function fit(p: Page) {
  for (const width of [320, 390, 768, 1280]) {
    await p.setViewportSize({ width, height: width > 600 ? 820 : 660 });
    expect(
      await feedback(p).evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
    expect(
      await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(1);
  }
}
test("Preview only unambiguous fixes, cancel without a write, then import a new project and export an ordinary backup", async ({
  page: p,
}, info) => {
  const click = (name: string) => btn(p, name).click();
  await p.goto("/#/studio");
  await click("新建空白工程");
  await panel(p, "工程信息");
  await p.getByLabel("规则包名称").fill("保留此工程");
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await click("返回工程列表");
  const projects = p.locator(".projectOpen");
  await expect(projects).toHaveCount(1);
  const original = backup();
  await input(p).setInputFiles(original);
  const notice = feedback(p);
  await expect(notice).toContainText("可以修复 2 处格式问题");
  await expect(notice).toContainText("第 3 个分组「行囊」");
  await expect(notice).toContainText("第 1 页「出发准备」");
  await expect(notice.locator("code[dir]").first()).toBeHidden();
  await notice.locator("summary").click();
  await expect(notice.locator("code[dir]").last()).toContainText(
    "project.json#/def/model/sheet/sections/2/wide",
  );
  await fit(p);
  await click("取消导入");
  await expect(notice).toHaveCount(0);
  await p.reload();
  await expect(projects).toHaveCount(1);
  await expect(projects).toContainText("保留此工程");
  await input(p).setInputFiles(original);
  await click("导入修复副本");
  await expect(btn(p, "节点 出发准备")).toBeVisible();
  await p.reload();
  await expect(btn(p, "节点 出发准备")).toBeVisible();
  const path = info.outputPath("fixed.trpgproject");
  await download(p, "备份工程", path);
  const d = unpackProject(readFileSync(path)).def;
  expect(d.model.sheet!.sections[2].wide).toBeUndefined();
  expect(d.pages[0].components[0]).not.toHaveProperty("wide");
  expect(selection(d, "cache")!.required).toBe(false);
  expect(() => unpackProject(original.buffer)).toThrow("MOD_SCHEMA");
  await click("返回工程列表");
  await expect(projects).toHaveCount(2);
  await expect(projects.filter({ hasText: "保留此工程" })).toHaveCount(1);
});
test("Every pending change can be reviewed and filtered before importing the whole repair", async ({
  page: p,
}, info) => {
  const z = unzipSync(backup().buffer);
  const raw = JSON.parse(strFromU8(z["project.json"]));
  raw.def.tables.collections[0].noAllocation = false;
  for (const row of raw.def.tables.collections[0].rows) row.archived = false;
  z["project.json"] = strToU8(JSON.stringify(raw));
  await p.goto("/#/studio");
  await input(p).setInputFiles(data("批量.trpgproject", zipSync(z)));
  const notice = feedback(p),
    search = notice.getByRole("searchbox"),
    list = notice.getByRole("listitem");
  await expect(notice.getByRole("status")).toHaveText("1–6 / 7");
  await expect(list).toHaveCount(6);
  await btn(p, "下一页修复位置").click();
  await expect(list).toHaveCount(1);
  await expect(list).toContainText("毯子");
  await search.fill("风灯");
  await expect(list).toContainText("风灯");
  await search.fill("tables/collections/0/rows");
  await expect(list).toHaveCount(4);
  await search.fill("没有这条记录");
  await expect(notice.getByRole("status")).toContainText("没有匹配");
  await btn(p, "清除查找").click();
  await expect(notice.getByRole("status")).toHaveText("1–6 / 7");
  await fit(p);
  await search.fill("绳索");
  await expect(notice).toContainText("全部 7 处");
  await btn(p, "导入修复副本").click();
  const path = info.outputPath("repaired.trpgproject");
  await download(p, "备份工程", path);
  const d = unpackProject(readFileSync(path)).def;
  expect(
    d.tables.collections![0].rows.every((r) => r.archived === undefined),
  ).toBe(true);
  expect(d.model.sheet!.sections[2].wide).toBeUndefined();
});
test("An unrecoverable setting is named precisely before any repair is offered, retrying a valid file clears the warning", async ({
  page: p,
}) => {
  await p.goto("/#/studio");
  await input(p).setInputFiles(backup(true));
  const alert = p.getByRole("alert");
  await expect(alert).toContainText("数值不能大于 20");
  await expect(alert).toContainText(
    "第 2 个字段「行前装备」 · 无放回抽取 · 重抽次数",
  );
  await expect(btn(p, "导入修复副本")).toHaveCount(0);
  await expect(p.locator(".projectOpen")).toHaveCount(0);
  await alert.locator("summary").click();
  await expect(alert.locator("code")).toHaveText(
    "project.json#/def/model/fields/1/deck/redraws",
  );
  await fit(p);
  await retry(p, data("已修正.trpgproject", packProject(sample())));
  await expect(btn(p, "节点 出发准备")).toBeVisible();
  await expect(alert).toHaveCount(0);
  await btn(p, "返回工程列表").click();
  await expect(p.locator(".projectOpen")).toHaveCount(1);
});
test("A published package stays strict, supports uppercase retry, and backups retain the original version behavior", async ({
  page: p,
}) => {
  const project = sample();
  const { bytes } = await compile(project);
  const z = unzipSync(bytes),
    file = project.def.manifest.files.model;
  const raw = JSON.parse(strFromU8(z[file]));
  raw.sheet.sections[0].wide = false;
  z[file] = strToU8(JSON.stringify(raw));
  await p.goto("/#/studio");
  await input(p).setInputFiles(data("未修正.trpgmod", zipSync(z)));
  await expect(feedback(p)).toContainText("整行显示");
  await expect(feedback(p)).toContainText("重新导出 MOD");
  await expect(btn(p, "导入修复副本")).toHaveCount(0);
  await retry(p, data("抽牌.TRPGMOD", bytes));
  await panel(p, "工程信息");
  await expect(p.getByLabel("版本号")).toHaveValue("1.0.1");
  await expect(p.getByLabel("包标识")).toHaveValue(project.def.manifest.id);
});
test("The PDF error identifies the page and field, never a filled value, and the retry button keeps the PDF picker", async ({
  page: p,
}) => {
  const pdf = await PDFDocument.create();
  pdf.addPage();
  const field = pdf.getForm().createTextField("Test.Notes");
  field.addToPage(pdf.addPage());
  field.setText("private-value");
  await p.goto("/#/studio");
  await p
    .getByLabel("选择空白 PDF")
    .setInputFiles(data("示例.PDF", await pdf.save()));
  const notice = feedback(p);
  await expect(notice).toContainText("Test.Notes（第 2 页）");
  await expect(notice).not.toContainText("private-value");
  const wait = p.waitForEvent("filechooser");
  await btn(p, "重新选择文件").click();
  const chooser = await wait;
  expect(await chooser.element().getAttribute("accept")).toBe(".pdf");
  await chooser.setFiles("examples/journey/record.pdf");
  await expect(p.getByLabel("绑定 Hero.Name")).toBeVisible();
  await expect(notice).toHaveCount(0);
});
test("A missing template, a truncated project and a character backup lead to different actions", async ({
  page: p,
}) => {
  const z = unzipSync(packProject(sample()));
  const raw = JSON.parse(strFromU8(z["project.json"]));
  raw.def.pdf.mode = "editable";
  z["project.json"] = strToU8(JSON.stringify(raw));
  await p.goto("/#/studio");
  await input(p).setInputFiles(data("缺模板.trpgproject", zipSync(z)));
  const notice = feedback(p);
  await expect(notice).toContainText("缺少模板");
  await notice.locator("summary").click();
  await expect(notice.locator("code")).toHaveText("template.pdf");
  await retry(p, data("损坏.trpgproject", new Uint8Array([1, 2, 3, 4])));
  await expect(notice).toContainText("无法读取");
  await expect(notice).not.toContainText("template.pdf");
  await btn(p, "关闭导入提示").click();
  await expect(notice).toHaveCount(0);
  await input(p).setInputFiles(data("误选.trpgchar", new Uint8Array([1])));
  await expect(notice).toContainText("这是角色备份");
  await expect(p.locator(".projectOpen")).toHaveCount(0);
  await btn(p, "前往角色仓库").click();
  await expect(p).toHaveURL(/#\/characters$/);
  await expect(btn(p, "导入角色")).toBeVisible();
});
