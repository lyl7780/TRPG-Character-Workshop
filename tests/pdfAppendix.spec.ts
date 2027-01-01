import { test, expect, type Page, type Locator } from "@playwright/test";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { btn, panel, download, studioServer } from "./studioHelpers";
import { packProject, unpackProject } from "../src/studio/project";
import { packCharacter } from "../src/backup";
import { voyageBook, voyageRoutes } from "../examples/cases/voyage";
import { loadMod } from "../src/loader";
studioServer();
const upload = (name: string, data: Uint8Array) => ({
  name,
  mimeType: "application/zip",
  buffer: Buffer.from(data),
});
const shot = async (p: Page, name: string) => {
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({
    path: "output/studio/appendix-" + name + ".png",
    animations: "disabled",
  });
};
const fits = async (el: Locator) => {
  await expect(el).toBeVisible();
  await expect
    .poll(() => el.evaluate((e) => e.scrollWidth - e.clientWidth))
    .toBeLessThanOrEqual(1);
};
async function open(p: Page, enabled = true, i = 2) {
  const { bytes, voyages } = await voyageRoutes(enabled);
  await p.goto("/#/characters");
  await expect(btn(p, "导入角色")).toBeEnabled();
  await p
    .getByLabel("角色档文件")
    .setInputFiles(
      upload(
        "航迹手册.trpgchar",
        packCharacter(voyages[i].t.draft, true, bytes),
      ),
    );
  await btn(p, "确认导入副本").click();
  await p.locator(".openSheet").click();
  await btn(p, "导出可填 PDF").click();
  return String(voyages[i].t.draft.snapshot.values.notes);
}
const ready = async (p: Page) =>
  await expect(btn(p, "下载 PDF")).toBeEnabled({ timeout: 12000 });
const expand = async (p: Page) => p.locator(".pdfToggle").click();
async function save(p: Page, tag: string) {
  await ready(p);
  const file = "output/studio/voyage-" + tag + ".pdf";
  await download(p, "下载 PDF", file);
  return PDFDocument.load(readFileSync(file));
}
test("Studio upgrades only the selected text mapping and retains it across a backup, undo, redo and reopening a MOD", async ({
  page: p,
}, info) => {
  await p.goto("/#/studio");
  await p
    .getByLabel("选择工程或 MOD")
    .setInputFiles(upload("航迹手册.trpgproject", packProject(voyageBook())));
  await panel(p, "PDF 映射");
  const note = p.getByLabel("长文附页 Notes");
  await expect(note).not.toBeChecked();
  await expect(p.getByLabel("长文附页 Listen")).toHaveCount(0);
  await expect(p.getByLabel("长文附页 Pilot")).toHaveCount(0);
  await p.getByLabel("搜索字段").fill("Notes");
  await expect(p.locator(".mapAppendix")).toContainText("最多 48 字符");
  await note.check();
  await p.getByLabel("搜索字段").clear();
  await p.getByLabel("筛选字段").selectOption("appendix");
  await expect(p.locator(".mappingLine")).toHaveCount(1);
  await expect(p.locator(".mapAppendix")).toContainText("原框标页码");
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await expect(p.locator(".mappingDesk canvas")).toBeVisible();
  await shot(p, "studio");
  await p.getByLabel("筛选字段").selectOption("");
  await btn(p, "撤销").click();
  await expect(note).not.toBeChecked();
  await btn(p, "重做").click();
  await expect(note).toBeChecked();
  await expect(p.locator(".saveState")).toHaveText("已保存");
  const file = info.outputPath("voyage.trpgproject");
  await download(p, "备份工程", file);
  const saved = unpackProject(readFileSync(file)).def;
  expect(saved.manifest.specVersion).toBe("0.2.34");
  expect(saved.pdf).toEqual(voyageBook(true).def.pdf);
  await p.reload();
  await panel(p, "PDF 映射");
  await expect(note).toBeChecked();
  const mod = info.outputPath("voyage.trpgmod");
  await download(p, "导出 MOD", mod);
  expect((await loadMod(readFileSync(mod))).pdf).toEqual(saved.pdf);
  for (const width of [820, 390, 320]) {
    await p.setViewportSize({ width, height: 830 });
    if (width <= 800) {
      await btn(p, "纸面字段 Notes").click();
      await expect(note).toBeChecked();
    }
    await p.getByLabel("筛选字段").selectOption("appendix");
    await fits(p.locator(".mappingLine"));
    await fits(p.locator(".mapAppendix"));
    if (width <= 800) await btn(p, "纸面视图").click();
  }
});
test("a legacy template blocks rather than truncating, goes directly to the correct control, and a local edit leaves the character intact", async ({
  page: p,
}) => {
  const notes = await open(p, false);
  await expect(p.getByRole("alert")).toContainText("超出表单长度限制");
  await expect(btn(p, "下载 PDF")).toBeDisabled();
  await expect(p.locator(".pdfFields")).toBeHidden();
  await btn(p, "处理字段 Notes").click();
  const field = p.getByLabel("本次导出航行笔记");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(notes);
  await field.fill("改用简报，见值守记录。");
  await ready(p);
  await expect(p.locator(".pdfAnnex")).toHaveCount(0);
  await btn(p, "关闭导出").click();
  await btn(p, "导出可填 PDF").click();
  await btn(p, "处理字段 Notes").click();
  await expect(field).toHaveValue(notes);
});
test("long notes navigate between a marker and independent multiline fields, checkbox controls stay collapsed until opened", async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 1370, height: 930 });
  const notes = await open(p);
  await ready(p);
  const nav = p.getByRole("navigation", { name: "PDF 长文附页" });
  await expect(nav).toContainText("第 2 页 · 航行笔记");
  await expect(p.locator(".pdfFields")).toBeHidden();
  await expect(p.locator(".pdfTools")).toContainText("第 1 / 2 页");
  await btn(p, "查看附页").click();
  await expect(p.locator(".pdfTools")).toContainText("第 2 / 2 页");
  await expect(p.locator(".pdfMark")).toBeInViewport();
  await shot(p, "preview");
  await btn(p, "回到原框").click();
  await expect(p.locator(".pdfTools")).toContainText("第 1 / 2 页");
  await expand(p);
  await expect(p.locator(".pdfAnnexSource")).toContainText("详见第 2 页");
  await btn(p, "查看附页 航行笔记").click();
  await expect(p.locator(".pdfMark")).toBeInViewport();
  const doc = await save(p, "long");
  expect(doc.getForm().getTextField("TCW_Appendix_1_1").getText()).toBe(notes);
  await btn(p, "导出可填 PDF").click();
  const share = btn(p, "分享预设");
  await expand(p);
  await share.click();
  await expect(btn(p, "下载 PDF")).toBeDisabled();
  const shared = await save(p, "share");
  expect(shared.getPageCount()).toBe(1);
  expect(shared.getForm().getFields()).toHaveLength(8);
  expect(shared.getForm().getTextField("Notes").getText() ?? "").toBe("");
});
test("editing can create, remove and restore multiple pages at narrow widths and never leaves an obsolete preview downloadable", async ({
  page: p,
}) => {
  await open(p, true, 0);
  await ready(p);
  await expect(p.locator(".pdfAnnex")).toHaveCount(0);
  await expand(p);
  await btn(p, "调整航行笔记").click();
  const field = p.getByLabel("本次导出航行笔记"),
    body = Array.from({ length: 49 }, (_, i) => "第 " + (i + 1) + " 段。").join(
      "\n",
    );
  await field.fill(body);
  await ready(p);
  await expect(p.locator(".pdfAnnex")).toContainText("附页 · 2");
  await btn(p, "恢复原文").click();
  await expect(btn(p, "下载 PDF")).toBeDisabled();
  await ready(p);
  await expect(p.locator(".pdfAnnex")).toHaveCount(0);
  await field.fill(body);
  await ready(p);
  await expand(p);
  await p.getByLabel("跳至附页").selectOption({ index: 2 });
  await expect(p.locator(".pdfTools")).toContainText("第 3 / 3 页");
  for (const width of [800, 390, 360, 320]) {
    await p.setViewportSize({ width, height: 855 });
    await fits(p.locator(".pdfDialog"));
    await fits(p.locator(".pdfAnnex"));
    await fits(p.locator(".pdfTools"));
    if (width === 390) await shot(p, "phone");
  }
  const doc = await save(p, "many");
  expect(doc.getPageCount()).toBe(3);
  expect(
    [1, 2]
      .map((i) =>
        doc
          .getForm()
          .getTextField("TCW_Appendix_1_" + i)
          .getText(),
      )
      .join(""),
  ).toBe(body);
});
