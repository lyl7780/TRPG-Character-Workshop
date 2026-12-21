import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import {
  btn,
  panel,
  download,
  studioServer,
  openStarter,
  table,
  paste,
} from "./studioHelpers";
import { starterProject, starters } from "../src/studio/start";
import { packProject, unpackProject } from "../src/studio/project";
import { sourceTable, selection } from "../src/data";
import { createRollSet } from "../src/studio/components";
import { deckFields } from "../src/deck";
import { loadMod } from "../src/loader";
import { unpackCharacter, verifyBackup } from "../src/backup";

studioServer();
const sample = () =>
  starterProject(starters.find((s) => s.name === "无放回抽取")!);
const cards = (p: Page) => p.locator(".deckCard strong");
const queue = (p: Page) => p.getByRole("textbox", { name: "待用抽牌位置" });
const mode = (p: Page) => p.getByLabel("试跑抽牌");
const editor = (p: Page) => p.getByRole("dialog", { name: "无放回抽取" });
const hero = (p: Page) =>
  p.getByRole("textbox", { name: "角色名", exact: true });
const deal = async (p: Page, order = "1 1 1") => {
  await btn(p, "试跑").click();
  await hero(p).fill("夏林");
  await mode(p).selectOption("fixed");
  await queue(p).fill(order);
  await btn(p, "抽取 2 张").click();
};
const redraw = async (p: Page) => {
  await btn(p, "重抽").click();
  await btn(p, "确认重抽").click();
};
async function openProject(p: Page, project: ReturnType<typeof sample>) {
  await p.goto("/#/studio");
  await p.getByLabel("选择工程或 MOD").setInputFiles({
    name: "deck.trpgproject",
    mimeType: "application/octet-stream",
    buffer: Buffer.from(packProject(project)),
  });
  await expect(p.locator(".studioRail")).toBeVisible();
}
const allow = async (p: Page) => {
  await panel(p, "工程信息");
  await p.getByLabel("许可").fill("Apache-2.0");
};
const install = async (p: Page) => {
  for (const s of ["安装到本机", "确认安装", "开始车卡"])
    await btn(p, s).click();
  await hero(p).fill("夏林");
};

test("Build a deck from an empty project, undo and restore, switch to manual and back without losing the table", async ({
  page: p,
}, info) => {
  const click = (s: string) => btn(p, s).click();
  await p.goto("/#/studio");
  await click("新建空白工程");
  await panel(p, "规则数据");
  await table(p, "路径牌");
  await paste(p, "溪流\n石径\n水桥");
  await click("无放回抽取");
  const form = editor(p),
    count = form.getByLabel("每次抽取张数"),
    retries = form.getByLabel("允许整手重抽次数"),
    preview = form.getByRole("status");
  await form.getByLabel("抽牌名称").fill("沿路见闻");
  await count.fill("121");
  await expect(btn(p, "创建抽牌")).toBeDisabled();
  await count.fill("2");
  await retries.fill("-1");
  await expect(form.getByRole("alert")).toContainText("重抽次数");
  await retries.fill("3");
  await expect(preview).toContainText("本次抽 2 张，抽后剩 1 张");
  await form.getByLabel("试算余牌").fill("1");
  await expect(preview).toContainText("取完即止");
  await click("查看空堆");
  await expect(preview).toContainText("牌堆已空");
  await form.getByLabel("牌堆用尽").selectOption("shuffle");
  await expect(preview).toContainText("洗回全部 3 张");
  await click("恢复满堆");
  await form.getByLabel("牌堆范围").selectOption("field");
  for (const [width, height] of [
    [320, 568],
    [680, 366],
    [1366, 900],
  ]) {
    await p.setViewportSize({ width, height });
    for (const area of [form, form.locator(".rollSetBody")])
      expect(
        await area.evaluate((n) => n.scrollWidth - n.clientWidth),
      ).toBeLessThanOrEqual(1);
    await expect(btn(p, "创建抽牌")).toBeVisible();
  }
  await click("创建抽牌");
  await expect(btn(p, "编辑抽牌")).toBeVisible();
  await click("撤销");
  await expect(btn(p, "编辑抽牌")).toHaveCount(0);
  await click("重做");
  await panel(p, "页面布局");
  await expect(btn(p, "编辑抽牌")).toBeVisible();
  const file = info.outputPath("roads.trpgproject");
  await download(p, "备份工程", file);
  const { def } = unpackProject(readFileSync(file));
  expect(deckFields(def)).toMatchObject([
    {
      label: "沿路见闻",
      maxSelections: 2,
      required: true,
      deck: { scope: "field", empty: "shuffle", redraws: 3 },
    },
  ]);
  expect(def.pages[0].components).toHaveLength(1);
  await click("改为手动选择");
  await expect(p.getByLabel("选择方式")).toHaveValue("many");
  await click("无放回抽取");
  await retries.fill("3");
  await click("应用抽牌");
  await click("试跑");
  await mode(p).selectOption("low");
  const hand = p.locator(".deckPanel");
  await expect(hand).toContainText("最多可整手重抽 1 次");
  await click("抽取 2 张");
  await expect(cards(p)).toHaveText(["溪流", "石径"]);
  await expect(hand).toContainText("还可重抽 1 次");
  await click("重抽");
  await expect(hand).toContainText("抽取 1 张");
  await click("确认重抽");
  await expect(cards(p)).toHaveText(["水桥"]);
  await expect(btn(p, "重抽")).toHaveCount(0);
  await click("完成试跑");
  await expect(p.getByText("试跑完成")).toBeVisible();
});
test("A bad position never spends a partial hand, cancelling a redraw keeps it and restarting returns used positions", async ({
  page: p,
}) => {
  const click = (s: string) => btn(p, s).click();
  await openStarter(p, "无放回抽取");
  await deal(p, "1 4 3");
  await expect(
    p.getByText(/本次第 2 张需要 1 至 3 的位置.*抽牌位置/),
  ).toBeVisible();
  await expect(queue(p)).toHaveValue("1 4 3");
  await expect(cards(p)).toHaveCount(0);
  await expect(p.locator(".deckHeading")).toContainText("剩余 4 / 4 张");
  await queue(p).fill("4 2 2 9");
  await click("抽取 2 张");
  await expect(cards(p)).toHaveText(["毯子", "绳索"]);
  await click("重抽");
  await click("保留手牌");
  await expect(queue(p)).toHaveValue("2 9");
  await click("下一步");
  await expect(p.locator(".deckHeading")).toContainText("剩余 2 / 4 张");
  await click("抽取 2 张");
  await expect(cards(p)).toHaveText(["水壶", "风灯"]);
  await expect(queue(p)).toHaveValue("9");
  await click("下一步");
  await expect(p.getByText("补给入袋").first()).toBeVisible();
  await click("下一步");
  await click("完成试跑");
  const card = p.locator(".characterCard");
  await expect(card).toContainText(/行装\s*10/);
  await expect(card).toContainText("水壶、风灯");
  await click("返回编辑器");
  await click("试跑");
  await click("复测上次试跑");
  await expect(card).toContainText("毯子、绳索");
  await click("重新开始");
  await expect(queue(p)).toHaveValue("4 2 2 9");
  await expect(cards(p)).toHaveCount(0);
});
test("Change the later field to refill on exhaustion or use its own stock, link to it from the table", async ({
  page: p,
}) => {
  const click = (s: string) => btn(p, s).click();
  await openStarter(p, "无放回抽取");
  await panel(p, "规则数据");
  await click("无放回抽取");
  await editor(p).getByRole("button", { name: "沿途补给" }).click();
  await expect(p.getByLabel("页面标题")).toHaveValue("抵达驿站");
  await click("编辑抽牌");
  await expect(editor(p)).toContainText("与「行前装备」共用余牌");
  const remaining = editor(p).getByRole("group", { name: "首次到达时的余牌" });
  await expect(remaining.getByRole("button")).toHaveText(["0 张", "2 张"]);
  await expect(editor(p).getByLabel("试算余牌")).toHaveValue("2");
  await remaining.getByRole("button", { name: "0 张" }).click();
  await expect(editor(p).getByRole("status")).toContainText("牌堆已空");
  await editor(p).getByLabel("牌堆用尽").selectOption("shuffle");
  await expect(editor(p).getByRole("status")).toContainText("洗回全部 4 张");
  await click("应用抽牌");
  await deal(p, "1 1 1 1 1");
  await redraw(p);
  await click("下一步");
  await click("洗回并抽取 2 张");
  await expect(cards(p)).toHaveText(["风灯", "绳索"]);
  await expect(p.locator(".deckHeading")).toContainText(
    "第 2 轮 · 剩余 2 / 4 张",
  );
  await click("编辑本页");
  await click("编辑抽牌");
  await editor(p).getByLabel("牌堆范围").selectOption("field");
  await click("应用抽牌");
  await deal(p, "1 1 1 1");
  await click("下一步");
  await expect(p.locator(".deckPanel")).toContainText("本字段独立牌堆");
  await click("抽取 2 张");
  await expect(cards(p)).toHaveText(["风灯", "绳索"]);
  await expect(p.locator(".deckHeading")).toContainText(
    "第 1 轮 · 剩余 2 / 4 张",
  );
  await click("下一步");
  await click("下一步");
  await click("完成试跑");
  await expect(p.locator(".characterCard")).toContainText(/行装\s*6/);
});
test("A mixed trial deals, rolls and retries from the same fixed sequence with visible columns only", async ({
  page: p,
}) => {
  const click = (s: string) => btn(p, s).click();
  const project = sample(),
    d = project.def,
    table = sourceTable(d, "kit")!;
  table.columns.push(
    { id: "code", label: "编号", type: "integer" },
    { id: "internal", label: "内部值", type: "integer", shown: false },
  );
  table.rows.forEach((r, i) => (r.values = { code: i + 1, internal: 20 + i }));
  createRollSet(d, "outfit", [{ name: "天气" }], "1d6", 1, false);
  await openProject(p, project);
  await click("试跑");
  await p.getByLabel("骰点和抽牌").selectOption("fixed");
  const mixed = p.getByRole("textbox", { name: "待用骰面和位置" });
  await mixed.fill("1 1 5 2 4");
  await click("抽取 2 张");
  const first = p.locator(".deckCard").first();
  await expect(first).toContainText("编号");
  await expect(first).not.toContainText("内部值");
  await click("掷骰");
  await expect(p.locator(".rollPanel")).toContainText("5");
  await redraw(p);
  await expect(cards(p)).toHaveText(["毯子", "水壶"]);
  await expect(mixed).toHaveValue("4");
  await click("重新开始");
  await expect(mixed).toHaveValue("1 1 5 2 4");
});
test("An empty stop exports only the adopted hand to a fillable PDF and clears obsolete checkboxes and text", async ({
  page: p,
}) => {
  const click = (s: string) => btn(p, s).click();
  await openStarter(p, "无放回抽取");
  await panel(p, "PDF 映射");
  await p
    .getByLabel("添加 PDF 模板")
    .setInputFiles("examples/journey/record.pdf");
  for (const [id, key] of Object.entries({
    "Hero.Name": "name",
    "Hero.Story": "kit",
    "Hero.Inspiration": "load",
    "Hero.Observer": "kit:lamp",
    "Skill.Observe": "kit",
    "Skill.Note": "cache",
  }))
    await p.getByLabel("绑定 " + id).selectOption(key);
  await p.setViewportSize({ width: 320, height: 760 });
  await deal(p);
  await redraw(p);
  await expect(cards(p)).toHaveText(["水壶", "毯子"]);
  await p.locator(".handHistory summary").click();
  await expect(p.locator(".handHistory")).toContainText(
    /已弃置\s*风灯、绳索.*采用\s*水壶、毯子/,
  );
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1);
  await click("下一步");
  await expect(p.locator(".deckHeading")).toContainText("剩余 0 / 4 张");
  await click("确认空堆");
  await expect(p.locator(".deckPanel")).toContainText("未获得任何牌");
  await click("下一步");
  await expect(p.getByText("驿站已空").first()).toBeVisible();
  await click("下一步");
  await click("完成试跑");
  const card = p.locator(".characterCard");
  await expect(card).toContainText("水壶、毯子");
  await expect(card).not.toContainText("风灯");
  await expect(card).toContainText(/行装\s*7/);
  await click("测试导出 PDF");
  const file = "output/studio/deck.pdf";
  await download(p, "下载 PDF", file);
  const form = (await PDFDocument.load(readFileSync(file))).getForm();
  for (const [id, value] of Object.entries({
    "Hero.Name": "夏林",
    "Hero.Story": "水壶、毯子",
    "Hero.Inspiration": "7",
    "Skill.Observe": "水壶、毯子",
    "Skill.Note": "",
  }))
    expect(form.getTextField(id).getText() ?? "").toBe(value);
  expect(form.getCheckBox("Hero.Observer").isChecked()).toBe(false);
});
test("DICE-04 draws the only card, keeps zero after refresh and takes the unfilled branch without a second bonus", async ({
  page: p,
}) => {
  const click = (s: string) => btn(p, s).click();
  const project = sample(),
    d = project.def;
  sourceTable(d, "kit")!.rows.splice(1);
  d.rules.effects = d.rules.effects.filter((e) => e.source === "lamp");
  delete selection(d, "kit")!.maxSelections;
  await openProject(p, project);
  await allow(p);
  await install(p);
  await expect(p.locator(".deckPanel")).toContainText("抽空后不能重抽");
  await click("抽取 1 张");
  await expect(cards(p)).toHaveText(["风灯"]);
  await expect(btn(p, "重抽")).toHaveCount(0);
  await click("下一步");
  await p.reload();
  await expect(p.locator(".deckHeading")).toContainText("剩余 0 / 1 张");
  await click("确认空堆");
  await p.reload();
  await expect(p.locator(".deckPanel")).toContainText("已确认空堆");
  await click("下一步");
  await expect(p.getByText("驿站已空").first()).toBeVisible();
  await click("下一步");
  await click("保存角色");
  const card = p.locator(".characterCard");
  await expect(card).toContainText(/行装\s*1/);
  await expect(card).toContainText("风灯");
  await click("角色资料");
  await expect(p.locator(".deckOverview .handHistory")).toHaveCount(2);
  await p.locator(".deckOverview .handHistory summary").last().click();
  await expect(p.locator(".deckOverview")).toContainText("未抽到记录");
});
test("Jump, edit, backup, cross-browser profile import and version restore keep both hands and their shared remainder", async ({
  page: p,
  browser,
}, info) => {
  const click = (s: string) => btn(p, s).click(),
    errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await openStarter(p, "无放回抽取");
  await allow(p);
  const file = info.outputPath("deck.trpgmod");
  await download(p, "导出 MOD", file);
  expect((await loadMod(readFileSync(file))).manifest.specVersion).toBe(
    "0.2.16",
  );
  await install(p);
  await click("抽取 2 张");
  await expect(cards(p)).toHaveCount(2);
  const kit = await cards(p).allTextContents();
  await click("下一步");
  await p.reload();
  await expect(p.locator(".deckHeading")).toContainText("剩余 2 / 4 张");
  await click("抽取 2 张");
  await expect(cards(p)).toHaveCount(2);
  const cache = await cards(p).allTextContents();
  expect(new Set([...kit, ...cache]).size).toBe(4);
  await click("下一步");
  await click("下一步");
  await click("保存角色");
  const card = p.locator(".characterCard");
  await expect(card).toContainText(kit.join("、"));
  await expect(card).toContainText(cache.join("、"));
  await click("编辑角色");
  const steps = p.getByRole("navigation", { name: "跳转到编辑步骤" });
  await steps.getByRole("button", { name: /抵达驿站/ }).click();
  await expect(cards(p)).toHaveText(cache);
  await steps.getByRole("button", { name: /出发准备/ }).click();
  await p.reload();
  await expect(cards(p)).toHaveText(kit);
  await expect(p.locator(".deckPanel")).toContainText(
    "正式角色的抽牌结果已锁定",
  );
  await expect(btn(p, "重抽")).toHaveCount(0);
  await hero(p).fill("秋林");
  await steps.getByRole("button", { name: /核对成果/ }).click();
  await click("保存为 V2");
  await expect(card).toContainText("秋林");
  await expect(card).toContainText(cache.join("、"));
  await click("返回工作区");
  await click("角色仓库");
  await click("备份角色");
  const path = info.outputPath("deck.trpgchar");
  await download(p, "完整备份（含规则包）", path);
  const saved = unpackCharacter(readFileSync(path));
  await verifyBackup(saved, readFileSync(file));
  expect(saved.draft.snapshot.values).toMatchObject({
    kit: kit.join("、"),
    cache: cache.join("、"),
    load: 10,
  });
  expect(saved.draft.draws).toHaveLength(2);
  expect(saved.history?.ancestors).toHaveLength(1);
  const fresh = await browser.newPage({
    viewport: { width: 360, height: 800 },
  });
  fresh.on("pageerror", (e) => errors.push(e.message));
  await fresh.goto(new URL("/", p.url()).href);
  await expect(btn(fresh, "导入角色")).toBeEnabled();
  await fresh.getByLabel("角色档文件").setInputFiles(path);
  await btn(fresh, "确认导入副本").click();
  await fresh.getByRole("button", { name: /秋林/ }).first().click();
  await expect(fresh.locator(".characterCard")).toContainText(kit.join("、"));
  await btn(fresh, "版本历史").click();
  await fresh.locator(".versionRow").filter({ hasText: "初始版本" }).click();
  fresh.once("dialog", (d) => d.accept());
  await btn(fresh, "恢复为 V3").click();
  await expect(fresh.locator(".characterCard")).toContainText("夏林");
  await expect(fresh.locator(".characterCard")).toContainText(cache.join("、"));
  await fresh.close();
  expect(errors).toEqual([]);
});
