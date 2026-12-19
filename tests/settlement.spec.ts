import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import {
  btn,
  panel,
  studioServer,
  openStarter,
  download,
} from "./studioHelpers";
import { unpackProject } from "../src/studio/project";
import { loadMod } from "../src/loader";
import { unpackCharacter, verifyBackup } from "../src/backup";

studioServer();
test("A Studio author chooses and removes budget inputs and fee accounts, switches price basis and tries a joint purchase at phone width", async ({
  page: p,
}, info) => {
  const click = (name: string) => btn(p, name).click();
  await openStarter(p, "联合购点");
  await panel(p, "页面布局");
  await click("研习技艺");
  const learn = p.getByRole("group", {
    name: "点数分配 · 研习点",
    exact: true,
  });
  await expect(learn.locator(".budgetTrace")).toContainText("4 – 15 点");
  await expect(
    learn.getByLabel("预算骰点来源 2").locator('option[value="prepDie"]'),
  ).toBeDisabled();
  await click("移除预算来源 1");
  await expect(
    learn.getByRole("combobox", { name: "预算骰点来源", exact: true }),
  ).toHaveValue("practiceDie");
  await expect(learn.locator(".budgetTrace")).toContainText("2 – 7 点");
  await click("添加预算来源");
  await expect(learn.getByLabel("预算骰点来源 2")).toHaveValue("prepDie");
  await learn.getByLabel("骰点倍率 2").fill("2");
  await click("移除扣费池 1");
  await expect(btn(p, "导出 MOD")).toBeDisabled();
  await learn.getByRole("button", { name: "添加扣费池", exact: true }).click();
  await expect(btn(p, "导出 MOD")).toBeEnabled();
  await expect(learn.getByLabel("联合扣费池 1")).toHaveValue("supply");
  await learn.getByLabel("计费依据 1").selectOption("paid");
  await learn.getByRole("button", { name: "试分配", exact: true }).click();
  const preview = learn.locator(".poolPreview");
  await learn.getByRole("slider", { name: /准备骰点/ }).press("End");
  await learn.getByRole("slider", { name: /练习骰点/ }).press("End");
  await expect(preview).toContainText("15 / 15");
  await preview.getByRole("button", { name: "给修补分配至上限" }).click();
  await expect(preview).toContainText("已买 3 级");
  await expect(preview).toContainText("11 / 15");
  await expect(preview).toContainText("剩余 1 点");
  await learn.getByLabel("计费依据 1").selectOption("rank");
  await expect(preview).toContainText("15 / 15");
  await preview.getByRole("button", { name: "给修补分配至上限" }).click();
  await expect(preview).toContainText("已买 5 级");
  await expect(preview).toContainText("7 / 15");
  await click("撤销");
  await expect(learn.getByLabel("计费依据 1")).toHaveValue("paid");
  await learn.getByLabel("扣除点数 1").fill("2");
  for (const width of [1024, 600, 360, 320]) {
    await p.setViewportSize({ width, height: 820 });
    expect(
      await p
        .locator(".panelBody")
        .evaluate((n) => n.scrollWidth - n.clientWidth),
    ).toBeLessThanOrEqual(1);
    expect(
      await learn
        .locator(".jointEditor")
        .evaluate((n) => n.scrollWidth - n.clientWidth),
    ).toBeLessThanOrEqual(1);
  }
  await p.setViewportSize({ width: 1280, height: 920 });
  const file = info.outputPath("multi.trpgproject");
  await download(p, "备份工程", file);
  const { def } = unpackProject(readFileSync(file));
  expect(def.manifest.specVersion).toBe("0.2.10");
  expect(def.rules.pool.extraBudgetRolls).toEqual([
    { target: "prepDie", multiplier: 2 },
  ]);
  expect(def.rules.pool.jointCosts).toEqual([
    { pool: "supply", cost: 2, basis: "paid" },
  ]);
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await p.reload();
  await panel(p, "页面布局");
  await click("研习技艺");
  await expect(learn.getByLabel("扣除点数 1")).toHaveValue("2");
  await click("移除材料");
  await expect(btn(p, "彻底删除材料")).toBeDisabled();
  await expect(p.locator(".unplaced")).toContainText("联合扣费 · 研习点");
  await click("准备与练习");
  await click("移除准备骰点");
  await expect(btn(p, "彻底删除准备骰点")).toBeDisabled();
  await expect(p.locator(".unplaced")).toContainText("预算");
});

test("Rerolling just one source revalidates all payers and sends accepted totals to the sheet and the fillable form", async ({
  page: p,
}) => {
  const click = (name: string) => btn(p, name).click();
  await openStarter(p, "联合购点");
  await panel(p, "PDF 映射");
  await p
    .getByLabel("添加 PDF 模板")
    .setInputFiles("examples/journey/record.pdf");
  for (const [name, value] of Object.entries({
    "Hero.Name": "name",
    "Hero.Inspiration": "prepDie",
    "Hero.Story": "practiceDie",
    "Skill.Observe": "repair",
    "Skill.Note": "forge",
  }))
    await p.getByLabel("绑定 " + name).selectOption(value);

  await click("试跑");
  await p.getByLabel("试跑骰点").selectOption("fixed");
  await p.getByLabel("待用骰面").fill("2 5 1");
  await p.getByLabel("角色名", { exact: true }).fill("澄霁");
  const group = (name: string) => p.getByRole("group", { name, exact: true }),
    learn = group("研习点"),
    supply = group("材料");
  await group("准备骰点")
    .getByRole("button", { name: "掷骰", exact: true })
    .click();
  await expect(group("准备骰点")).toContainText("还需其他骰点");
  await group("练习骰点")
    .getByRole("button", { name: "掷骰", exact: true })
    .click();
  await click("下一步");
  await expect(learn).toContainText("10 / 10");
  const ranks = learn.locator(".pointsInput input");
  await ranks.first().fill("6");
  await expect(learn.getByRole("alert")).toContainText("0 至 5");
  await expect(supply).toContainText("5 / 5");
  await click("给修补分配至上限");
  await expect(learn).toContainText("2 / 10");
  await expect(supply).toContainText("0 / 5");
  await expect(btn(p, "增加锻造")).toBeDisabled();
  await click("上一步");
  await expect(
    group("准备骰点").getByRole("button", { name: "重掷", exact: true }),
  ).toBeEnabled();
  await expect(group("练习骰点")).toContainText("至少退回 2 点");
  await expect(p.getByLabel("待用骰面")).toHaveValue("1");
  await click("下一步");
  await ranks.first().fill("4");
  await expect(supply).toContainText("1 / 5");
  await learn.locator(".priceLog summary").click();
  await expect(learn.locator(".priceLog li").first()).toContainText(
    "返还 2 点",
  );
  await expect(learn.locator(".priceLog li").first()).toContainText(
    "「材料」同步返还 1 点",
  );
  await click("上一步");
  await group("练习骰点")
    .getByRole("button", { name: "重掷", exact: true })
    .click();
  await click("确认重掷");
  await click("下一步");
  await expect(learn).toContainText("0 / 6");
  await learn.locator(".priceLog summary").click();
  await expect(learn.locator(".priceLog li").first()).toContainText(
    "当时预算 · 10 点",
  );
  await click("下一步");
  await click("完成试跑");
  const card = p.locator(".characterCard");
  await expect(card).toContainText(/修补\s*6/);
  await expect(card).toContainText("剩余 1 / 5");
  await expect(card.locator(".cardSpotlight")).toHaveText("澄霁");
  await click("测试导出 PDF");
  const out = "output/studio/settlement.pdf";
  await download(p, "下载 PDF", out);
  const form = (await PDFDocument.load(readFileSync(out))).getForm();
  for (const [key, value] of Object.entries({
    "Hero.Name": "澄霁",
    "Hero.Inspiration": "2",
    "Hero.Story": "1",
    "Skill.Observe": "6",
    "Skill.Note": "1",
  }))
    expect(form.getTextField(key).getText()).toBe(value);
  expect(form.getCheckBox("Hero.Observer").isChecked()).toBe(false);
});
test("Install a shared-pool MOD, resume an allocation, edit and refund, then import two versions into a fresh browser", async ({
  page: p,
  browser,
}, info) => {
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const click = (s: string) => btn(p, s).click();
  await openStarter(p, "联合购点");
  await panel(p, "工程信息");
  await p.getByLabel("许可").fill("Apache-2.0");
  const file = info.outputPath("study.trpgmod");
  await download(p, "导出 MOD", file);
  const bytes = readFileSync(file),
    mod = await loadMod(bytes);
  expect(mod.manifest.specVersion).toBe("0.2.10");
  await p.goto("/#/rules");
  await expect(btn(p, "导入规则包")).toBeEnabled();
  await p.getByLabel("规则包文件").setInputFiles(file);
  await click("确认安装");
  await click("开始车卡");
  await p.getByRole("textbox", { name: "角色名", exact: true }).fill("澄霁");
  await click("一键掷骰");
  await click("下一步");
  const learn = p.getByRole("group", { name: "研习点", exact: true });
  const supply = p.getByRole("group", { name: "材料", exact: true });
  const rank = p.getByLabel("给修补购买等级");
  await rank.fill("3");
  await expect(supply).toContainText("2 / 5");
  await learn.locator(".priceLog summary").click();
  await expect(learn.locator(".priceLog")).toContainText(
    "「材料」同步扣除 3 点",
  );
  await p.reload();
  await expect(rank).toHaveValue("3");
  await expect(supply).toContainText("2 / 5");
  await p.setViewportSize({ width: 320, height: 810 });
  await supply.locator(".priceLog summary").click();
  await expect(supply.locator(".priceLog li")).toHaveCount(1);
  await expect(supply.locator(".priceLog li")).toContainText("花费 3 点");
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1);
  await click("下一步");
  await click("保存角色");
  const card = p.locator(".characterCard");
  await expect(card).toContainText(/修补\s*4/);
  await expect(card).toContainText("剩余 2 / 5");
  await p.getByRole("button", { name: /查看修补的数值来源/ }).click();
  await expect(p.locator(".breakdown")).toContainText("材料 · 花费 3 点");
  await p.setViewportSize({ width: 1280, height: 900 });
  await click("编辑角色");
  await p
    .getByRole("navigation", { name: "跳转到编辑步骤" })
    .getByRole("button", { name: /研习技艺/ })
    .click();
  await rank.fill("1");
  await expect(supply).toContainText("4 / 5");
  await click("下一步");
  await expect(p.locator(".diff")).toContainText("修补 · 材料花费");
  await click("保存为 V2");
  await expect(card).toContainText("剩余 4 / 5");
  await click("返回工作区");
  await click("角色仓库");
  await click("备份角色");
  const full = info.outputPath("study.trpgchar");
  await download(p, "完整备份（含规则包）", full);
  const backup = unpackCharacter(readFileSync(full));
  await verifyBackup(backup, bytes);
  expect(
    backup.draft.purchases?.map((e) => [e.delta, e.charges?.[0].delta]),
  ).toEqual([
    [4, 3],
    [-3, -2],
  ]);
  expect(backup.history?.ancestors).toHaveLength(1);
  const fresh = await browser.newPage({
    viewport: { width: 360, height: 820 },
  });
  fresh.on("pageerror", (e) => errors.push(e.message));
  await fresh.goto(new URL("/", p.url()).href);
  await expect(btn(fresh, "导入角色")).toBeEnabled();
  await fresh.getByLabel("角色档文件").setInputFiles(full);
  await btn(fresh, "确认导入副本").click();
  await fresh.getByRole("button", { name: /澄霁/ }).first().click();
  await expect(fresh.locator(".characterCard")).toContainText("剩余 4 / 5");
  await btn(fresh, "版本历史").click();
  await fresh.locator(".versionRow").filter({ hasText: "初始版本" }).click();
  fresh.once("dialog", (d) => d.accept());
  await btn(fresh, "恢复为 V3").click();
  await expect(fresh.locator(".characterCard")).toContainText("剩余 2 / 5");
  await expect(fresh.locator(".characterCard")).toContainText(/修补\s*4/);
  await fresh.close();
  expect(errors).toEqual([]);
});
test("New fee-only pool attaches to an older template in one undoable action and reports a shortage across tiers", async ({
  page: p,
}) => {
  await openStarter(p, "分段购点");
  const click = (name: string) => btn(p, name).click();
  await panel(p, "页面布局");
  await click("分配研习点");
  const group = p.getByRole("group", {
    name: "点数分配 · 研习点",
    exact: true,
  });
  await click("新建扣费池");
  await p.setViewportSize({ width: 320, height: 810 });
  const form = group.locator(".newChargePool");
  await form.getByLabel("扣费池名称").fill("耗材");
  await form.getByLabel("初始点数").fill("10001");
  await expect(btn(p, "创建并关联")).toBeDisabled();
  expect(
    await form.evaluate((n) => n.scrollWidth - n.clientWidth),
  ).toBeLessThanOrEqual(1);
  await form.getByLabel("初始点数").fill("4");
  await click("创建并关联");
  await expect(btn(p, "导出 MOD")).toBeDisabled();
  const material = p.getByRole("group", {
    name: "点数分配 · 耗材",
    exact: true,
  });
  await expect(material).toContainText("至少需要 5 点");
  await p.setViewportSize({ width: 1280, height: 900 });
  await click("撤销");
  await expect(material).toHaveCount(0);
  await expect(group.locator(".feeRow")).toHaveCount(0);
  await expect(btn(p, "导出 MOD")).toBeEnabled();
  await click("重做");
  await material.getByLabel("可分配点数").fill("5");
  await expect(btn(p, "导出 MOD")).toBeEnabled();
  await group.getByRole("button", { name: "试分配", exact: true }).click();
  await group.getByRole("button", { name: "给调查分配至上限" }).click();
  await expect(group.locator(".poolPreview")).toContainText("剩余 0 / 8");
  await expect(group.locator(".jointSummary")).toContainText("剩余 0 点");
});
