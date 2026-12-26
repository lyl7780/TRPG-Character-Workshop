import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import {
  btn,
  panel,
  openStarter,
  download,
  studioServer,
} from "./studioHelpers";
import { unpackProject } from "../src/studio/project";
import { loadMod } from "../src/loader";
import { unpackCharacter, verifyBackup } from "../src/backup";

studioServer();
const press = async (p: Page, ...labels: string[]) => {
  for (const label of labels) await btn(p, label).click();
};
const group = (p: Page, name: string) =>
  p.getByRole("group", { name, exact: true });
const heading = (p: Page) => p.getByLabel("角色名", { exact: true });
const author = (p: Page) => group(p, "点数分配 · 研习点");
const carving = (p: Page) => p.getByLabel("给雕刻购买等级");
const panelFits = async (p: Page) => {
  for (const width of [1024, 600, 390, 320]) {
    await p.setViewportSize({ width, height: 860 });
    for (const target of [
      p.locator(".panelBody"),
      author(p).locator(".jointEditor"),
    ]) {
      expect(
        await target.evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(1);
    }
  }
  await p.setViewportSize({ width: 1280, height: 970 });
};

test("a linear rule can gain a grouped price in the author UI, with multi-digit editing, undo, preview and transport", async ({
  page: p,
}, info) => {
  await openStarter(p, "联合购点");
  await panel(p, "页面布局");
  await press(p, "研习技艺");
  const section = author(p);
  const toggle = section.getByLabel("按组换算 1");
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  const size = section.getByLabel("每组等级 1");
  await expect(size).toHaveValue("2");
  await size.selectText();
  await size.pressSequentially("10");
  await expect(size).toHaveValue("10");
  await size.fill("1");
  await expect(section.getByRole("alert")).toContainText("当前保留 10");
  await size.press("Enter");
  await expect(size).toHaveValue("10");
  await section.getByLabel("计费依据 1").selectOption("paid");
  await section.getByLabel("每组花费 1").fill("4");
  await section.getByLabel("每组扣点 1").fill("2");
  await section.getByLabel("余数处理 1").selectOption("ceil");
  await expect(section.locator(".unitExample")).toContainText("5 点扣 4 点");
  await press(p, "撤销");
  await expect(section.getByLabel("余数处理 1")).toHaveValue("floor");
  await expect(section.locator(".unitExample")).toContainText("5 点扣 2 点");
  await press(p, "重做");
  await section.getByRole("button", { name: "试分配", exact: true }).click();
  const preview = section.locator(".poolPreview");
  await section.getByRole("slider", { name: /准备骰点/ }).press("End");
  await section.getByRole("slider", { name: /练习骰点/ }).press("End");
  await preview.getByRole("button", { name: "给修补分配至上限" }).click();
  await expect(preview).toContainText("已买 5 级");
  await expect(preview).toContainText("剩余 7 / 15");
  await expect(preview).toContainText("主池已花 8 点 · 计 2 组");
  await expect(preview).toContainText("下一级 2 点（差 1 点）");
  await panelFits(p);
  const path = info.outputPath("grouped.trpgproject");
  await download(p, "备份工程", path);
  const project = unpackProject(readFileSync(path));
  expect(project.def.manifest.specVersion).toBe("0.2.19");
  expect(project.def.rules.pool.jointCosts).toEqual([
    {
      pool: "supply",
      cost: 2,
      basis: "paid",
      unit: { size: 4, rounding: "ceil" },
    },
  ]);
  await toggle.uncheck();
  await expect(section.getByLabel("扣除点数 1")).toHaveValue("2");
  await expect(section.locator(".unitFields")).toHaveCount(0);
  await expect(preview).toContainText("剩余 15 / 15");
  await download(p, "备份工程", path);
  expect(
    unpackProject(readFileSync(path)).def.rules.pool.jointCosts![0],
  ).not.toHaveProperty("unit");
});

test("the bundled template shows both rounding modes and replays a saved route against a changed setting", async ({
  page: p,
}) => {
  await openStarter(p, "按组换算");
  await panel(p, "页面布局");
  const section = author(p);
  await expect(section.locator(".feeSettings")).toHaveCount(2);
  await expect(section.getByLabel("余数处理 2")).toHaveValue("ceil");
  await panelFits(p);
  await section
    .locator(".jointEditor")
    .screenshot({ path: "output/studio/grouped-settings.png" });
  await press(p, "试跑");
  await heading(p).fill("云石");
  await carving(p).fill("2");
  await expect(group(p, "材料")).toContainText("4 / 4");
  await expect(group(p, "工时")).toContainText("2 / 3");
  await press(p, "下一步", "完成试跑", "试跑案例");
  await p.getByLabel("案例名称", { exact: true }).fill("雕刻两级");
  await press(p, "保存为案例");
  await expect(p.locator(".caseList")).toContainText("雕刻两级");
  await press(p, "关闭试跑案例", "返回编辑器");
  await panel(p, "页面布局");
  await section.getByLabel("余数处理 1").selectOption("ceil");
  await press(p, "试跑", "试跑案例", "全部复测");
  await expect(p.locator(".caseCounts")).toContainText("变化 1");
  const changes = p.getByRole("table", { name: "复测结果变化" });
  await expect(changes).toContainText(/材料 · 余额\s*4\s*2/);
  await expect(changes).toContainText(/材料 · 雕刻花费\s*0\s*2/);
  await expect(changes).toContainText(/雕刻\s*2\s*3/);
  await press(p, "带入试跑");
  await expect(p.locator(".characterCard")).toContainText(/雕刻\s*3/);
});

test("player receipts show a zero change, independent thresholds, unused room and exact refunds before PDF export", async ({
  page: p,
}) => {
  await openStarter(p, "按组换算");
  await panel(p, "PDF 映射");
  await p
    .getByLabel("添加 PDF 模板")
    .setInputFiles("examples/journey/record.pdf");
  for (const [key, value] of Object.entries({
    "Hero.Name": "name",
    "Hero.Inspiration": "carve",
    "Hero.Story": "inlay",
    "Skill.Observe": "carve",
    "Skill.Note": "inlay",
  }))
    await p.getByLabel("绑定 " + key).selectOption(value);
  await press(p, "试跑");
  await heading(p).fill("云石");
  const study = group(p, "研习点"),
    supply = group(p, "材料"),
    hours = group(p, "工时");
  await carving(p).fill("2");
  await press(p, "增加雕刻");
  await expect(hours).toContainText("2 / 3");
  await expect(supply).toContainText("2 / 4");
  await press(p, "增加雕刻", "减少雕刻");
  await study.locator(".priceLog summary").click();
  const receipt = study.locator(".priceLog li").first();
  await expect(receipt).toContainText("「材料」余额不变");
  await expect(receipt).toContainText("「工时」同步返还 1 点");
  await study.locator(".priceLog summary").click();
  await p.getByLabel("给镶嵌购买等级").fill("3");
  await expect(supply).toContainText("0 / 4");
  await expect(hours).toContainText("1 / 3");
  await press(p, "增加雕刻");
  await expect(hours).toContainText("0 / 3");
  await expect(btn(p, "增加镶嵌")).toBeDisabled();
  await expect(btn(p, "增加雕刻")).toBeEnabled();
  await expect(study.locator(".skill").first()).toContainText("下一级不另扣");
  await study.screenshot({ path: "output/studio/grouped-costs.png" });
  await p.setViewportSize({ width: 320, height: 820 });
  await carving(p).fill("6");
  await expect(study.getByRole("alert")).toContainText("0 至 5");
  await expect(study).toContainText("4 / 14");
  await press(p, "给雕刻分配至上限");
  await expect(carving(p)).toHaveValue("5");
  await expect(study).toContainText("2 / 14");
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1);
  await press(p, "减少雕刻", "下一步", "完成试跑");
  const card = p.locator(".characterCard");
  await expect(card).toContainText(/雕刻\s*5/);
  await expect(card).toContainText(/镶嵌\s*3/);
  await expect(card).toContainText("剩余 4 / 14");
  await press(p, "测试导出 PDF");
  const path = "output/studio/grouped-purchase.pdf";
  await download(p, "下载 PDF", path);
  const pdf = (await PDFDocument.load(readFileSync(path))).getForm();
  expect(pdf.getTextField("Hero.Name").getText()).toBe("云石");
  expect(pdf.getTextField("Skill.Observe").getText()).toBe("5");
  expect(pdf.getTextField("Skill.Note").getText()).toBe("3");
});

test("a formal character keeps grouped history across restart, a refund after completion and import in another profile", async ({
  page: p,
  browser,
}, info) => {
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await openStarter(p, "按组换算");
  await panel(p, "工程信息");
  await p.getByLabel("许可").fill("Apache-2.0");
  const path = info.outputPath("grouped.trpgmod");
  await download(p, "导出 MOD", path);
  const bytes = readFileSync(path);
  expect((await loadMod(bytes)).manifest.specVersion).toBe("0.2.19");
  await p.goto("/#/rules");
  await expect(btn(p, "导入规则包")).toBeEnabled();
  await p.getByLabel("规则包文件").setInputFiles(path);
  await press(p, "确认安装", "开始车卡");
  await heading(p).fill("云石");
  await press(p, "给雕刻分配至上限");
  await expect(group(p, "工时")).toContainText("0 / 3");
  await p.reload();
  await expect(carving(p)).toHaveValue("7");
  await expect(group(p, "材料")).toContainText("0 / 4");
  await press(p, "下一步", "保存角色");
  await expect(p.locator(".characterCard")).toContainText(/雕刻\s*8/);
  await press(p, "编辑角色");
  const steps = p.getByRole("navigation", { name: "跳转到编辑步骤" });
  const purchase = steps.getByRole("button", { name: /工坊练习/ });
  await expect(purchase).toHaveAttribute("aria-current", "step");
  await steps.getByRole("button", { name: /核对作品/ }).click();
  await purchase.click();
  await expect(carving(p)).toHaveValue("7");
  await carving(p).fill("2");
  await expect(group(p, "材料")).toContainText("4 / 4");
  await press(p, "下一步");
  await expect(p.locator(".diff")).toContainText("雕刻 · 工时花费");
  await press(p, "保存为 V2");
  await expect(p.locator(".characterCard")).toContainText(/雕刻\s*2/);
  await press(p, "返回工作区", "角色仓库", "备份角色");
  const file = info.outputPath("grouped.trpgchar");
  await download(p, "完整备份（含规则包）", file);
  const backup = unpackCharacter(readFileSync(file));
  await verifyBackup(backup, bytes);
  expect(
    backup.draft.purchases?.map((e) => [
      e.delta,
      ...e.charges!.map((c) => c.delta),
    ]),
  ).toEqual([
    [12, 4, 3],
    [-10, -4, -2],
  ]);
  expect(backup.history?.ancestors).toHaveLength(1);
  const fresh = await browser.newPage({
    viewport: { width: 360, height: 880 },
  });
  try {
    fresh.on("pageerror", (e) => errors.push(e.message));
    await fresh.goto(new URL("/", p.url()).href);
    await expect(btn(fresh, "导入角色")).toBeEnabled();
    await fresh.getByLabel("角色档文件").setInputFiles(file);
    await press(fresh, "确认导入副本");
    await fresh.getByRole("button", { name: /云石/ }).first().click();
    await expect(fresh.locator(".characterCard")).toContainText("剩余 4 / 4");
    await expect(fresh.locator(".characterCard")).toContainText("剩余 2 / 3");
    await press(fresh, "版本历史");
    await fresh.locator(".versionRow").filter({ hasText: "初始版本" }).click();
    fresh.once("dialog", (d) => d.accept());
    await press(fresh, "恢复为 V3");
    await expect(fresh.locator(".characterCard")).toContainText(/雕刻\s*8/);
    await expect(fresh.locator(".characterCard")).toContainText("剩余 0 / 4");
    await expect(fresh.locator(".characterCard")).toContainText("剩余 0 / 3");
  } finally {
    await fresh.close();
  }
  expect(errors).toEqual([]);
});
