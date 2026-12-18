import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { unpackCharacter, verifyBackup } from "../src/backup";
import { loadMod } from "../src/loader";
import { unpackProject } from "../src/studio/project";
import { btn, download, panel, start, studioServer } from "./studioHelpers";

studioServer();
const card = "output/studio/graded.trpgproject";
const modFile = "output/studio/graded.trpgmod";
const screen = (p: Page, name: string) =>
  p.screenshot({ path: "output/studio/" + name + ".png" });
const phone = { width: 360, height: 820 };
const desktop = { width: 1280, height: 900 };
async function sample(p: Page) {
  await p.route("**/catalog.json", (route) => route.fulfill({ json: [] }));
  await p.goto("/#/studio");
  await btn(p, "从模板新建").click();
  await btn(p, "选择通用 · 分段购点").click();
  await btn(p, "用此模板创建").click();
  await panel(p, "计算与条件");
}
async function profile(p: Page) {
  await p.getByLabel("姓名").fill("青槐");
  await p.getByLabel("故乡").fill("望山镇");
  await p.getByRole("button", { name: /观星员/ }).click();
  await btn(p, "掷骰").click();
  await btn(p, "下一步").click();
}
test("Pool tiers upgrade only on apply, validate drafts and impossible totals, and undo as a single edit", async ({
  page: p,
}, info) => {
  await start(p);
  const click = (s: string) => btn(p, s).click();
  await panel(p, "页面布局");
  await click("分配研习点");
  const dialog = p.getByRole("dialog", { name: "设置购点价格" });
  const tier = (n: number) =>
    dialog.getByRole("group", { name: "第 " + n + " 档" });
  await click("设置购点价格");
  await click("添加档位");
  await expect(tier(1).getByLabel("起始等级")).toBeDisabled();
  await tier(2).getByLabel("起始等级").fill("1");
  await expect(dialog.getByRole("alert")).toContainText("高于上一档");
  await expect(btn(p, "应用价格")).toBeDisabled();
  await tier(2).getByLabel("起始等级").fill("3");
  await tier(2).getByLabel("每级花费").fill("1.3");
  await expect(dialog.getByRole("alert")).toContainText("整数");
  await p.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(p.getByText("规约 0.2.4")).toBeVisible();
  await p.getByLabel("可分配点数").fill("7");
  await click("设置购点价格");
  await tier(1).getByLabel("每级花费").fill("2");
  await expect(dialog).toContainText("最多能分配 6 点");
  await click("应用价格");
  await expect(btn(p, "试跑")).toBeDisabled();
  await expect(btn(p, "导出 MOD")).toBeDisabled();
  await click("工程检查");
  await p
    .getByRole("dialog")
    .getByRole("button", { name: /最多能分配 6 点/ })
    .click();
  await expect(p.locator('[data-anchor^="pool:"]')).toBeFocused();
  await click("设置购点价格");
  await click("恢复每级 1 点");
  await click("添加档位");
  await click("添加档位");
  await tier(3).getByLabel("每级花费").fill("5");
  await dialog.getByLabel("试买等级").fill("5");
  await expect(dialog).toContainText("共花费 11 点");
  await expect(dialog).toContainText("退一级返还 5 点");
  await click("删除第 3 档");
  await click("应用价格");
  await expect(btn(p, "试跑")).toBeEnabled();
  await click("撤销");
  await expect(btn(p, "试跑")).toBeDisabled();
  await click("重做");
  await expect(p.getByText("规约 0.2.5")).toBeVisible();
  await click("试分配");
  await p.getByLabel("给观测购买等级").fill("2");
  await p.getByLabel("给记录购买等级").fill("2");
  await expect(p.locator(".poolPreview")).toContainText("还会剩 1 点用不完");
  await click("减少记录");
  await click("给观测分配至上限");
  await expect(p.locator(".poolPreview")).toContainText("剩余 0 / 7");
  await expect(p.locator(".poolPreview")).not.toContainText("用不完");
  await expect(p.getByLabel("给观测购买等级")).toHaveValue("4");
  await p.getByLabel("观测投入上限").fill("3");
  await expect(p.locator(".poolPreview")).toContainText("剩余 7 / 7");
  await expect(p.getByLabel("给观测购买等级")).toHaveAttribute("max", "3");
  await p.getByLabel("必须用完全部点数").uncheck();
  const path = info.outputPath("tiers.trpgmod");
  await download(p, "导出 MOD", path);
  expect((await loadMod(readFileSync(path))).rules.pool.pricing).toEqual([
    { from: 1, cost: 1 },
    { from: 3, cost: 2 },
  ]);
  await click("设置购点价格");
  await click("恢复每级 1 点");
  await click("应用价格");
  await expect(p.getByLabel("给观测分配点数")).toBeVisible();
  await expect(p.locator(".pricingSetting")).toContainText("每级 1 点");
});

test("Trial and simulation distinguish rank, payment and balance. Repricing exposes costs even when levels do not move", async ({
  page: p,
}) => {
  await sample(p);
  const click = (s: string) => btn(p, s).click();
  const dialog = p.getByRole("dialog");
  await click("设置购点价格");
  await expect(dialog).toContainText("共花费 6 点");
  await screen(p, "graded-pricing");
  await p.setViewportSize(phone);
  await screen(p, "graded-pricing-phone");
  await expect(dialog.locator(".conditionBody>small").first()).toHaveCSS(
    "max-width",
    "none",
  );
  for (const item of [dialog, dialog.locator(".conditionBody")])
    expect(await item.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
  await click("添加档位");
  await expect(dialog.getByLabel("起始等级").last()).toBeFocused();
  await click("取消");
  await p.setViewportSize(desktop);
  await expect(p.locator(".conditionSummary")).toContainText(
    "本项花费 · 研习点 至少 6",
  );
  await p.getByLabel("模拟等级").fill("4");
  await expect(p.locator(".formulaTest")).toContainText("触发 +1 · 调查 7");
  await expect(p.locator(".formulaTest")).toContainText(
    "本项 4 级花费 6 点 · 剩余 2",
  );
  await p.getByLabel("模拟等级").fill("2");
  await p.getByLabel("同池其他花费").fill("3");
  await expect(p.locator(".formulaTest")).toContainText("按可分配的 2 点试算");
  await expect(p.locator(".formulaTest")).toContainText("剩余 4");
  await click("配置条件");
  await expect(dialog.getByLabel("比较项目")).toHaveValue("paid");
  await dialog.getByLabel("比较项目").selectOption("spent");
  await dialog.getByLabel("比较值").fill("4");
  await click("应用配置");
  await click("试跑");
  await profile(p);
  await p.getByLabel("给调查购买等级").fill("4");
  await expect(p.locator(".skill").first()).toContainText("＝ 7");
  await click("返回编辑器");
  await panel(p, "计算与条件");
  await click("设置购点价格");
  await dialog.getByLabel("每级花费").last().fill("1");
  await click("应用价格");
  await click("试跑");
  await click("复测上次试跑");
  await expect(p.locator(".trialResult")).toContainText("研习点 · 调查花费");
  await expect(p.locator(".trialResult")).toContainText("6 → 4");
  await expect(p.locator(".trialResult")).toContainText("2 → 4");
  await expect(p.locator(".skill").first()).toContainText("＝ 7");
  await screen(p, "graded-replay");
});

test("An independent graded template exports actual values, edits with refunds, and survives backup, import and revision restoration", async ({
  page: p,
  browser,
}, info) => {
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await sample(p);
  await panel(p, "工程信息");
  await p.getByLabel("规则包名称").fill("远行手记 · 古道研习");
  await p.getByLabel("包标识").fill("journey.practice");
  await p.getByLabel("许可").fill("Apache-2.0");
  await panel(p, "PDF 映射");
  await p
    .getByLabel("添加 PDF 模板")
    .setInputFiles("examples/journey/record.pdf");
  for (const [field, source] of Object.entries({
    "Hero.Name": "name",
    "Hero.Inspiration": "inspiration",
    "Hero.Story": "home",
    "Hero.Observer": "role:reader",
    "Skill.Observe": "search",
    "Skill.Note": "note",
  }))
    await p.getByLabel("绑定 " + field).selectOption(source);
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await p.reload();
  await btn(p, "试跑").click();
  await p.getByLabel("试跑骰点").selectOption("fixed");
  await p.getByLabel("待用骰面").fill("4 5");
  await profile(p);
  await p.getByLabel("给调查购买等级").fill("4");
  await btn(p, "给记录分配至上限").click();
  await expect(p.locator(".allocation")).toContainText("0 / 8");
  await btn(p, "完成试跑").click();
  await btn(p, "测试导出 PDF").click();
  const out = "output/studio/graded.pdf";
  await download(p, "下载 PDF", out);
  const pdf = (await PDFDocument.load(readFileSync(out))).getForm();
  expect(pdf.getTextField("Skill.Observe").getText()).toBe("7");
  expect(pdf.getTextField("Skill.Note").getText()).toBe("3");
  await btn(p, "返回编辑器").click();
  await download(p, "备份工程", card);
  await download(p, "导出 MOD", modFile);
  const bytes = readFileSync(modFile);
  const mod = await loadMod(bytes);
  expect(unpackProject(readFileSync(card)).def.rules).toEqual(mod.rules);
  expect(mod.manifest.specVersion).toBe("0.2.5");
  const fresh = await browser.newPage({ viewport: phone });
  fresh.on("pageerror", (e) => errors.push(e.message));
  await fresh.goto(new URL("/#/rules", p.url()).href);
  await expect(btn(fresh, "导入规则包")).toBeEnabled();
  await fresh.getByLabel("规则包文件").setInputFiles(modFile);
  const play = (s: string) => btn(fresh, s).click();
  await play("确认安装");
  await play("开始车卡");
  await profile(fresh);
  const input = fresh.getByLabel("给调查购买等级");
  const pool = fresh.locator(".allocation");
  await input.fill("6");
  await expect(pool.getByRole("alert")).toContainText("0 至 5");
  await input.fill("4");
  await expect(pool).toContainText("已买 4 级 · 花费 6 点");
  await expect(pool).toContainText("退一级返还 2 点");
  await play("给记录分配至上限");
  await expect(pool).toContainText("0 / 8");
  await expect(btn(fresh, "增加调查")).toBeDisabled();
  await expect(btn(fresh, "增加记录")).toBeDisabled();
  await expect(pool).toContainText("差 2 点");
  await fresh.reload();
  await expect(input).toHaveValue("4");
  await expect(pool.locator(".priceLog summary")).toContainText("2 笔");
  await pool.evaluate((e) => e.scrollIntoView({ block: "start" }));
  await screen(fresh, "graded-player-phone");
  expect(await fresh.evaluate(() => document.documentElement.scrollWidth)).toBe(
    phone.width,
  );
  await fresh.setViewportSize(desktop);
  await play("保存角色");
  const breakdown = fresh.locator(".breakdown");
  await expect(breakdown).toContainText("研习点 · 花费 6 点");
  await expect(breakdown.locator("dd").last()).toHaveText("7");
  await play("编辑角色");
  await fresh
    .getByRole("navigation", { name: "跳转到编辑步骤" })
    .getByRole("button", { name: /分配研习点/ })
    .click();
  await input.fill("1");
  await expect(pool).toContainText("5 / 8");
  await pool.locator(".priceLog summary").click();
  const refund = pool.locator(".priceLog li").first();
  await expect(refund).toContainText("返还 5 点");
  await expect(refund).toContainText(
    "第 3–4 级（2 × 2 点） ＋ 第 2 级（1 × 1 点）",
  );
  await expect(fresh.locator(".diff")).toContainText("调查 · 研习点花费");
  await pool.evaluate((e) => e.scrollIntoView({ block: "start" }));
  await screen(fresh, "graded-refund");
  await play("保存为 V2");
  await expect(fresh.getByRole("alert")).toContainText("剩余的 5 点");
  await play("增加调查");
  await play("给记录分配至上限");
  await expect(pool).toContainText("0 / 8");
  await play("保存为 V2");
  await expect(breakdown.locator("dd").last()).toHaveText("4");
  await breakdown.locator(".priceLog summary").click();
  await expect(breakdown.locator(".priceLog li")).toHaveCount(3);
  await expect(breakdown).toContainText("返还 5 点");
  await play("返回工作区");
  await play("角色仓库");
  await play("备份角色");
  const file = info.outputPath("prices.trpgchar");
  await download(fresh, "完整备份（含规则包）", file);
  const backup = unpackCharacter(readFileSync(file));
  await verifyBackup(backup, bytes);
  expect(backup.draft.purchases?.map((e) => e.delta)).toEqual([6, 2, -5, 1, 4]);
  await fresh.close();
  const restored = await browser.newPage({ viewport: phone });
  restored.on("pageerror", (e) => errors.push(e.message));
  await restored.goto(new URL("/", p.url()).href);
  await expect(btn(restored, "导入角色")).toBeEnabled();
  await restored.getByLabel("角色档文件").setInputFiles(file);
  await btn(restored, "确认导入副本").click();
  await restored.getByRole("button", { name: /青槐/ }).first().click();
  await restored.locator(".breakdown .priceLog summary").click();
  await expect(restored.locator(".breakdown")).toContainText("返还 5 点");
  await btn(restored, "版本历史").click();
  await expect(restored.locator(".diff")).toContainText("记录 · 研习点花费");
  restored.once("dialog", (d) => d.accept());
  await btn(restored, "恢复为 V3").click();
  await expect(restored.getByText("正式版 V3")).toBeVisible();
  await expect(restored.locator(".breakdown dd").last()).toHaveText("7");
  await expect(restored.locator(".breakdown .priceLog summary")).toContainText(
    "1 笔",
  );
  expect(
    await restored.evaluate(() => document.documentElement.scrollWidth),
  ).toBe(phone.width);
  await restored.close();
  expect(errors).toEqual([]);
});
