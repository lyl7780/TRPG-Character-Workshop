import { test, expect, type Page } from "@playwright/test";
import { btn, panel, studioServer } from "./studioHelpers";
import { formFixture } from "./formFixture";
import { readFileSync } from "node:fs";
import { unpackProject } from "../src/studio/project";
import { loadMod } from "../src/loader";

studioServer();
const guide = (p: Page) => p.getByRole("dialog", { name: "制作清单" });
const click = (p: Page, name: string) => btn(p, name).click();
async function checkWidth(p: Page) {
  const widths = await p.evaluate(() =>
    [
      document.documentElement,
      ...document.querySelectorAll(
        "dialog[open], .guideRow,.guideDetail,.studioEntryRow,.fbSetup,.trialDone",
      ),
    ].map((el) => el.scrollWidth - el.clientWidth),
  );
  expect(Math.max(...widths)).toBeLessThanOrEqual(1);
}

test("the optional checklist has a one-undo start, supports partial drafts, and does not require a form or preset", async ({
  page: p,
}) => {
  await p.route("**/catalog.json", (r) => r.fulfill({ json: [] }));
  await p.goto("/#/studio");
  await click(p, "新建空白工程");
  await expect(p.locator(".graphNode")).toHaveCount(0);
  await click(p, "制作清单");
  await expect(guide(p)).toContainText("尚无页面");
  await p.keyboard.press("Escape");
  await expect(guide(p)).toHaveCount(0);
  await click(p, "制作清单");
  await click(p, "创建起始页");
  await expect(p.getByLabel("字段名称")).toHaveValue("角色名");
  await expect(btn(p, "导出 MOD")).toBeEnabled();
  await click(p, "撤销");
  await panel(p, "车卡流程");
  await expect(p.locator(".graphNode")).toHaveCount(0);
  await expect(btn(p, "试跑")).toBeDisabled();
  await click(p, "重做");
  await expect(p.locator(".graphNode")).toHaveCount(2);
  await click(p, "制作清单");
  await expect(guide(p)).toContainText("建议核对");
  await click(p, "编辑工程信息");
  await expect(p.getByLabel("规则包名称")).toBeFocused();
  await p.getByLabel("规则包名称").fill("");
  await click(p, "制作清单");
  await expect(guide(p)).toContainText("请填写规则包名称");
  await click(p, "定位到工程信息");
  await p.getByLabel("规则包名称").fill("风岬:驿站");
  await click(p, "试跑");
  await p.getByRole("textbox", { name: "角色名", exact: true }).fill("试作");
  await click(p, "返回编辑器");
  await click(p, "制作清单");
  await expect(guide(p)).toContainText("上次未走完");
  await expect(guide(p)).toContainText("可导出 MOD");
  await click(p, "开始试跑");
  await click(p, "复测上次试跑");
  await expect(btn(p, "导出 MOD")).toHaveCount(0);
  await click(p, "完成试跑");
  await expect(btn(p, "测试导出 PDF")).toHaveCount(0);
  const file = p.waitForEvent("download");
  await click(p, "导出 MOD");
  expect((await file).suggestedFilename()).toBe("风岬_驿站-v1.0.0.trpgmod");
  await click(p, "返回编辑器");
  await click(p, "制作清单");
  await expect(guide(p)).toContainText("已走到结束节点");
  await expect(guide(p)).toContainText("本机已有导出记录");
  await p.reload();
  await click(p, "制作清单");
  await expect(guide(p)).toContainText("本机已有导出记录");
  await expect(guide(p)).toContainText("本次尚未试跑");
  await click(p, "查看版本号");
  await p.getByLabel("规则包简介").fill("新版说明");
  await expect(p.getByLabel("版本号")).toHaveValue("1.0.0");
  await expect(p.getByLabel("规则包简介")).toHaveValue("新版说明");
  await click(p, "制作清单");
  await expect(guide(p)).toContainText("版本号已占用");
  await click(p, "改用 v1.0.1");
  await expect(p.getByLabel("版本号")).toHaveValue("1.0.1");
});

test("paper pick and review can move the name across filters, undo, and exclude a private source filename", async ({
  page: p,
}) => {
  const name = "仅本机可见" + "很长的文件名".repeat(16) + ".PDF";
  await p.goto("/#/studio");
  await p.getByLabel("选择空白 PDF").setInputFiles({
    name,
    mimeType: "application/pdf",
    buffer: Buffer.from(await formFixture()),
  });
  await expect(p.locator(".mapProgress")).toContainText("0 / 7");
  await click(p, "制作清单");
  await click(p, "从字段批量新建");
  const box = p.getByRole("dialog", { name: "从 PDF 批量新建" });
  const field = (key: string) => box.getByLabel(key, { exact: true });
  await box.getByRole("button", { name: "纸面字段 Tag" }).click();
  await field("显示名称 Tag").fill("原有的旅签");
  await box.getByRole("button", { name: /用此格写入角色名/ }).click();
  await expect(field("生成类型 Tag")).toHaveValue("name");
  await click(p, "全选匹配 7 项");
  await field("生成类型 Roll").selectOption("roll");
  await click(p, "核对与放置");
  const role = field("角色名写入的 PDF 字段");
  await expect(role.locator('option[value="Roll"]')).toHaveCount(0);
  await expect(role.locator('option[value="Mark.1"]')).toHaveCount(0);
  await field("查找本批 PDF 字段").fill("Mark");
  await role.selectOption("Traveler.Name");
  await click(p, "撤回上次字段修改");
  await expect(role).toHaveValue("Tag");
  await role.selectOption("");
  await expect(field("显示名称 Tag")).toHaveValue("原有的旅签");
  await role.selectOption("Traveler.Name");
  await expect(field("生成类型 Tag")).toHaveValue("input");
  await click(p, "批量改名");
  await expect(role).toBeDisabled();
  await click(p, "放弃改名");
  await p.setViewportSize({ width: 360, height: 800 });
  await checkWidth(p);
  await click(p, "应用 7 个绑定");
  await expect(p.locator(".mapProgress")).toContainText("7 / 7");
  await click(p, "制作清单");
  for (const label of [
    "页面与规则",
    "PDF 映射",
    "展示与信息",
    "试跑车卡",
    "打包与更新",
  ]) {
    await guide(p).locator(".guideRow").filter({ hasText: label }).click();
    await checkWidth(p);
  }
  const project = p.waitForEvent("download");
  await guide(p).getByRole("button", { name: "备份工程" }).click();
  const backup = await project;
  const draft = unpackProject(readFileSync(await backup.path())).def;
  expect(
    draft.pdf.bindings.find((b) => b.field === "Traveler.Name")?.source,
  ).toBe(draft.model.nameField);
  expect(backup.suggestedFilename()).not.toContain("仅本机");
  const mod = p.waitForEvent("download");
  await click(p, "导出 MOD");
  const out = await mod;
  expect(out.suggestedFilename()).not.toContain("仅本机");
  const loaded = await loadMod(readFileSync(await out.path()));
  expect(JSON.stringify([draft, loaded.manifest])).not.toContain("仅本机");
  await click(p, "返回工程列表");
  await p.reload();
  await expect(p.locator(".projectSource")).toHaveText(name);
  await checkWidth(p);
});

test("a conflicting download from a completed trial preserves the replay when selecting a free version", async ({
  page: p,
}) => {
  await p.goto("/#/studio");
  await click(p, "新建空白工程");
  await click(p, "制作清单");
  await click(p, "创建起始页");
  await panel(p, "工程信息");
  const original = p.waitForEvent("download");
  await click(p, "导出 MOD");
  await original;
  await p.getByLabel("规则包简介").fill("只改一句");
  await click(p, "试跑");
  await p.getByRole("textbox", { name: "角色名", exact: true }).fill("林桥");
  await click(p, "完成试跑");
  await p.setViewportSize({ width: 320, height: 720 });
  let count = 0;
  p.on("download", () => count++);
  await click(p, "导出 MOD");
  await expect(p.getByRole("alert")).toContainText("同标识、同版本");
  await checkWidth(p);
  await click(p, "改用 v1.0.1");
  expect(count).toBe(0);
  await click(p, "试跑");
  await click(p, "复测上次试跑");
  await expect(p.locator(".trialResult")).toContainText("保持一致");
  const file = p.waitForEvent("download");
  await click(p, "导出 MOD");
  expect((await file).suggestedFilename()).toContain("-v1.0.1.");
  await expect(p.locator(".trialRelease")).toContainText("导入规则包");
  await checkWidth(p);
  expect(count).toBe(1);
});
