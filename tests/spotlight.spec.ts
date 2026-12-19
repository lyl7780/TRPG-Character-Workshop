import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import {
  btn,
  panel,
  download,
  studioServer,
  openStarter,
} from "./studioHelpers";
import { unpackProject } from "../src/studio/project";

studioServer();
test("Split a mixed group into one titleless value, undo and change content without losing other items", async ({
  page: p,
}, info) => {
  const click = (name: string) => btn(p, name).click();
  await openStarter(p, "成卡展示");
  await panel(p, "成卡展示");
  const dialog = p.getByRole("dialog");
  const split = async () => {
    await click("单项特写");
    await expect(dialog.getByRole("radio")).toHaveCount(3);
    await dialog.getByRole("radio", { name: "文本字段 · 角色名" }).check();
    await click("设为单项特写");
  };
  await split();
  const spot = p.locator(".sheetPreview .cardSpotlight");
  await expect(spot).toHaveCount(1);
  await expect(spot.locator("h2, .valueCaption, .cardNote")).toHaveCount(0);
  await expect(p.getByLabel("分组标题")).toHaveCount(0);
  await expect(p.locator(".sheetPreview")).toContainText("船上职务");
  await click("撤销");
  await expect(spot).toHaveCount(0);
  await click("选择分组船员档案");
  await split();
  const file = info.outputPath("hero.trpgproject");
  await download(p, "备份工程", file);
  const { def } = unpackProject(readFileSync(file));
  const sections = def.model.sheet!.sections;
  expect(sections).toHaveLength(5);
  expect(sections[0].title).toBeUndefined();
  expect(sections[0].items).toEqual([
    { kind: "field", source: "name", label: "姓名" },
  ]);
  expect(sections[1].items.map((v) => v.source)).toEqual(["role", "item"]);
  await click("更换内容");
  await expect(dialog.getByRole("radio", { name: /整张数值表/ })).toHaveCount(
    0,
  );
  await dialog.getByRole("radio", { name: "航行本领 · 辨向" }).check();
  await click("设为单项特写");
  await p.getByLabel("正数前显示加号").check();
  await expect(spot).toHaveText(/^\+1$/);
  await click("移除特写内容");
  await expect(btn(p, "导出 MOD")).toBeDisabled();
  await click("使用角色名");
  await expect(btn(p, "导出 MOD")).toBeEnabled();
  await click("列表");
  await expect(p.getByLabel("分组标题")).toHaveValue("角色名");
  await click("添加分组");
  await click("单项特写");
  await click("使用角色名");
  await expect(spot).toHaveCount(1);
  await p.setViewportSize({ width: 320, height: 790 });
  await click("更换内容");
  expect(
    await dialog.evaluate((n) => n.scrollWidth - n.clientWidth),
  ).toBeLessThanOrEqual(1);
  await click("关闭内容选择");
  await click("查看成卡预览");
  await expect(spot).toBeVisible();
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1);
});
test("The saved page uses a single prominent name, wraps unbroken text on a phone and keeps the standard tabs and numeric details", async ({
  page: p,
}, info) => {
  const click = (name: string) => btn(p, name).click();
  await openStarter(p, "掷骰查表");
  await panel(p, "成卡展示");
  await click("添加分组");
  await click("单项特写");
  await click("选择内容");
  await p
    .getByRole("dialog")
    .getByRole("radio", { name: "行路本领 · 辨向" })
    .check();
  await click("设为单项特写");
  const file = info.outputPath("hero.trpgmod");
  await download(p, "导出 MOD", file);
  await p.goto("/#/rules");
  await expect(btn(p, "导入规则包")).toBeEnabled();
  await p.getByLabel("规则包文件").setInputFiles(file);
  await click("确认安装");
  await click("开始车卡");
  const name = "青岚" + "Silverwind".repeat(6);
  await p.getByLabel("角色名", { exact: true }).fill(name);
  await click("掷骰");
  await click("下一步");
  await click("保存角色");
  const hero = p.locator(".cardSpotlight").first();
  await expect(hero).toHaveText(name);
  await p.reload();
  await expect(hero.locator("h1")).toHaveText(name);
  await expect(p.locator(".roleCover h1")).toHaveCount(0);
  await expect(p.locator(".cardSpotlight")).toHaveCount(2);
  await expect(
    p.locator(
      ".cardSpotlight h2,.cardSpotlight .valueCaption,.cardSpotlight .cardNote",
    ),
  ).toHaveCount(0);
  for (const width of [1280, 390, 320]) {
    await p.setViewportSize({ width, height: 840 });
    const [size, extra] = await hero
      .locator("h1")
      .evaluate((n) => [
        parseFloat(getComputedStyle(n).fontSize),
        n.scrollWidth - n.clientWidth,
      ]);
    expect(size).toBeGreaterThanOrEqual(28);
    expect(extra).toBeLessThanOrEqual(1);
    expect(
      await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(1);
  }
  await p
    .locator(".cardSpotlight")
    .getByRole("button", { name: /查看辨向的数值来源/ })
    .click();
  await expect(p.locator(".breakdown")).toContainText("辨向的数值来源");
  await expect(p.locator(".roleCover h1")).toHaveText(name);
  await click("角色卡");
  await expect(hero).toHaveText(name);
  await click("编辑角色");
  await p.getByRole("textbox", { name: "角色名", exact: true }).fill("行舟");
  await click("下一步");
  await click("保存为 V2");
  await expect(hero).toHaveText("行舟");
});
