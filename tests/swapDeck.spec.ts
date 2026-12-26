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
import { compile, packProject, unpackProject } from "../src/studio/project";
import { packCases } from "../src/studio/caseArchive";
import { makeExercise, swapping } from "../examples/cases/mechanisms";
import { deckFields } from "../src/deck";
import { loadMod } from "../src/loader";
import { unpackCharacter, verifyBackup } from "../src/backup";

studioServer();
const editor = (p: Page) => p.getByRole("dialog", { name: "无放回抽取" });
const hero = (p: Page) =>
  p.getByRole("textbox", { name: "角色名", exact: true });
const cards = (p: Page) => p.locator(".deckCard strong");
const queue = (p: Page) => p.getByRole("textbox", { name: "待用抽牌位置" });
const first = "换掉这张 · 第 1 张 · 紫晶";
const second = "换掉这张 · 第 2 张 · 月石";
async function press(p: Page, ...labels: string[]) {
  for (const label of labels) await btn(p, label).click();
}
async function fixed(p: Page, input = "1 1 4 1") {
  await press(p, "试跑");
  await hero(p).fill("玉衡");
  await p.getByLabel("试跑抽牌").selectOption("fixed");
  await queue(p).fill(input);
  await press(p, "抽取 2 张");
}
async function fits(p: Page, selector: string) {
  const overflow = await p
    .locator(selector)
    .evaluateAll((nodes) => nodes.map((n) => n.scrollWidth - n.clientWidth));
  expect(overflow.length).toBeGreaterThan(0);
  expect(Math.max(...overflow)).toBeLessThanOrEqual(1);
}

test("edit, validate, preview and undo the exchange mode, without changing other fields in the shared stock", async ({
  page: p,
}, info) => {
  await openStarter(p, "加权抽取");
  await panel(p, "页面布局");
  await press(p, "编辑抽牌");
  const box = editor(p);
  const mode = box.getByLabel("重抽方式");
  await expect(mode).toHaveValue("hand");
  await mode.selectOption("single");
  await box.getByLabel("每次抽取张数").fill("1");
  await expect(box.getByRole("alert")).toContainText("至少 2 张");
  await expect(btn(p, "应用抽牌")).toBeDisabled();
  await box.getByLabel("每次抽取张数").fill("2");
  await box.getByLabel("允许单张换牌次数").fill("0");
  await expect(box.getByRole("alert")).toContainText("至少 1 次");
  await mode.selectOption("either");
  await box.getByLabel("共用重抽次数").fill("3");
  const preview = box.locator(".deckPreview");
  await expect(preview).toContainText("本轮最多可单张换牌 1 次");
  await box.getByLabel("试算余牌").fill("2");
  await expect(preview).toContainText("抽后没有余牌");
  await press(p, "恢复满堆");
  await expect(box).toContainText("两种操作共用次数");
  for (const [width, height] of [
    [320, 568],
    [390, 838],
    [660, 360],
    [1360, 1300],
  ]) {
    await p.setViewportSize({ width, height });
    await fits(p, ".deckEditor, .deckEditor .rollSetBody, .deckPreview");
  }
  await mode.selectOption("single");
  await press(p, "应用抽牌");
  const snapshot = async () => {
    const file = info.outputPath("change.trpgproject");
    await download(p, "备份工程", file);
    return unpackProject(readFileSync(file)).def;
  };
  const d = await snapshot();
  expect(d.manifest.specVersion).toBe("0.2.20");
  const [a, b] = deckFields(d);
  expect(a.deck).toMatchObject({
    redraws: 3,
    redrawMode: "single",
    weightColumn: "chance",
  });
  expect(b.deck).not.toHaveProperty("redrawMode");
  await press(p, "撤销");
  expect((await snapshot()).manifest.specVersion).toBe("0.2.18");
  await press(p, "重做");
  expect(deckFields(await snapshot())).toEqual([a, b]);
  await fixed(p, "6 6 8");
  await expect(btn(p, "整手重抽")).toHaveCount(0);
  await expect(p.locator(".deckFoot")).toContainText("还可单张换牌 1 次");
  await press(p, "换掉这张 · 第 1 张 · 海玻璃", "确认换牌");
  await expect(cards(p)).toHaveText(["贝壳", "琥珀"]);
  await expect(queue(p)).toHaveValue("8");
  await expect(p.locator(".deckFoot")).toContainText("本轮余牌已空");
  await expect(p.locator(".swapCard")).toHaveCount(0);
  await p.locator(".handHistory summary").click();
  await expect(p.locator(".handHistory")).toContainText(
    /补牌权重位置\s*·\s*自动/,
  );
});

test("cancel in place, reject an invalid draw and complete the weighted example with a stable ordered hand on mobile", async ({
  page: p,
}) => {
  await openStarter(p, "单张换牌");
  await fixed(p, "1 1 5 1");
  const deck = p.locator(".deckPanel");
  await expect(cards(p)).toHaveText(["紫晶", "月石"]);
  await press(p, second);
  await expect(btn(p, "保留这张")).toBeFocused();
  await p.keyboard.press("Escape");
  await expect(btn(p, "确认换牌")).toHaveCount(0);
  await press(p, first);
  await expect(btn(p, second)).toBeDisabled();
  await expect(btn(p, "整手重抽")).toHaveCount(0);
  for (const [width, height] of [
    [320, 568],
    [390, 838],
    [650, 360],
    [1280, 1000],
  ]) {
    await p.setViewportSize({ width, height });
    await fits(p, ".deckPanel, .deckCard, .deckConfirm, .deckFoot");
    expect(
      await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(1);
    if (width === 390 || width === 1280)
      await deck.screenshot({
        path:
          "output/studio/swap-card" + (width === 390 ? "-mobile" : "") + ".png",
      });
  }
  await press(p, "保留这张", "整手重抽", "保留手牌");
  await expect(queue(p)).toHaveValue("5 1");
  await expect(deck).toContainText("换牌或重抽还可用 2 次");
  await press(p, first, "确认换牌");
  await expect(p.getByText(/本次第 1 张需要 1 至 4 的权重位置/)).toBeVisible();
  await expect(queue(p)).toHaveValue("5 1");
  await expect(cards(p)).toHaveText(["紫晶", "月石"]);
  await expect(deck).toContainText("剩余 3 / 5 张");
  await queue(p).fill("4 1");
  await press(p, first, "确认换牌");
  await expect(cards(p)).toHaveText(["黑曜", "月石"]);
  await expect(deck).toContainText("换牌或重抽还可用 1 次");
  await expect(queue(p)).toHaveValue("1");
  await press(p, second, "确认换牌");
  await expect(cards(p)).toHaveText(["黑曜", "白玉"]);
  await expect(deck).toContainText("重抽次数已用完");
  await expect(p.locator(".swapCard")).toHaveCount(0);
  await expect(btn(p, "整手重抽")).toHaveCount(0);
  await deck.locator(".handHistory summary").click();
  await expect(deck).toContainText(/第 1 张\s*·\s*紫晶 → 黑曜/);
  await expect(deck).toContainText(/第 2 张\s*·\s*月石 → 白玉/);
  await expect(deck).toContainText(/补牌权重位置\s*·\s*4/);
  await deck.screenshot({ path: "output/studio/swap-history.png" });
  await p.setViewportSize({ width: 320, height: 720 });
  await fits(p, ".deckPanel, .deckCard, .handHistory");
  await press(p, "下一步", "抽取 1 张");
  await expect(cards(p)).toHaveText(["青金"]);
  await expect(queue(p)).toHaveValue("");
  await press(p, "下一步", "完成试跑");
  const card = p.locator(".characterCard");
  await expect(card).toContainText("黑曜、白玉");
  await expect(card).toContainText(/光泽\s*12/);
  await expect(card).not.toContainText(/月石|紫晶/);
});

test("shares chances with a whole redraw and stops a saved case before the first newly disallowed swap", async ({
  page: p,
}) => {
  await openStarter(p, "单张换牌");
  await fixed(p);
  await press(p, first, "确认换牌", "整手重抽", "确认重抽");
  await expect(cards(p)).toHaveText(["白玉", "青金"]);
  await expect(p.locator(".deckFoot")).toContainText("重抽次数已用完");
  await press(p, "下一步", "确认空堆", "下一步", "完成试跑");
  await expect(p.locator(".characterCard")).toContainText(/光泽\s*7/);
  await press(p, "试跑案例");
  await p.getByLabel("案例名称", { exact: true }).fill("先单张后整手");
  await press(p, "保存为案例", "全部复测");
  await expect(p.locator(".caseCounts")).toContainText("一致 1");
  await p
    .locator(".trialCases summary")
    .filter({ hasText: "步骤与随机结果" })
    .click();
  await expect(p.locator(".trialCases ol")).toContainText(
    "单张换牌 · 第 1 张 · 紫晶 → 黑曜",
  );
  await press(p, "关闭试跑案例", "返回编辑器");
  await panel(p, "页面布局");
  await press(p, "编辑抽牌");
  await editor(p).getByLabel("重抽方式").selectOption("hand");
  await press(p, "应用抽牌", "试跑", "试跑案例", "全部复测");
  await expect(p.locator(".caseCounts")).toContainText("中断 1");
  await expect(p.locator(".caseReview")).toContainText("不允许单张换牌");
  await press(p, "从停点继续");
  await expect(cards(p)).toHaveText(["紫晶", "月石"]);
  await expect(queue(p)).toHaveValue("4 1");
  await expect(p.locator(".swapCard")).toHaveCount(0);
  await press(p, "重抽", "确认重抽");
  await expect(cards(p)).toHaveText(["黑曜", "白玉"]);
});

test("maps only adopted records to the PDF after replay, including a checkbox for a discarded card", async ({
  page: p,
}) => {
  await openStarter(p, "单张换牌");
  await panel(p, "PDF 映射");
  await p
    .getByLabel("添加 PDF 模板")
    .setInputFiles("examples/journey/record.pdf");
  for (const [id, key] of Object.entries({
    "Hero.Name": "name",
    "Hero.Story": "pair",
    "Hero.Observer": "pair:violet",
    "Skill.Observe": "shine",
    "Skill.Note": "accent",
    "Hero.Inspiration": "shine",
  }))
    await p.getByLabel("绑定 " + id).selectOption(key);
  await fixed(p);
  await press(
    p,
    first,
    "确认换牌",
    second,
    "确认换牌",
    "下一步",
    "抽取 1 张",
    "下一步",
    "完成试跑",
  );
  await press(p, "返回编辑器", "试跑", "复测上次试跑");
  await expect(p.locator(".characterCard")).toContainText(/光泽\s*12/);
  await press(p, "测试导出 PDF");
  const path = "output/studio/swap.pdf";
  await download(p, "下载 PDF", path);
  const form = (await PDFDocument.load(readFileSync(path))).getForm();
  for (const [key, value] of Object.entries({
    "Hero.Name": "玉衡",
    "Hero.Story": "黑曜、白玉",
    "Skill.Observe": "12",
    "Skill.Note": "青金",
    "Hero.Inspiration": "12",
  }))
    expect(form.getTextField(key).getText()).toBe(value);
  expect(form.getCheckBox("Hero.Observer").isChecked()).toBe(false);
});

test("persists a random exchange through refresh and a separate browser profile, locking the unused opportunity in formal edits", async ({
  page: p,
  browser,
}, info) => {
  await openStarter(p, "单张换牌");
  await panel(p, "工程信息");
  await p.getByLabel("许可").fill("Apache-2.0");
  const file = info.outputPath("gems.trpgmod");
  await download(p, "导出 MOD", file);
  const mod = await loadMod(readFileSync(file));
  expect(mod.manifest.specVersion).toBe("0.2.20");
  await press(p, "安装到本机", "确认安装", "开始车卡");
  await hero(p).fill("白露");
  await press(p, "抽取 2 张");
  await expect(cards(p)).toHaveCount(2);
  const initial = await cards(p).allTextContents();
  await press(p, "换掉这张 · 第 2 张 · " + initial[1], "确认换牌");
  await expect(cards(p).nth(1)).not.toHaveText(initial[1]);
  const adopted = await cards(p).allTextContents();
  expect(adopted[0]).toBe(initial[0]);
  await p.reload();
  await expect(cards(p)).toHaveText(adopted);
  await expect(p.locator(".deckPanel")).toContainText("换牌或重抽还可用 1 次");
  await press(p, "下一步", "抽取 1 张");
  await expect(cards(p)).toHaveCount(1);
  const other = await cards(p).innerText();
  expect(new Set([...initial, adopted[1], other]).size).toBe(4);
  await press(p, "下一步", "保存角色");
  await expect(p.locator(".characterCard")).toContainText(adopted.join("、"));
  await press(p, "返回工作区", "角色仓库", "备份角色");
  const path = info.outputPath("gem.trpgchar");
  await download(p, "完整备份（含规则包）", path);
  const saved = unpackCharacter(readFileSync(path));
  await verifyBackup(saved, readFileSync(file));
  const [before, after] = saved.draft.draws!;
  expect(after.replaced).toBe(before.rows[1]);
  expect(after.rows[0]).toBe(before.rows[0]);
  expect(after.positions).toHaveLength(1);
  expect(after.tickets).toHaveLength(1);
  const fresh = await browser.newPage({
    viewport: { width: 360, height: 800 },
  });
  try {
    await fresh.goto(new URL("/", p.url()).href);
    await expect(btn(fresh, "导入角色")).toBeEnabled();
    await fresh.getByLabel("角色档文件").setInputFiles(path);
    await press(fresh, "确认导入副本");
    await fresh.getByRole("button", { name: /白露/ }).first().click();
    await expect(fresh.locator(".characterCard")).toContainText(
      adopted.join("、"),
    );
    await press(fresh, "编辑角色");
    const steps = fresh.getByRole("navigation", { name: "跳转到编辑步骤" });
    await steps.getByRole("button", { name: /添加配石/ }).click();
    await expect(cards(fresh)).toHaveText([other]);
    await steps.getByRole("button", { name: /挑选主石/ }).click();
    await expect(cards(fresh)).toHaveText(adopted);
    await expect(fresh.locator(".deckPanel")).toContainText(
      "正式角色的抽牌结果已锁定",
    );
    await expect(fresh.locator(".swapCard")).toHaveCount(0);
    await expect(btn(fresh, "整手重抽")).toHaveCount(0);
    await fresh.locator(".handHistory summary").click();
    await expect(fresh.locator(".handHistory")).toContainText(
      initial[1] + " → " + adopted[1],
    );
  } finally {
    await fresh.close();
  }
});

const names = ["紫晶", "月石", "白玉", "青金", "黑曜"];
const ids = ["violet", "moon", "jade", "lapis", "obsidian"];
async function checkGemCard(
  file: string,
  person: string,
  main: string[],
  accent: string,
) {
  const sheet = (await PDFDocument.load(readFileSync(file))).getForm();
  expect(sheet.getFields()).toHaveLength(14);
  const sum = [...main, accent].reduce(
    (n, name) => n + names.indexOf(name) + 1,
    0,
  );
  for (const [key, value] of Object.entries({
    character_name: person,
    main_gems: main.join("、"),
    accent_gem: accent,
    shine: String(sum),
  }))
    expect(sheet.getTextField(key).getText() ?? "").toBe(value);
  for (const [i, id] of ids.entries()) {
    expect(sheet.getCheckBox("pair_" + id).isChecked()).toBe(
      main.includes(names[i]),
    );
    expect(sheet.getCheckBox("accent_" + id).isChecked()).toBe(
      accent === names[i],
    );
  }
}
const upload = (name: string, bytes: Uint8Array) => ({
  name,
  buffer: Buffer.from(bytes),
  mimeType: "application/zip",
});

test("imports the separate gem project and case file and fills the worksheet for either route including empty stock", async ({
  page: p,
}) => {
  const { project, items } = await makeExercise(swapping);
  await p.goto("/#/studio");
  await p
    .getByLabel("选择工程或 MOD")
    .setInputFiles(upload("原工程.trpgproject", packProject(project)));
  await press(p, "试跑", "试跑案例");
  await expect(btn(p, "导入案例")).toBeEnabled();
  p.once("dialog", (d) => d.accept());
  await p
    .getByLabel("选择案例文件")
    .setInputFiles(
      upload("路线.trpgtests", packCases(items, project.def.manifest.id)),
    );
  await press(p, items[0].name, "带入试跑", "测试导出 PDF");
  const filled = "output/studio/gems-pair.pdf";
  await download(p, "下载 PDF", filled);
  await checkGemCard(filled, "青屿", ["黑曜", "白玉"], "青金");
  await press(p, "试跑案例");
  p.once("dialog", (d) => d.accept());
  await press(p, items[1].name, "带入试跑", "测试导出 PDF");
  const empty = "output/studio/gems-empty.pdf";
  await download(p, "下载 PDF", empty);
  await checkGemCard(empty, "青屿", ["白玉", "青金"], "");
});

test("installs the gem MOD, fills all adopted choices and keeps the character name in the player's download", async ({
  page: p,
}, info) => {
  const { project } = await makeExercise(swapping);
  const { bytes } = await compile(project);
  await p.goto("/");
  await expect(btn(p, "导入角色")).toBeEnabled();
  await p
    .getByLabel("规则包文件")
    .setInputFiles(upload("宝石匣.trpgmod", bytes));
  await press(p, "确认安装", "开始车卡");
  await hero(p).fill("玉衡");
  await press(p, "抽取 2 张");
  await p.locator(".swapCard").first().click();
  await press(p, "确认换牌");
  await p.locator(".swapCard").last().click();
  await press(p, "确认换牌");
  await expect(p.locator(".swapCard")).toHaveCount(0);
  const adopted = await cards(p).allTextContents();
  await press(p, "下一步", "抽取 1 张");
  await expect(cards(p)).toHaveCount(1);
  const other = await cards(p).innerText();
  expect(new Set([...adopted, other]).size).toBe(3);
  await press(p, "下一步", "保存角色", "导出可填 PDF");
  const [downloaded] = await Promise.all([
    p.waitForEvent("download"),
    press(p, "下载 PDF"),
  ]);
  expect(downloaded.suggestedFilename()).toBe("玉衡-宝石匣-V1.pdf");
  const file = info.outputPath("player.pdf");
  await downloaded.saveAs(file);
  await checkGemCard(file, "玉衡", adopted, other);
});
