import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { btn, panel, download, studioServer } from "./studioHelpers";
import { unpackProject } from "../src/studio/project";
import { loadMod } from "../src/loader";

studioServer();

async function open(p: Page, name = "成卡展示") {
  await p.route("**/catalog.json", (route) => route.fulfill({ json: [] }));
  await p.goto("/#/studio");
  await btn(p, "从模板新建").click();
  await btn(p, "选择通用 · " + name).click();
  await btn(p, "用此模板创建").click();
  await expect(p.locator(".studioRail")).toBeVisible();
}

async function enterPilot(p: Page) {
  const click = (name: string) => btn(p, name).click();
  await p.getByLabel("角色名", { exact: true }).fill("沈青");
  await p.getByRole("button", { name: /领航员/ }).click();
  await p.getByLabel("随身物品").fill("一只黄铜罗盘");
  await click("掷骰");
  await click("下一步");
  await p.getByLabel("航行笔记").fill("沿西侧的礁石绕行，注意北风。");
  const ranks = p.locator(".allocation .pointsInput input");
  await ranks.nth(1).fill("4");
  await click("下一步");
  await expect(p.locator(".checkReview")).toContainText(
    "领航员的辨向至少需要 3 点",
  );
  await expect(p.locator(".checkReview")).toContainText("当前 1");
  await click("返回调整 · 航行训练");
  await expect(p.getByLabel("航行笔记")).toHaveValue(/沿西侧/);
  await ranks.nth(1).fill("2");
  await ranks.first().fill("2");
  await click("下一步");
  await expect(p.locator(".checkReview")).toHaveCount(0);
}

test("Build a layout from existing data, locate unfinished sections, configure checks and restore an editable project", async ({
  page: p,
}, info) => {
  const click = (name: string) => btn(p, name).click();
  await open(p, "数值表掷骰");
  await panel(p, "成卡展示");
  await click("按现有数据生成");
  await click("添加分组");
  await expect(btn(p, "导出 MOD")).toBeDisabled();
  await panel(p, "车卡流程");
  await click("工程检查");
  await p
    .locator(".checkList button")
    .filter({ hasText: "请添加展示内容或说明" })
    .click();
  const title = p.getByLabel("分组标题");
  await expect(title).toHaveValue("新分组");
  await title.fill("预备等级");
  await click("添加内容");
  const modal = p.getByRole("dialog");
  await modal.getByLabel("旅人特质 · 耐力", { exact: true }).check();
  await expect(
    modal.getByLabel("整张数值表 · 旅人特质", { exact: true }),
  ).toBeDisabled();
  await modal.getByLabel("骰点 · 耐力骰点", { exact: true }).check();
  await modal.getByLabel("点数池 · 历练点", { exact: true }).check();
  await click("添加 3 项内容");
  await click("设置内容耐力");
  await p.getByLabel("显示名称", { exact: true }).fill("耐力上限");
  await p.getByLabel("正数前显示加号").check();
  await p
    .getByRole("combobox", { name: "显示条件", exact: true })
    .selectOption("record");
  await p.getByLabel("比较值").fill("2");
  await expect(p.locator(".sheetPreview")).toContainText("耐力上限");
  await click("手机");
  await expect(p.locator(".sheetFrame")).toHaveClass(/phone/);
  await click("上移分组");
  await click("撤销");
  await expect(btn(p, "下移分组")).toBeDisabled();
  await p.setViewportSize({ width: 360, height: 820 });
  await click("添加内容");
  await expect(modal).toBeVisible();
  expect(
    await modal.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  await click("关闭内容选择");
  await click("查看成卡预览");
  await expect(p.locator(".sheetPreview")).toBeVisible();
  await expect(p.locator(".sheetSettings")).toBeHidden();
  await click("编辑分组预备等级");
  await expect(title).toHaveValue("预备等级");
  await expect(p.locator(".sheetSettings")).toBeVisible();
  await expect(p.locator(".sheetPreview")).toBeHidden();
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1);
  await p.setViewportSize({ width: 1280, height: 900 });
  await panel(p, "计算与条件");
  await click("添加成卡校验");
  await expect(btn(p, "试跑")).toBeDisabled();
  await p
    .getByRole("combobox", { name: "必须满足", exact: true })
    .selectOption("remaining");
  await p.getByLabel("未通过时提示").fill("请检查历练点。");
  const file = info.outputPath("sheet.trpgproject");
  await download(p, "备份工程", file);
  const { def } = unpackProject(readFileSync(file));
  expect(def.manifest.specVersion).toBe("0.2.8");
  expect(def.model.sheet?.sections.at(-1)).toMatchObject({
    title: "预备等级",
    when: { type: "record", value: 2 },
    items: [
      { kind: "field" },
      { kind: "pool" },
      { kind: "record", label: "耐力上限", signed: true },
    ],
  });
  expect(def.rules.validation.checks?.[0].test.type).toBe("remaining");
  await panel(p, "成卡展示");
  p.once("dialog", (dialog) => dialog.accept());
  await click("恢复通用展示");
  await expect(btn(p, "从空白布局开始")).toBeVisible();
  await click("撤销");
  await expect(btn(p, "选择分组预备等级")).toBeVisible();
});

test("A completed trial provides a live preview until its rules change", async ({
  page: p,
}) => {
  await open(p);
  const click = (name: string) => btn(p, name).click();
  await click("试跑");
  await p.getByLabel("试跑骰点").selectOption("high");
  await enterPilot(p);
  await click("完成试跑");
  await expect(p.locator(".characterCard")).toContainText("领航手记");
  await click("编辑成卡展示");
  const live = p.getByLabel("使用上次试跑结果");
  await expect(live).toBeChecked();
  await click("选择分组领航手记");
  await p.getByLabel("分组标题").fill("领航日志");
  await expect(p.locator(".sheetPreview")).toContainText("领航日志");
  await expect(p.locator(".sheetPreview")).toContainText("沈青");
  await live.uncheck();
  await expect(p.locator(".sheetPreview")).not.toContainText("沈青");
  await live.check();
  await panel(p, "计算与条件");
  await p.getByLabel("比较值").fill("4");
  await panel(p, "成卡展示");
  await expect(p.locator(".sheetExample")).toContainText("规则已修改");
  await expect(p.locator(".sheetPreview")).not.toContainText("沈青");
});

test("Installed cards reopen on the sheet, link to calculations and follow versioned character edits", async ({
  page: p,
}, info) => {
  const errors: string[] = [];
  p.on("pageerror", (error) => errors.push(error.message));
  await open(p);
  const click = (name: string) => btn(p, name).click();
  const file = info.outputPath("card.trpgmod");
  await download(p, "导出 MOD", file);
  expect(
    (await loadMod(readFileSync(file))).model.sheet?.sections,
  ).toHaveLength(4);
  await p.goto("/#/rules");
  await expect(btn(p, "导入规则包")).toBeEnabled();
  await p.getByLabel("规则包文件").setInputFiles(file);
  await click("确认安装");
  await click("开始车卡");
  await enterPilot(p);
  await click("保存角色");
  const card = p.locator(".characterCard");
  await expect(card).toContainText("领航手记");
  await p.reload();
  await expect(card).toContainText("一只黄铜罗盘");
  await p.setViewportSize({ width: 360, height: 820 });
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1);
  await p.getByRole("button", { name: /查看辨向的数值来源/ }).click();
  await expect(p.locator(".breakdown")).toContainText("辨向的数值来源");
  await click("角色卡");
  await click("编辑角色");
  await p.getByRole("button", { name: /记录员/ }).click();
  await click("下一步");
  await click("下一步");
  await click("保存为 V2");
  await expect(card).toContainText("记录员");
  await expect(card).not.toContainText("领航手记");
  await click("角色资料");
  await expect(p.locator("main")).toContainText("沿西侧的礁石绕行");
  await click("版本历史");
  await p.locator(".versionRow").filter({ hasText: "初始版本" }).click();
  p.once("dialog", (dialog) => dialog.accept());
  await click("恢复为 V3");
  await expect(card).toContainText("领航手记");
  await expect(card).toContainText("沿西侧的礁石绕行");
  expect(errors).toEqual([]);
});
