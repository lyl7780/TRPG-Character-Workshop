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
import { starterProject, starters } from "../src/studio/start";
import { packProject, unpackProject } from "../src/studio/project";
import { selection } from "../src/data";
import { loadMod } from "../src/loader";
import { unpackCharacter, verifyBackup } from "../src/backup";

studioServer();
const editor = (p: Page) =>
  p.getByRole("dialog", { name: "数值门槛", exact: true });
const input = (p: Page, name: string) =>
  name === "门槛依据" || name === "比较方式"
    ? editor(p).getByRole("combobox", { name, exact: true })
    : editor(p).getByLabel(name, { exact: true });
const option = (p: Page, row: string) =>
  p.locator("button.option").filter({ hasText: new RegExp("^" + row) });
const sample = (name = "数值门槛") =>
  starterProject(starters.find((s) => s.name === name)!);
async function openProject(p: Page, project: ReturnType<typeof sample>) {
  await p.goto("/#/studio");
  await p.getByLabel("选择工程或 MOD").setInputFiles({
    name: "test.trpgproject",
    mimeType: "application/octet-stream",
    buffer: Buffer.from(packProject(project)),
  });
  await expect(p.locator(".studioRail")).toBeVisible();
}
async function learn(p: Page) {
  await openStarter(p, "数值门槛");
  await panel(p, "页面布局");
  await btn(p, "选择技艺").click();
  await btn(p, "编辑数值门槛").click();
}
async function prepare(p: Page, faces?: string) {
  await p.getByLabel("角色名", { exact: true }).fill("清野");
  if (faces) {
    await p.getByLabel("试跑骰点").selectOption("fixed");
    await p.getByLabel("待用骰面").fill(faces);
  }
  await btn(p, "掷骰").click();
  const value = p.getByLabel("给力量分配点数");
  await value.fill("3");
  await value.blur();
  await expect(value).toHaveValue("3");
  await btn(p, "下一步").click();
}
test("An old project acquires a numerical restriction alongside other prerequisites, with undo, redo and round trip", async ({
  page: p,
}, info) => {
  const click = (s: string) => btn(p, s).click();
  await openStarter(p, "前置条件");
  await panel(p, "页面布局");
  await click("学习进阶");
  await click("数值门槛");
  const dialog = editor(p),
    alert = dialog.getByRole("alert");
  await expect(input(p, "门槛依据")).toHaveValue("record");
  await expect(input(p, "门槛依据").locator("option")).toHaveCount(3);
  await expect(alert).toContainText("请选择受限选项");
  await input(p, "筛选门槛项").fill("circle");
  await dialog.getByLabel("全选当前 1 项").check();
  await input(p, "比较值").fill("");
  await expect(alert).toContainText("整数");
  await input(p, "比较值").fill("1.5");
  await expect(btn(p, "应用数值门槛")).toBeDisabled();
  await input(p, "比较值").fill("2");
  await expect(alert).toContainText("无法同时满足");
  await input(p, "比较值").fill("1");
  await dialog.getByLabel(/给玩家的补充提示/).fill("  需要行动  ");
  await click("应用数值门槛");
  await expect(p.getByText("1 条数值门槛 · 限制 1 项")).toBeVisible();
  await click("撤销");
  await expect(btn(p, "数值门槛")).toBeVisible();
  await click("重做");
  await click("编辑数值门槛");
  await click("新增门槛");
  await input(p, "门槛项合围").check();
  await expect(alert).toContainText("相同门槛重复");
  await click("取消");
  await panel(p, "规则数据");
  await p.locator(".tableRail button").filter({ hasText: "技艺成果" }).click();
  await expect(p.getByText(/先解除.*数值门槛 · 进阶技艺/)).toBeVisible();
  await expect(btn(p, "归档记录")).toBeDisabled();
  const file = info.outputPath("gate.trpgproject");
  await download(p, "备份工程", file);
  const d = unpackProject(readFileSync(file)).def;
  expect(d.manifest.specVersion).toBe("0.2.14");
  const f = selection(d, "advanced")!;
  expect(f.prerequisites).toHaveLength(6);
  expect(f.thresholds).toEqual([
    {
      rows: ["circle"],
      test: { type: "record", source: "move", op: "gte", value: 1 },
      hint: "需要行动",
    },
  ]);
  await click("返回工程列表");
  await p.getByLabel("选择工程或 MOD").setInputFiles(file);
  await click("试跑");
  await p.getByLabel("角色名", { exact: true }).fill("小满");
  await option(p, "结绳").click();
  await option(p, "寻迹").click();
  await click("下一步");
  await expect(option(p, "合围")).toContainText("选前 1");
  await option(p, "合围").click();
  await expect(option(p, "合围")).toContainText("选前 1");
});
test("Narrow and landscape screens keep all numeric controls, source changes, cancellation and removal usable", async ({
  page: p,
}) => {
  const click = (s: string) => btn(p, s).click();
  await learn(p);
  const dialog = editor(p);
  await expect(dialog).toContainText("参考范围 10 至 14");
  await click("只看已选");
  await expect(dialog.locator(".exclusiveChoice")).toHaveCount(1);
  await input(p, "选择数值门槛").selectOption("1");
  await expect(input(p, "门槛依据")).toHaveValue("roll");
  await input(p, "选择数值门槛").selectOption("2");
  await expect(input(p, "门槛依据")).toHaveValue("remaining");
  await click("新增门槛");
  await input(p, "门槛依据").selectOption("roll");
  await input(p, "比较值").fill("4");
  await dialog.getByLabel("全选当前 5 项").check();
  await expect(dialog.getByRole("alert")).toContainText("重复");
  await input(p, "比较方式").selectOption("gt");
  await expect(dialog.getByRole("alert")).toContainText("掷出 1 点时无法选满");
  await dialog.getByLabel(/给玩家的补充提示/).fill("行".repeat(100));
  for (const [width, height] of [
    [320, 650],
    [375, 810],
    [520, 745],
    [580, 790],
    [600, 820],
    [610, 710],
    [812, 375],
    [1280, 900],
  ]) {
    await p.setViewportSize({ width, height });
    for (const el of [
      dialog,
      dialog.locator(".rollSetBody"),
      dialog.locator("footer"),
      dialog.locator(".characterCondition"),
    ]) {
      expect(
        await el.evaluate((x) => x.scrollWidth - x.clientWidth),
        String(width),
      ).toBeLessThanOrEqual(1);
    }
    if (height >= 525) await expect(btn(p, "应用数值门槛")).toBeInViewport();
  }
  await p.keyboard.press("Escape");
  await click("编辑数值门槛");
  await expect(input(p, "选择数值门槛").locator("option")).toHaveCount(3);
  for (let i = 0; i < 3; i++) await click("移除此条");
  await expect(dialog).toContainText("解除本列表的全部数值门槛");
  await click("应用数值门槛");
  await expect(btn(p, "数值门槛")).toBeVisible();
  await click("撤销");
  await expect(btn(p, "编辑数值门槛")).toBeVisible();
});
test("Missing numerical sources give author guidance and never change a saved project", async ({
  page: p,
}) => {
  const project = sample("前置条件");
  project.def.tables.collections = project.def.tables.collections?.filter(
    (t) => t.kind === "records",
  );
  project.def.rules.effects = [];
  delete project.def.model.sheet;
  await openProject(p, project);
  await panel(p, "页面布局");
  await btn(p, "数值门槛").click();
  await expect(editor(p)).toContainText("请先添加数值项");
  await expect(btn(p, "新增门槛")).toBeDisabled();
  await expect(btn(p, "应用数值门槛")).toBeDisabled();
  await btn(p, "取消").click();
  await expect(btn(p, "数值门槛")).toBeEnabled();
});
test("A skill losing its own requirement after a refund pauses and a replacement is exported with the kept die to PDF", async ({
  page: p,
}) => {
  const click = (s: string) => btn(p, s).click();
  await openStarter(p, "数值门槛");
  await panel(p, "PDF 映射");
  await p
    .getByLabel("添加 PDF 模板")
    .setInputFiles("examples/journey/record.pdf");
  for (const [id, key] of Object.entries({
    "Hero.Name": "name",
    "Hero.Story": "talents",
    "Hero.Inspiration": "force",
    "Hero.Observer": "talents:lift",
    "Skill.Observe": "sense",
    "Skill.Note": "check",
  }))
    await p.getByLabel("绑定 " + id).selectOption(key);
  await click("试跑");
  await prepare(p, "5 2");
  await expect(option(p, "留力")).toBeDisabled();
  await expect(option(p, "留力")).toContainText("余额 ≥ 2 · 当前 1");
  await option(p, "负重").click();
  await option(p, "远望").click();
  await expect(option(p, "负重")).toContainText("选前 13");
  await click("上一步");
  await click("重掷");
  await click("确认重掷");
  await click("减少力量");
  await click("下一步");
  await expect(p.locator(".pausedPicks")).toContainText("已暂停 1 项");
  const details = p.locator(".thresholdList");
  await expect(details.locator("li")).toHaveCount(0);
  await details.locator("summary").click();
  await expect(details.locator("li")).toHaveCount(3);
  await expect(details).toContainText("未达标 · 力量 ≥ 13 · 选前 12");
  await expect(details).toContainText("已达标 · 旅途骰点 ≥ 4 · 当前 5");
  await expect(details).toContainText("已达标 · 训练点余额 ≥ 2 · 当前 2");
  await click("上一步");
  await click("增加力量");
  await click("下一步");
  await expect(p.locator(".pausedPicks")).toHaveCount(0);
  await expect(option(p, "负重")).toHaveAttribute("aria-pressed", "true");
  await click("上一步");
  await click("减少力量");
  await click("下一步");
  await click("移除暂停项负重");
  await option(p, "留力").click();
  await click("下一步");
  await click("完成试跑");
  const card = p.locator(".characterCard");
  await expect(card).toContainText("远望、留力");
  await expect(card).toContainText(/力量\s*12/);
  await expect(card).toContainText(/察觉\s*4/);
  await click("测试导出 PDF");
  const file = "output/studio/thresholds.pdf";
  await download(p, "下载 PDF", file);
  const form = (await PDFDocument.load(readFileSync(file))).getForm();
  for (const [id, value] of Object.entries({
    "Hero.Name": "清野",
    "Hero.Story": "远望、留力",
    "Hero.Inspiration": "12",
    "Skill.Observe": "4",
    "Skill.Note": "5",
  }))
    expect(form.getTextField(id).getText()).toBe(value);
  expect(form.getCheckBox("Hero.Observer").isChecked()).toBe(false);
});
test("Editing from a saved card protects original dice and suspended choices over refresh, import and rollback", async ({
  page: p,
  browser,
}, info) => {
  const click = (s: string) => btn(p, s).click(),
    errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await openStarter(p, "数值门槛");
  await panel(p, "工程信息");
  await p.getByLabel("许可").fill("Apache-2.0");
  const file = info.outputPath("skill.trpgmod");
  await download(p, "导出 MOD", file);
  expect((await loadMod(readFileSync(file))).manifest.specVersion).toBe(
    "0.2.14",
  );
  await click("安装到本机");
  await click("确认安装");
  await click("开始车卡");
  await prepare(p);
  await option(p, "负重").click();
  await option(p, "稳步").click();
  await click("下一步");
  await click("保存角色");
  await expect(p.locator(".characterCard")).toContainText("负重、稳步");
  await expect(p.locator(".characterCard")).toContainText(/力量\s*14/);
  await click("编辑角色");
  const steps = p.getByRole("navigation", { name: "跳转到编辑步骤" });
  await steps.getByRole("button", { name: /选择技艺/ }).click();
  await expect(option(p, "负重")).toHaveAttribute("aria-pressed", "true");
  await steps.getByRole("button", { name: /训练准备/ }).click();
  await click("减少力量");
  await click("下一步");
  await expect(p.locator(".pausedPicks")).toContainText("已暂停 1 项");
  await p.reload();
  await p.setViewportSize({ width: 320, height: 800 });
  await expect(p.locator(".pausedPicks")).toContainText("选前 12");
  await p.locator(".thresholdList summary").click();
  await expect(p.locator(".thresholdList li")).toHaveCount(3);
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1);
  await click("移除暂停项负重");
  await option(p, "留力").click();
  await click("下一步");
  await click("保存为 V2");
  await expect(p.locator(".characterCard")).toContainText("稳步、留力");
  await click("返回工作区");
  await click("角色仓库");
  await click("备份角色");
  const backup = info.outputPath("skill.trpgchar");
  await download(p, "完整备份（含规则包）", backup);
  const saved = unpackCharacter(readFileSync(backup));
  await verifyBackup(saved, readFileSync(file));
  expect(saved.draft.picks?.talents).toEqual(["walk", "calm"]);
  expect(saved.history?.ancestors).toHaveLength(1);
  expect(saved.draft.rolls).toHaveLength(1);
  const fresh = await browser.newPage({
    viewport: { width: 360, height: 820 },
  });
  fresh.on("pageerror", (e) => errors.push(e.message));
  await fresh.goto(new URL("/", p.url()).href);
  await expect(btn(fresh, "导入角色")).toBeEnabled();
  await fresh.getByLabel("角色档文件").setInputFiles(backup);
  await btn(fresh, "确认导入副本").click();
  await fresh.getByRole("button", { name: /清野/ }).first().click();
  await expect(fresh.locator(".characterCard")).toContainText("稳步、留力");
  await btn(fresh, "版本历史").click();
  await fresh.locator(".versionRow").filter({ hasText: "初始版本" }).click();
  fresh.once("dialog", (d) => d.accept());
  await btn(fresh, "恢复为 V3").click();
  await expect(fresh.locator(".characterCard")).toContainText("负重、稳步");
  await expect(fresh.locator(".characterCard")).toContainText(/力量\s*14/);
  await fresh.close();
  expect(errors).toEqual([]);
});
test("A mandatory list with too few eligible rows warns on the training page and recovers without losing the roll", async ({
  page: p,
}) => {
  const project = sample(),
    f = selection(project.def, "talents")!;
  f.thresholds = [
    {
      rows: ["lift", "look", "walk", "camp"],
      test: { type: "record", source: "force", op: "gte", value: 13 },
    },
  ];
  await openProject(p, project);
  const click = (s: string) => btn(p, s).click();
  await click("试跑");
  await p.getByLabel("试跑骰点").selectOption("low");
  await p.getByLabel("角色名", { exact: true }).fill("清野");
  await click("掷骰");
  await expect(p.locator(".quotaPending").first()).toContainText(
    "当前最多可选 1 项",
  );
  await p.getByLabel("给力量分配点数").fill("3");
  await expect(p.locator(".quotaPending")).toHaveCount(0);
  await click("下一步");
  await option(p, "负重").click();
  await option(p, "扎营").click();
  await click("下一步");
  await click("完成试跑");
  await expect(p.locator(".characterCard")).toContainText("负重、扎营");
  await expect(p.locator(".characterCard")).toContainText(/旅途骰点\s*1/);
});
