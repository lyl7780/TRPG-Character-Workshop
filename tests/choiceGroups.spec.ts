import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import {
  btn,
  panel,
  studioServer,
  openStarter,
  download,
  table,
  paste,
} from "./studioHelpers";
import { unpackProject } from "../src/studio/project";
import { selection } from "../src/data";
import { loadMod } from "../src/loader";
import { unpackCharacter, verifyBackup } from "../src/backup";

studioServer();
const option = (p: Page, text: string) =>
  p.locator("button.option").filter({ hasText: new RegExp("^" + text) });
async function fillBackpack(p: Page) {
  await p.getByLabel("角色名", { exact: true }).fill("晴川");
  await option(p, "攀登").click();
  await option(p, "照明").click();
  await btn(p, "下一步").click();
  await expect(option(p, "绷带")).toHaveCount(0);
  await option(p, "绳索").click();
  await option(p, "岩钉").click();
  await expect(option(p, "滑轮")).toBeDisabled();
  await expect(p.locator(".choicePanel")).toContainText(
    "「攀登」最多可选 2 项",
  );
  await option(p, "风灯").click();
}
async function changeNeeds(p: Page) {
  await option(p, "攀登").click();
  await option(p, "救护").click();
  await btn(p, "下一步").click();
  await expect(p.locator(".pausedPicks")).toContainText("已暂停 2 项");
  await expect(option(p, "绳索")).toHaveCount(0);
  await expect(option(p, "风灯")).toHaveAttribute("aria-pressed", "true");
}
test("Build linked lists in an empty workspace, create a shared reference column by batch, undo and export", async ({
  page: p,
}, info) => {
  const click = (name: string) => btn(p, name).click();
  await p.route("**/catalog.json", (r) => r.fulfill({ json: [] }));
  await p.goto("/#/studio");
  await click("新建空白工程");
  await click("展示页面");
  await p.getByLabel("页面标题").fill("准备");
  await click("连接确认");
  await click("添加节点");
  await click("创建完成");
  await panel(p, "规则数据");
  await table(p, "法术学派");
  await paste(p, "潮汐\n星辉");
  await table(p, "法术清单");
  await paste(p, "听潮\n潜流\n摘星\n引光");
  await panel(p, "页面布局");
  await click("新建文本字段");
  const panels = p.locator('[data-control="choice"]');
  for (const [label, source] of [
    ["学派", "法术学派"],
    ["法术", "法术清单"],
  ]) {
    await click("选项列表");
    await panels.last().getByLabel("字段名称").fill(label);
    await panels
      .last()
      .getByLabel("来源数据表")
      .selectOption({ label: source });
  }
  await panels.last().getByLabel("选择方式").selectOption("many");
  await panels.last().getByLabel("最少选择").fill("2");
  await panels
    .last()
    .getByRole("button", { name: "联动与名额", exact: true })
    .click();
  const dialog = p.getByRole("dialog", { name: "联动与名额" });
  await expect(
    dialog.getByLabel("联动来源").locator("option:checked"),
  ).toHaveText("学派");
  await dialog.getByLabel("新关联列名").fill("所属学派");
  await expect(btn(p, "应用设置")).toBeDisabled();
  await dialog.getByLabel("全选当前 4 项").check();
  await dialog.getByLabel("批量归类").selectOption({ label: "潮汐" });
  await expect(dialog.getByRole("alert")).toContainText("星辉");
  for (const s of ["摘星", "引光"])
    await dialog.getByLabel("勾选记录" + s).check();
  await dialog.getByLabel("批量归类").selectOption({ label: "星辉" });
  await expect(dialog.locator(".categoryOverview")).toContainText(
    "星辉 · 2 项",
  );
  await click("应用设置");
  await expect(panels.first().getByLabel("来源数据表")).toBeDisabled();
  await click("撤销");
  await expect(panels.first().getByLabel("来源数据表")).toBeEnabled();
  await expect(panels.last()).not.toContainText("所属学派");
  await click("重做");
  await expect(panels.last()).toContainText("所属学派");
  await panel(p, "规则数据");
  await p
    .getByRole("button", { name: /法术清单/ })
    .first()
    .click();
  await click("自定义列 1");
  await expect(btn(p, "删除列所属学派")).toBeDisabled();
  await expect(p.locator(".columnEditor")).toContainText("联动与名额 · 法术");
  await panel(p, "工程信息");
  await p.getByLabel("许可").fill("Apache-2.0");
  const backup = info.outputPath("schools.trpgproject"),
    out = info.outputPath("schools.trpgmod");
  await download(p, "备份工程", backup);
  await download(p, "导出 MOD", out);
  const draft = unpackProject(readFileSync(backup)).def;
  const mod = await loadMod(readFileSync(out));
  expect(mod.manifest.specVersion).toBe("0.2.11");
  expect(mod.model.fields).toEqual(draft.model.fields);
  await click("试跑");
  await p.getByLabel("角色名", { exact: true }).fill("溪桥");
  await expect(option(p, "听潮")).toHaveCount(0);
  await option(p, "星辉").click();
  await option(p, "引光").click();
  await option(p, "摘星").click();
  await option(p, "潮汐").click();
  await expect(p.locator(".pausedPicks")).toContainText("引光");
  await option(p, "星辉").click();
  await expect(p.locator(".pausedPicks")).toHaveCount(0);
  await expect(option(p, "引光")).toHaveAttribute("aria-pressed", "true");
  await click("完成试跑");
  await expect(p.getByText("试跑完成")).toBeVisible();
});

test("Editor flags impossible quotas before applying changes and supports an independent category limit and mobile filtering", async ({
  page: p,
}, info) => {
  const click = (name: string) => btn(p, name).click();
  await openStarter(p, "联动选择");
  await panel(p, "页面布局");
  await click("整理背包");
  await click("编辑联动与名额");
  const editor = p.getByRole("dialog", { name: "联动与名额" });
  await editor.getByLabel("每类最少").fill("2");
  await expect(editor.getByRole("alert")).toContainText("超过总名额 3");
  await expect(btn(p, "应用设置")).toBeDisabled();
  await editor.getByLabel("每类最少").fill("1");
  await editor.getByLabel("每类最多").fill("1");
  await expect(editor.getByRole("alert")).toContainText("最多可选 2");
  await editor.getByLabel("联动来源").selectOption("");
  await editor.getByLabel("筛选归类记录").fill("风灯");
  await editor.getByLabel("归类风灯", { exact: true }).selectOption("");
  await expect(editor.getByRole("alert")).toContainText("风灯");
  await editor.getByLabel("只看待归类").check();
  await editor.getByLabel("归类风灯", { exact: true }).selectOption("light");
  await expect(editor.getByRole("alert")).toHaveCount(0);
  for (const width of [320, 390, 1024]) {
    await p.setViewportSize({ width, height: 740 });
    expect(
      await editor.evaluate((n) => n.scrollWidth - n.clientWidth),
    ).toBeLessThanOrEqual(1);
    expect(
      await editor
        .locator(".rollSetBody")
        .evaluate((n) => n.scrollWidth - n.clientWidth),
    ).toBeLessThanOrEqual(1);
    await expect(btn(p, "应用设置")).toBeInViewport();
    expect(
      await editor
        .locator("footer button")
        .evaluateAll((nodes) =>
          Math.abs(
            nodes[0].getBoundingClientRect().top -
              nodes[1].getBoundingClientRect().top,
          ),
        ),
    ).toBeLessThanOrEqual(1);
  }
  await click("应用设置");
  const path = info.outputPath("byGroup.trpgproject");
  await download(p, "备份工程", path);
  expect(
    selection(unpackProject(readFileSync(path)).def, "gear")!.groupBy,
  ).toEqual({ column: "category", min: 1, max: 1 });
  await click("试跑");
  await p.getByLabel("角色名", { exact: true }).fill("晴川");
  await option(p, "攀登").click();
  await option(p, "照明").click();
  await click("下一步");
  await p.setViewportSize({ width: 320, height: 820 });
  await p.getByLabel("筛选随身装备").fill("救护");
  await expect(option(p, "风灯")).toHaveCount(0);
  await option(p, "绷带").click();
  await expect(option(p, "夹板")).toBeDisabled();
  await click("只看已选");
  await expect(p.locator("button.option")).toHaveCount(1);
  await click("返回列表");
  await p.getByLabel("筛选随身装备").clear();
  await option(p, "绳索").click();
  await option(p, "灯油").click();
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1);
  await click("下一步");
  await click("完成试跑");
  await expect(p.locator(".characterCard")).toContainText("绷带、绳索、灯油");
});

test("Changed categories suspend effects and exports; restoring or clearing only the paused choices is explicit", async ({
  page: p,
}) => {
  const click = (name: string) => btn(p, name).click();
  await openStarter(p, "联动选择");
  await panel(p, "PDF 映射");
  await p
    .getByLabel("添加 PDF 模板")
    .setInputFiles("examples/journey/record.pdf");
  for (const [key, value] of Object.entries({
    "Hero.Name": "name",
    "Hero.Inspiration": "ascent",
    "Hero.Story": "gear",
    "Skill.Observe": "dark",
    "Skill.Note": "healing",
    "Hero.Observer": "gear:rope",
  }))
    await p.getByLabel("绑定 " + key).selectOption(value);
  await click("试跑");
  await fillBackpack(p);
  await click("上一步");
  await changeNeeds(p);
  await click("上一步");
  await option(p, "救护").click();
  await option(p, "攀登").click();
  await click("下一步");
  await expect(p.locator(".pausedPicks")).toHaveCount(0);
  await expect(option(p, "绳索")).toHaveAttribute("aria-pressed", "true");
  await click("上一步");
  await changeNeeds(p);
  await click("移除全部暂停项");
  await expect(option(p, "风灯")).toHaveAttribute("aria-pressed", "true");
  await option(p, "绷带").click();
  await option(p, "夹板").click();
  await click("下一步");
  await click("完成试跑");
  const card = p.locator(".characterCard");
  await expect(card).toContainText("风灯、绷带、夹板");
  await expect(card).not.toContainText("绳索");
  await expect(card).toContainText(/攀越\s*1/);
  await click("测试导出 PDF");
  const file = "output/studio/choice-groups.pdf";
  await download(p, "下载 PDF", file);
  const form = (await PDFDocument.load(readFileSync(file))).getForm();
  for (const [field, value] of Object.entries({
    "Hero.Name": "晴川",
    "Hero.Story": "风灯、绷带、夹板",
    "Hero.Inspiration": "1",
    "Skill.Observe": "2",
    "Skill.Note": "2",
  }))
    expect(form.getTextField(field).getText()).toBe(value);
  expect(form.getCheckBox("Hero.Observer").isChecked()).toBe(false);
});

test("Fresh install, saved edit with suspended rows, reload, individual removal and history import keep independent selections", async ({
  page: p,
  browser,
}, info) => {
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const click = (name: string) => btn(p, name).click();
  await openStarter(p, "联动选择");
  await panel(p, "工程信息");
  await p.getByLabel("许可").fill("Apache-2.0");
  const file = info.outputPath("groups.trpgmod");
  await download(p, "导出 MOD", file);
  await p.goto("/#/rules");
  await expect(btn(p, "导入规则包")).toBeEnabled();
  await p.getByLabel("规则包文件").setInputFiles(file);
  await click("确认安装");
  await click("开始车卡");
  await fillBackpack(p);
  await click("下一步");
  await click("保存角色");
  const card = p.locator(".characterCard");
  await expect(card).toContainText("绳索、岩钉、风灯");
  await expect(card).toContainText(/攀越\s*3/);
  await click("编辑角色");
  const steps = p.getByRole("navigation", { name: "跳转到编辑步骤" });
  await steps.getByRole("button", { name: /整理背包/ }).click();
  await expect(option(p, "绳索")).toHaveAttribute("aria-pressed", "true");
  await steps.getByRole("button", { name: /规划行程/ }).click();
  await changeNeeds(p);
  await p.reload();
  await expect(p.locator(".pausedPicks")).toContainText("已暂停 2 项");
  await p.setViewportSize({ width: 320, height: 810 });
  await expect(option(p, "绷带")).toBeDisabled();
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1);
  await click("移除暂停项绳索");
  await click("移除暂停项岩钉");
  await option(p, "绷带").click();
  await option(p, "夹板").click();
  await click("下一步");
  await click("保存为 V2");
  await expect(card).toContainText("风灯、绷带、夹板");
  await click("返回工作区");
  await click("角色仓库");
  await click("备份角色");
  const backup = info.outputPath("pack.trpgchar");
  await download(p, "完整备份（含规则包）", backup);
  const saved = unpackCharacter(readFileSync(backup));
  await verifyBackup(saved, readFileSync(file));
  expect(saved.draft.picks?.gear).toEqual(["lamp", "wrap", "splint"]);
  expect(saved.history?.ancestors).toHaveLength(1);
  const fresh = await browser.newPage({
    viewport: { width: 360, height: 820 },
  });
  fresh.on("pageerror", (e) => errors.push(e.message));
  await fresh.goto(new URL("/", p.url()).href);
  await expect(btn(fresh, "导入角色")).toBeEnabled();
  await fresh.getByLabel("角色档文件").setInputFiles(backup);
  await btn(fresh, "确认导入副本").click();
  await fresh.getByRole("button", { name: /晴川/ }).first().click();
  await expect(fresh.locator(".characterCard")).toContainText(
    "风灯、绷带、夹板",
  );
  await btn(fresh, "版本历史").click();
  await fresh.locator(".versionRow").filter({ hasText: "初始版本" }).click();
  fresh.once("dialog", (d) => d.accept());
  await btn(fresh, "恢复为 V3").click();
  await expect(fresh.locator(".characterCard")).toContainText(
    "绳索、岩钉、风灯",
  );
  await expect(fresh.locator(".characterCard")).toContainText(/攀越\s*3/);
  await fresh.close();
  expect(errors).toEqual([]);
});

test("A category can override the shared quota; impossible combinations cannot be applied, and a one-item limit takes effect on mobile", async ({
  page: p,
}, info) => {
  const click = (label: string) => btn(p, label).click();
  await openStarter(p, "联动选择");
  await panel(p, "页面布局");
  await click("整理背包");
  await click("编辑联动与名额");
  const editor = p.getByRole("dialog", { name: "联动与名额" });
  const add = editor.getByLabel("单独设置分类名额");
  await add.selectOption("light");
  await editor.getByLabel("照明最多").fill("1");
  await add.selectOption("aid");
  await editor.getByLabel("救护最多").fill("1");
  await expect(editor.getByRole("alert")).toContainText("照明、救护");
  await expect(btn(p, "应用设置")).toBeDisabled();
  await click("移除救护单独名额");
  await expect(editor.getByRole("alert")).toHaveCount(0);
  await p.setViewportSize({ width: 320, height: 770 });
  const one = editor.locator(".categoryLimit");
  await one.scrollIntoViewIfNeeded();
  expect(
    await one.evaluate((e) => e.scrollWidth - e.clientWidth),
  ).toBeLessThanOrEqual(1);
  await click("应用设置");
  await p.setViewportSize({ width: 1366, height: 900 });
  const file = info.outputPath("limits.trpgproject");
  await download(p, "备份工程", file);
  expect(
    selection(unpackProject(readFileSync(file)).def, "gear")!.groupBy?.limits,
  ).toEqual([{ category: "light", min: 1, max: 1 }]);
  await click("试跑");
  await p.getByLabel("角色名", { exact: true }).fill("晴川");
  await option(p, "照明").click();
  await option(p, "攀登").click();
  await click("下一步");
  await p.setViewportSize({ width: 320, height: 770 });
  await option(p, "风灯").click();
  await expect(option(p, "灯油")).toBeDisabled();
  await expect(p.locator(".choicePanel")).toContainText(
    "「照明」最多可选 1 项",
  );
  await option(p, "绳索").click();
  await option(p, "滑轮").click();
  await click("下一步");
  await click("完成试跑");
  await expect(p.locator(".characterCard")).toContainText("风灯、绳索、滑轮");
});
