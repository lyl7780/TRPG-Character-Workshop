import { expect } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { readFileSync } from "node:fs";
import { strFromU8, unzipSync } from "fflate";

// Exercise a template authored outside the app, with no preset data needed.
export async function checkFormBatch(p) {
  const press = (name) => p.getByRole("button", { name, exact: true }).click();
  const pdf = await PDFDocument.create(),
    form = pdf.getForm(),
    a = pdf.addPage(),
    b = pdf.addPage();
  const role = form.createTextField("Name");
  role.enableRequired();
  for (const page of [a, b])
    role.addToPage(page, { x: 38, y: 730, width: 210, height: 40 });
  for (let i = 0; i < 120; i++)
    form.createTextField("Note." + i).addToPage(i < 60 ? a : b, {
      x: 38 + (i % 5) * 104,
      y: 50 + Math.floor((i % 60) / 5) * 50,
      width: 95,
      height: 38,
    });
  form
    .createCheckBox("Flag")
    .addToPage(b, { x: 320, y: 740, width: 20, height: 20 });
  await p
    .getByLabel("选择空白 PDF")
    .setInputFiles({
      name: "blank.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(await pdf.save()),
    });
  await press("批量新建");
  const box = p.getByRole("dialog", { name: "从 PDF 批量新建" });
  await press("全选匹配 122 项");
  await box.getByLabel("生成类型 Name", { exact: true }).selectOption("name");
  await press("核对与放置");
  await expect(box).toContainText("新建 6 页");
  await expect(box).toContainText("0.2.17");
  await press("应用 122 个绑定");
  const count = p.locator(".mapProgress");
  await expect(count).toContainText("122 / 122");
  await press("撤销");
  await expect(count).toContainText("0 / 122");
  await press("重做");
  await expect(count).toContainText("122 / 122");
  await p
    .locator(".studioRail")
    .getByRole("button", { name: "成卡展示" })
    .click();
  await press("按车卡页面生成");
  await expect(p.locator(".spotlightValue")).toHaveCount(1);
  const [backup] = await Promise.all([
    p.waitForEvent("download"),
    press("备份工程"),
  ]);
  const files = unzipSync(readFileSync(await backup.path()));
  const { def } = JSON.parse(strFromU8(files["project.json"]));
  expect(def.manifest.specVersion).toBe("0.2.17");
  expect(def.pdf.bindings).toHaveLength(122);
  expect(def.pages).toHaveLength(7);
  expect(def.model.sheet.sections).toHaveLength(7);
  expect(def.model.sheet.sections[0].layout).toBe("spotlight");
  expect(def.model.sheet.sections.every((s) => s.hideEmpty)).toBe(true);
  await press("返回工程列表");
}
