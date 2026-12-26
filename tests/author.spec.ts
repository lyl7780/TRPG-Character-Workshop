import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { loadMod } from "../src/loader";
import { compile } from "../src/studio/project";
import { practiceURL } from "./practicePage";
import {
  btn,
  panel,
  studioServer,
  download,
  table,
  paste,
} from "./studioHelpers";

studioServer();

const oldFile = "output/studio/journey-author-1.0.0.trpgmod";
const updatedFile = "output/studio/journey-author-1.0.1.trpgmod";
const backup = "output/studio/journey-author.trpgproject";
const oldCharacter = "output/studio/journey-author.trpgchar";
const revised = "灵感达到 8 且调查投入至少 2 点时，调查加 2。";
async function chooseProfile(p: Page, name: string) {
  await p.getByLabel("姓名").fill(name);
  await p.getByRole("button", { name: /雾港/ }).click();
  await p.getByRole("button", { name: /观星员/ }).click();
  await btn(p, "掷骰").click();
  await btn(p, "下一步").click();
  await p.getByLabel("给调查分配点数").fill("3");
  await btn(p, "增加记录").click();
  await expect(p.locator(".allocation")).toContainText("0 / 4");
}
async function install(page: Page, path: string) {
  await expect(btn(page, "导入规则包")).toBeEnabled();
  await page.getByLabel("规则包文件").setInputFiles(path);
  await btn(page, "确认安装").click();
}
test("An author can start with no presets, build a new module entirely in Studio, test it, revise one description and preserve old characters", async ({
  page: p,
  browser,
}) => {
  test.setTimeout(95000);
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const exercise = await browser.newPage({
    viewport: { width: 1360, height: 960 },
  });
  exercise.on("pageerror", (e) => errors.push(e.message));
  await exercise.context().setOffline(true);
  await exercise.goto(practiceURL() + "#rules");
  await exercise.getByRole("button", { name: /准备三张表/ }).click();
  const records = await exercise.locator(".records").allTextContents();
  expect(records).toHaveLength(3);
  await exercise.screenshot({
    path: "output/studio/practice-rules.png",
    fullPage: true,
  });
  await exercise.locator(".records").first().click();
  expect(await exercise.evaluate(() => getSelection()?.toString())).toBe(
    records[0],
  );
  await exercise.getByRole("button", { name: /设置条件加值/ }).click();
  await expect(exercise.locator("#cases tr")).toHaveCount(5);
  await p.route("**/catalog.json", (route) => route.fulfill({ json: [] }));
  await p.route("**/*.trpgmod", (route) => route.abort());
  await p.goto("/#/studio");
  const click = (name: string) => btn(p, name).click();
  await click("新建空白工程");
  await click("展示页面");
  await p.getByLabel("页面标题").fill("旅人档案");
  await click("连接确认");
  await click("添加节点");
  await click("展示页面");
  await p.getByLabel("页面标题").fill("旅途研习");
  await p.getByLabel("返回目标").selectOption({ label: "旅人档案" });
  await click("连接确认");
  await click("添加节点");
  await click("创建完成");
  await click("节点 旅途研习");
  await click("在此后插入页面");
  await p.getByLabel("页面标题").fill("核对手记");
  await panel(p, "规则数据");
  await table(p, "出发地");
  await paste(p, records[0]);
  await table(p, "同行分工");
  await paste(p, records[1]);
  await table(p, "研习项目", true);
  await paste(p, records[2]);
  await panel(p, "页面布局");
  await click("旅人档案");
  await click("新建文本字段");
  await p.getByLabel("字段名称").fill("姓名");
  for (const [label, source] of [
    ["故乡", "出发地"],
    ["随行职务", "同行分工"],
  ]) {
    await click("选项列表");
    const entry = p.locator('[data-control="choice"]').last();
    await entry.getByLabel("字段名称").fill(label);
    await entry.getByLabel("来源数据表").selectOption({ label: source });
  }
  await click("掷骰");
  const roll = p.locator('[data-control="roll"]');
  await roll.getByLabel("字段名称").fill("灵感");
  await roll.getByLabel("骰点公式").fill("2d6");
  await roll.getByLabel("重掷取值").selectOption("highest");
  await click("旅途研习");
  await click("点数分配");
  await p.getByLabel("点数池名称").fill("研习点");
  await p.getByLabel("可分配点数").fill("4");
  await p.getByLabel("分配来源").selectOption({ label: "研习项目" });
  await panel(p, "计算与条件");
  await click("添加条件加值");
  await p.getByLabel("加值名称").fill("星图校读");
  await p.getByLabel("适用选项").selectOption({ label: "随行职务 · 观星员" });
  await click("配置条件");
  const composer = p.getByRole("dialog");
  await composer.getByLabel("比较项目").selectOption("roll");
  await composer.getByLabel("比较值").fill("8");
  await click("添加条件");
  const next = composer.getByRole("group", { name: "条件 2" });
  await next.getByLabel("比较项目").selectOption("spent");
  await next.getByLabel("比较值").fill("2");
  await composer.getByLabel("加值方式").selectOption("fixed");
  await composer.getByLabel("加减点数").fill("2");
  await p.screenshot({ path: "output/studio/condition-author.png" });
  await click("应用配置");
  await expect(p.locator(".conditionSummary")).toContainText("灵感 至少 8");
  await panel(p, "工程信息");
  await p.getByLabel("规则包名称").fill("远行手记 · 雾港来信");
  await p
    .getByLabel("规则包简介")
    .fill(
      "沿古道寻找失落的星盘。选择故乡和随行职务，投掷灵感，分配 4 点研习点。",
    );
  await p.getByLabel("许可").fill("Apache-2.0");
  await p.getByLabel("副标题来源").selectOption({ label: "随行职务" });
  await panel(p, "PDF 映射");
  await p
    .getByLabel("添加 PDF 模板")
    .setInputFiles("examples/journey/record.pdf");
  for (const [field, label] of [
    ["Hero.Name", "姓名"],
    ["Hero.Inspiration", "灵感"],
    ["Hero.Story", "故乡"],
    ["Hero.Observer", "随行职务 · 观星员"],
    ["Skill.Observe", "调查"],
    ["Skill.Note", "记录"],
  ]) {
    const input = p.getByLabel("绑定 " + field);
    const option = input.locator("option").filter({ hasText: label }).first();
    await expect(option).toHaveCount(1);
    await input.selectOption((await option.getAttribute("value"))!);
  }
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await p.reload();
  await click("工程检查");
  await expect(p.getByRole("dialog")).toContainText("结构与引用检查通过");
  await click("关闭工程检查");
  await click("试跑");
  await p.getByLabel("试跑骰点").selectOption("fixed");
  await p.getByLabel("待用骰面").fill("5\n4");
  await chooseProfile(p, "陆桥");
  await click("手机");
  await expect(p.locator(".skill").first()).toContainText("＝ 7");
  await p.screenshot({
    path: "output/studio/journey-author-phone.png",
    fullPage: true,
  });
  await click("下一步");
  await click("完成试跑");
  await click("测试导出 PDF");
  await download(p, "下载 PDF", "output/studio/journey-author.pdf");
  await click("返回编辑器");
  await download(p, "导出 MOD", oldFile);

  // Formal play in a second, empty browser profile must never inherit trial values.
  const player = await browser.newPage({
    viewport: { width: 390, height: 844 },
  });
  player.on("pageerror", (e) => errors.push(e.message));
  await player.goto(new URL("/#/rules", p.url()).href);
  await install(player, oldFile);
  await btn(player, "开始车卡").click();
  await expect(player.getByLabel("试跑骰点")).toHaveCount(0);
  await expect(player.getByLabel("姓名")).toHaveValue("");
  await chooseProfile(player, "阿宁");
  await btn(player, "下一步").click();
  await btn(player, "保存角色").click();
  await expect(player.locator(".characterPage")).toContainText("规则 v1.0.0");
  const original = await player.locator(".characterPage").innerText();

  await panel(p, "规则数据");
  await p
    .locator(".tableRail")
    .getByRole("button", { name: /同行分工/ })
    .click();
  await p.getByLabel("记录说明").fill(revised);
  await click("试跑");
  await click("复测上次试跑");
  await expect(p.locator(".trialResult")).toContainText("保持一致");
  await expect(p.getByText("试跑完成")).toBeVisible();
  await click("返回编辑器");
  await click("导出 MOD");
  await click("改用 v1.0.1");
  await download(p, "备份工程", backup);
  await download(p, "导出 MOD", updatedFile);
  const before = await loadMod(readFileSync(oldFile));
  const after = await loadMod(readFileSync(updatedFile));
  expect(after.lock.id).toBe(before.lock.id);
  expect(after.manifest.version).toBe("1.0.1");
  expect(after.tables.collections![1].rows[0].description).toBe(revised);
  expect(after.rules).toEqual(before.rules);
  expect(after.pdf.bindings).toHaveLength(6);

  await btn(player, "返回工作区").click();
  await btn(player, "规则库").click();
  await install(player, updatedFile);
  await expect(btn(player, "开始车卡")).toHaveCount(2);
  await btn(player, "角色仓库").click();
  await btn(player, "备份角色").click();
  await download(player, "完整备份（含规则包）", oldCharacter);
  await player.getByRole("button", { name: /阿宁.*v1\.0\.0/ }).click();
  await expect(player.locator(".characterPage")).toContainText("规则 v1.0.0");
  expect(await player.locator(".characterPage").innerText()).toBe(original);
  await btn(player, "返回工作区").click();
  await btn(player, "规则库").click();
  await player.getByLabel("搜索规则").fill("1.0.1");
  await btn(player, "开始车卡").click();
  await expect(player.getByRole("group", { name: "随行职务" })).toContainText(
    revised,
  );
  await player.close();
  await exercise.locator("#review").click();
  const input = (name: string) => exercise.getByLabel(name, { exact: true });
  const wrongThreshold = structuredClone(before);
  wrongThreshold.rules.modifiers![0].when = "roll >= 9 and spent >= 2";
  const badPackage = async (m: typeof before) => ({
    name: "exercise.trpgmod",
    mimeType: "application/octet-stream",
    buffer: Buffer.from(
      (await compile({ def: m, layout: {}, template: m.template })).bytes,
    ),
  });
  await input("首版 MOD").setInputFiles(await badPackage(wrongThreshold));
  await expect(exercise.locator("#slots")).toContainText(
    "灵感 8、投入调查 2 点时，应得调查 6",
  );
  await input("首版 MOD").setInputFiles(oldFile);
  await expect(exercise.locator("#slots")).toContainText("五组条件加值");
  const unrelated = structuredClone(after);
  unrelated.manifest.description = "额外修改";
  await input("新版 MOD").setInputFiles(await badPackage(unrelated));
  await expect(exercise.locator("#slots")).toContainText("请检查其他改动");
  await input("新版 MOD").setInputFiles(updatedFile);
  await input("试跑 PDF").setInputFiles("output/studio/journey-author.pdf");
  await input("旧角色完整备份").setInputFiles(oldCharacter);
  await input("新版工程备份").setInputFiles(backup);
  await expect(exercise.locator("#summary")).toContainText(
    "五份练习文件均通过",
  );
  await exercise.close();
  expect(errors).toEqual([]);
});
