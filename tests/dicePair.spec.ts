import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import {
  btn,
  panel,
  download,
  studioServer,
  openStarter,
} from "./studioHelpers";
import { unpackProject } from "../src/studio/project";
import { selection } from "../src/data";
import { loadMod } from "../src/loader";
import { unpackCharacter, verifyBackup } from "../src/backup";

studioServer();
const editor = (p: Page) =>
  p.getByRole("dialog", { name: "标签双骰", exact: true });
const input = (p: Page, name: string) =>
  editor(p).getByLabel(name, { exact: true });
const draw = async (p: Page, faces: string) => {
  await p.getByLabel("角色名", { exact: true }).fill("星禾");
  await p.getByLabel("试跑骰点").selectOption("fixed");
  await p.getByLabel("待用骰面").fill(faces);
  await btn(p, "掷骰").click();
};
const retry = async (p: Page) => {
  await btn(p, "重掷").click();
  await btn(p, "确认重掷").click();
};
test("Author adds both dice, new rows and a comparison to an old roll in one reversible step", async ({
  page: p,
}, info) => {
  const click = (s: string) => btn(p, s).click();
  await openStarter(p, "数值门槛");
  await panel(p, "页面布局");
  await click("标签双骰");
  await expect(input(p, "每枚面数")).toHaveValue("6");
  await expect(input(p, "同时创建比较结果")).toBeChecked();
  await input(p, "每枚面数").fill("1");
  await expect(btn(p, "应用标签双骰")).toBeDisabled();
  await input(p, "每枚面数").fill("8");
  await input(p, "第一枚标签").fill("风");
  await input(p, "第二枚标签").fill("风 ");
  await expect(editor(p).getByRole("alert")).toContainText("不同的标签");
  await input(p, "第二枚标签").fill("雨");
  await input(p, "比较结果名称").fill("天气");
  await input(p, "第一枚试查点数").fill("4");
  await input(p, "第二枚试查点数").fill("4");
  await expect(editor(p).locator(".pairDisplay")).toContainText(
    "点数相同 · 合计 8",
  );
  await click("应用标签双骰");
  await expect(p.getByLabel("骰点公式", { exact: true })).toHaveValue("2d8");
  await expect(btn(p, "编辑查表")).toBeVisible();
  await click("撤销");
  await expect(btn(p, "标签双骰")).toBeVisible();
  await expect(btn(p, "编辑查表")).toHaveCount(0);
  await click("重做");
  await click("编辑标签双骰");
  await expect(editor(p)).toContainText("天气");
  await expect(btn(p, "改回普通掷骰")).toHaveCount(0);
  await click("取消");
  await panel(p, "规则数据");
  await p.locator(".tableRail button").filter({ hasText: "单骰点数" }).click();
  await expect(p.getByText(/先解除.*掷骰 · 旅途骰点 \/ 风/)).toBeVisible();
  await expect(btn(p, "归档记录")).toBeDisabled();
  await p.locator(".tableRail button").filter({ hasText: "天气" }).click();
  await expect(p.getByText(/先解除.*双骰比较 · 天气/)).toBeVisible();
  const path = info.outputPath("pair.trpgproject");
  await download(p, "备份工程", path);
  const d = unpackProject(readFileSync(path)).def;
  expect(d.manifest.specVersion).toBe("0.2.15");
  const table = d.tables.collections!.find((t) => t.name.includes("单骰点数"))!;
  expect(table.noAllocation).toBe(true);
  expect(d.rules.roll.pair).toEqual({
    first: { label: "风", record: table.rows[0].id },
    second: { label: "雨", record: table.rows[1].id },
  });
  const field = d.model.fields.find((f) => f.label === "天气")!;
  expect(selection(d, field.id)!.lookup).toMatchObject({
    mode: "compare",
    roll: "check",
  });
  await click("返回工程列表");
  await p.getByLabel("选择工程或 MOD").setInputFiles(path);
  await click("试跑");
  await draw(p, "2 6");
  await expect(p.locator(".rollPanel")).toContainText("雨较高 · 合计 8");
  await expect(p.getByText("雨较高", { exact: true }).first()).toBeVisible();
});
test("Two axes and narrow screens support assignment changes and safe unbinding without deleting data", async ({
  page: p,
}) => {
  const click = (s: string) => btn(p, s).click();
  await openStarter(p, "标签双骰");
  await panel(p, "页面布局");
  await click("编辑标签双骰");
  const dialog = p.getByRole("dialog");
  for (const name of ["应用标签双骰", "应用查表"]) {
    if (name === "应用查表") {
      await click("关闭标签双骰");
      await click("编辑查表");
    }
    for (const [width, height] of [
      [320, 568],
      [360, 740],
      [528, 680],
      [580, 690],
      [682, 364],
      [810, 375],
      [1240, 800],
    ]) {
      await p.setViewportSize({ width, height });
      const delta = await dialog.evaluate((d) =>
        Math.max(
          ...[d, ...d.querySelectorAll(".rollSetBody")].map(
            (el) => el.scrollWidth - el.clientWidth,
          ),
        ),
      );
      expect(delta).toBeLessThanOrEqual(1);
      if (height >= 525) await expect(btn(p, name)).toBeInViewport();
    }
  }
  await click("取消");
  await click("改为手动选择");
  await click("编辑标签双骰");
  await input(p, "第一枚点数加到").selectOption("dusk");
  await expect(editor(p).getByRole("alert")).toContainText("不同的数值项");
  await input(p, "第二枚点数加到").selectOption("");
  await expect(btn(p, "应用标签双骰")).toBeEnabled();
  await click("取消");
  await click("编辑标签双骰");
  await expect(input(p, "第一枚点数加到")).toHaveValue("dawn");
  await click("改回普通掷骰");
  await expect(btn(p, "标签双骰")).toBeVisible();
  await expect(p.getByLabel("骰点公式", { exact: true })).toBeEditable();
  await expect(p.getByLabel("骰点公式", { exact: true })).toHaveValue("2d12");
  await expect(p.getByLabel("结果加到数值项").locator("option")).toHaveCount(4);
  await click("撤销");
  await expect(btn(p, "编辑标签双骰")).toBeVisible();
});
test("Map an existing table to an existing tagged pair, test all three outcomes and reuse a record", async ({
  page: p,
}) => {
  const click = (s: string) => btn(p, s).click();
  await openStarter(p, "标签双骰");
  await panel(p, "页面布局");
  await click("改为手动选择");
  await click("掷骰查表");
  const dialog = p.getByRole("dialog");
  await dialog.getByLabel("匹配方式").selectOption("compare");
  await expect(dialog.getByLabel("骰点来源")).toHaveValue("pairTotal");
  await expect(dialog.getByRole("status")).toContainText("点数相同 → 交辉");
  await dialog.getByLabel("试查晨光").fill("12");
  await expect(dialog.getByRole("status")).toContainText("晨光较高 → 破晓");
  await dialog.getByLabel("试查晨光").fill("13");
  await expect(dialog.getByRole("status")).toContainText("整数");
  await dialog.getByLabel("试查晨光").fill("1");
  await dialog.getByLabel("试查暮色").fill("10");
  await expect(dialog.getByRole("status")).toContainText("暮色较高 → 入夜");
  await dialog.getByLabel("暮色较高对应记录").selectOption("");
  await expect(btn(p, "应用查表")).toBeDisabled();
  await dialog.getByLabel("暮色较高对应记录").selectOption("balance");
  await click("应用查表");
  await click("试跑");
  await draw(p, "1 10");
  await expect(p.locator(".pairDisplay")).toContainText("暮色较高 · 合计 11");
  await click("下一步");
  await click("完成试跑");
  await expect(p.locator(".characterCard")).toContainText("交辉");
  await expect(p.locator(".characterCard")).toContainText(/专注\s*3/);
});
test("Formula preview separates dice and sum and prevents reusing a row for the total", async ({
  page: p,
}) => {
  const click = (s: string) => btn(p, s).click();
  await openStarter(p, "标签双骰");
  await panel(p, "计算与条件");
  const total = p.getByLabel("双骰总和加到数值项");
  await expect(total.locator('option[value="dawn"]')).toBeDisabled();
  await total.selectOption("focus");
  await click("编辑标签双骰");
  await expect(
    input(p, "第一枚点数加到").locator('option[value="focus"]'),
  ).toBeDisabled();
  await click("取消");
  await click("添加条件加值");
  await p.getByLabel("模拟晨光").fill("8");
  await p.getByLabel("模拟暮色").fill("7");
  await expect(p.getByText(/双骰总和 15.*绑定骰点 8/)).toBeVisible();
  await p.getByLabel("模拟晨光").fill("0");
  await expect(p.getByText(/双骰总和 0.*绑定骰点 0/)).toBeVisible();
});

test("A tied total keeps the first pair on a phone, in history, on the card and in an editable PDF", async ({
  page: p,
}) => {
  const click = (s: string) => btn(p, s).click();
  await openStarter(p, "标签双骰");
  await panel(p, "PDF 映射");
  await p
    .getByLabel("添加 PDF 模板")
    .setInputFiles("examples/journey/record.pdf");
  for (const [id, key] of Object.entries({
    "Hero.Name": "name",
    "Hero.Story": "sign",
    "Hero.Inspiration": "pairTotal",
    "Hero.Observer": "sign:balance",
    "Skill.Observe": "dawn",
    "Skill.Note": "dusk",
  }))
    await p.getByLabel("绑定 " + id).selectOption(key);
  await click("试跑");
  await p.setViewportSize({ width: 320, height: 760 });
  await draw(p, "7 7 11 3");
  await retry(p);
  await expect(p.locator(".pairDisplay")).toContainText("点数相同 · 合计 14");
  await p.locator(".rollHistory summary").click();
  await expect(p.locator(".pairedHistory")).toHaveText([
    "晨光 7 · 暮色 7 · 点数相同",
    "晨光 11 · 暮色 3 · 晨光较高",
  ]);
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1);
  await click("下一步");
  await click("完成试跑");
  const card = p.locator(".characterCard");
  await expect(card).toContainText(/晨光\s*7/);
  await expect(card).toContainText(/暮色\s*7/);
  await expect(card).toContainText(/天象\s*交辉/);
  await click("测试导出 PDF");
  const file = "output/studio/tagged-dice.pdf";
  await download(p, "下载 PDF", file);
  const form = (await PDFDocument.load(readFileSync(file))).getForm();
  for (const [id, value] of Object.entries({
    "Hero.Name": "星禾",
    "Hero.Story": "交辉",
    "Hero.Inspiration": "14",
    "Skill.Observe": "7",
    "Skill.Note": "7",
  }))
    expect(form.getTextField(id).getText()).toBe(value);
  expect(form.getCheckBox("Hero.Observer").isChecked()).toBe(true);
});
test("An incomplete sequence consumes neither die, latest accepts a lower roll, long labels wrap", async ({
  page: p,
}) => {
  const click = (s: string) => btn(p, s).click();
  await openStarter(p, "标签双骰");
  await panel(p, "页面布局");
  await p.getByLabel("重掷取值").selectOption("latest");
  await click("编辑标签双骰");
  await input(p, "第一枚标签").fill("A".repeat(32));
  await input(p, "第二枚标签").fill("月".repeat(32));
  await click("应用标签双骰");
  await click("试跑");
  await p.setViewportSize({ width: 320, height: 690 });
  await draw(p, "12");
  await expect(p.getByText(/固定序列不足/).first()).toBeVisible();
  await expect(p.getByLabel("待用骰面")).toHaveValue("12");
  await p.getByLabel("待用骰面").fill("12 11 1 2");
  await click("掷骰");
  await retry(p);
  await expect(p.locator(".pairDisplay")).toContainText("较高 · 合计 3");
  await p.locator(".rollHistory summary").click();
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1);
  await click("下一步");
  await click("完成试跑");
  await expect(p.locator(".characterCard")).toContainText(/天象\s*入夜/);
});
test("Local installation, final character editing, import, refresh and previous versions keep one complete pair", async ({
  page: p,
  browser,
}, info) => {
  const click = (s: string) => btn(p, s).click(),
    errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await openStarter(p, "标签双骰");
  await panel(p, "工程信息");
  await p.getByLabel("许可").fill("Apache-2.0");
  const file = info.outputPath("pair.trpgmod");
  await download(p, "导出 MOD", file);
  expect((await loadMod(readFileSync(file))).manifest.specVersion).toBe(
    "0.2.15",
  );
  await click("安装到本机");
  await click("确认安装");
  await click("开始车卡");
  const name = p.getByRole("textbox", { name: "角色名", exact: true });
  await name.fill("星禾");
  await click("掷骰");
  await retry(p);
  await expect(p.locator(".rollHistory summary")).toContainText("2 次");
  const faces = (await p.locator(".pairFaces div b").allTextContents()).map(
    Number,
  );
  const [a, b] = faces,
    sign = a === b ? "交辉" : a > b ? "破晓" : "入夜";
  await click("下一步");
  await click("保存角色");
  const card = p.locator(".characterCard");
  await expect(card).toContainText(sign);
  await click("编辑角色");
  const steps = p.getByRole("navigation", { name: "跳转到编辑步骤" });
  await steps.getByRole("button", { name: /核对成果/ }).click();
  await steps.getByRole("button", { name: /观星/ }).click();
  await p.reload();
  await expect(p.locator(".rollPanel")).toContainText("正式角色已锁定");
  await expect(btn(p, "重掷")).toHaveCount(0);
  await name.fill("星禾新");
  await click("下一步");
  await click("保存为 V2");
  await expect(card).toContainText("星禾新");
  await expect(card).toContainText(sign);
  await click("返回工作区");
  await click("角色仓库");
  await click("备份角色");
  const path = info.outputPath("pair.trpgchar");
  await download(p, "完整备份（含规则包）", path);
  const saved = unpackCharacter(readFileSync(path));
  await verifyBackup(saved, readFileSync(file));
  expect(saved.draft.snapshot.values).toMatchObject({
    dawn: a,
    dusk: b,
    pairTotal: a + b,
    sign,
    focus: a === b ? 3 : 2,
  });
  expect(saved.draft.rolls).toHaveLength(2);
  expect(saved.history?.ancestors).toHaveLength(1);
  const fresh = await browser.newPage({
    viewport: { width: 360, height: 800 },
  });
  fresh.on("pageerror", (e) => errors.push(e.message));
  await fresh.goto(new URL("/", p.url()).href);
  await expect(btn(fresh, "导入角色")).toBeEnabled();
  await fresh.getByLabel("角色档文件").setInputFiles(path);
  await btn(fresh, "确认导入副本").click();
  await fresh
    .getByRole("button", { name: /星禾新/ })
    .first()
    .click();
  await expect(fresh.locator(".characterCard")).toContainText(sign);
  await btn(fresh, "版本历史").click();
  await fresh.locator(".versionRow").filter({ hasText: "初始版本" }).click();
  fresh.once("dialog", (d) => d.accept());
  await btn(fresh, "恢复为 V3").click();
  await expect(fresh.locator(".characterCard")).toContainText(sign);
  await expect(fresh.locator(".characterCard")).not.toContainText("星禾新");
  await fresh.close();
  expect(errors).toEqual([]);
});
