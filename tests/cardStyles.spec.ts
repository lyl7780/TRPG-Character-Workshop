import { test, expect, type Page, type Locator } from "@playwright/test";
import { readFileSync } from "node:fs";
import {
  btn,
  panel,
  download,
  studioServer,
  openStarter,
} from "./studioHelpers";
import { packProject, unpackProject } from "../src/studio/project";
import { loadMod } from "../src/loader";
import { lightHouse, lightHouseRoutes } from "../examples/cases/styles";
import { groupStyle } from "../src/cardStyles";
import { packCharacter } from "../src/backup";
studioServer();
const editor = (p: Page) =>
  p.getByRole("dialog", { name: "成卡样式", exact: true });
const coord = (p: Page, name: string) =>
  editor(p).getByLabel(name, { exact: true });
const upload = (name: string, data: Uint8Array) => ({
  name,
  mimeType: "application/zip",
  buffer: Buffer.from(data),
});
async function doClick(p: Page, ...actions: string[]) {
  for (const label of actions) await btn(p, label).click();
}
async function fill(p: Page, name: string, value: number) {
  const field = coord(p, name);
  await field.fill(String(value));
  await field.press("Enter");
}
async function save(p: Page, file: string) {
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await download(p, "备份工程", file);
  return unpackProject(readFileSync(file)).def;
}
async function fits(el: Locator) {
  await expect(el).toBeVisible();
  expect(
    await el.evaluate((e) => e.scrollWidth - e.clientWidth),
  ).toBeLessThanOrEqual(1);
}
async function importVoyage(p: Page, n: number) {
  const { bytes, voyages } = await lightHouseRoutes(true);
  await p.goto("/#/characters");
  await expect(btn(p, "导入角色")).toBeEnabled();
  const saved = packCharacter(voyages[n].t.draft, true, bytes);
  await p
    .getByLabel("角色档文件")
    .setInputFiles(upload("灯塔.trpgchar", saved));
  await doClick(p, "确认导入副本");
  await p.locator(".openSheet").click();
  await expect(p.locator(".characterCard .ccHost")).toBeVisible();
}
const shot = async (p: Page, name: string) => {
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({
    path: "output/studio/styles-" + name + ".png",
    animations: "disabled",
  });
};

async function importProject(p: Page) {
  await p.goto("/#/studio");
  await p
    .getByLabel("选择工程或 MOD")
    .setInputFiles(upload("灯塔.trpgproject", packProject(lightHouse())));
}
async function styles(p: Page) {
  await panel(p, "成卡展示");
  await doClick(p, "分组样式");
  await expect(editor(p)).toBeVisible();
}
const sample = "艾瑞琳·赫卡忒·风暴之眼";

test("trying a long name never alters the project, style opt-in is reversible and survives reopening and MOD export", async ({
  page: p,
}, info) => {
  await openStarter(p, "成卡自由画布");
  const base = await save(p, info.outputPath("base.trpgproject"));
  await styles(p);
  const dialog = editor(p);
  await expect(dialog.locator(".csSingle .spotlightValue")).toHaveText(
    "角色名",
  );
  await coord(p, "临时试排文字").fill(sample);
  await doClick(p, "整卡");
  await expect(dialog.locator('[data-frame="heading"]')).toContainText(sample);
  await doClick(p, "清除试排文字");
  await expect(dialog).not.toContainText(sample);
  await doClick(p, "取消样式修改");
  expect(await save(p, info.outputPath("cancelled.trpgproject"))).toEqual(base);
  await doClick(p, "分组样式");
  await coord(p, "临时试排文字").fill(sample);
  await doClick(p, "新建样式模板");
  await coord(p, "模板名称").fill("松风");
  await doClick(p, "使用配色海松");
  await dialog.locator(".csLinks summary").click();
  await coord(p, "关联分组船上职务").check();
  await doClick(p, "设为全卡默认", "应用样式");
  const saved = await save(p, info.outputPath("edited.trpgproject"));
  expect(saved.manifest.specVersion).toBe("0.2.31");
  expect(JSON.stringify(saved)).not.toContain(sample);
  const sheet = saved.model.sheet!;
  expect(sheet.canvas).toEqual(base.model.sheet!.canvas);
  expect(sheet.styles).toMatchObject([
    { name: "松风", settings: { background: "#123337" } },
  ]);
  expect(sheet.defaultStyle).toBe(sheet.styles![0].id);
  expect(sheet.sections[1].appearance).toEqual({
    template: sheet.defaultStyle,
  });
  expect(sheet.sections[2].appearance).toBeUndefined();
  await doClick(p, "撤销");
  expect(await save(p, info.outputPath("undo.trpgproject"))).toEqual(base);
  await doClick(p, "重做");
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await p.reload();
  await styles(p);
  await expect(coord(p, "临时试排文字")).toHaveValue("");
  await doClick(p, "取消样式修改");
  const mod = info.outputPath("test.trpgmod");
  await download(p, "导出 MOD", mod);
  expect((await loadMod(readFileSync(mod))).model.sheet).toEqual(sheet);
});

test("editing both templates in a completed trial matches the second example and keeps the real values, pin and local changes", async ({
  page: p,
}, info) => {
  await importProject(p);
  await doClick(p, "试跑");
  await p.getByLabel("试跑骰点").selectOption("high");
  await p.getByLabel("角色名", { exact: true }).fill("栖遥");
  await p.getByRole("button", { name: /领航员/ }).click();
  await p.getByLabel("随身物品").fill("罗盘、雾号簿");
  await p.getByLabel("联络灯号").fill("白、白、蓝");
  await doClick(p, "掷骰", "下一步");
  await p.getByLabel("航行笔记").fill("向东绕过沉船，过夜前记下返航时的水深。");
  const ranks = p.locator(".allocation .pointsInput input");
  await ranks.first().fill("2");
  await ranks.nth(2).fill("2");
  await doClick(p, "下一步", "完成试跑", "编辑成卡展示");
  await expect(p.getByLabel("使用上次试跑结果")).toBeChecked();

  await p.setViewportSize({ width: 1470, height: 970 });
  await doClick(p, "分组样式");
  const dialog = editor(p);
  await expect(dialog.locator(".spotlightValue")).toHaveText("栖遥");
  await coord(p, "临时试排文字").fill(sample);
  await doClick(p, "编辑模板", "使用配色羊皮纸");
  await fill(p, "字号", 96);
  await fill(p, "圆角", 6);
  await coord(p, "选择模板").selectOption("logbook");
  await doClick(p, "使用配色浅瓷");
  await fill(p, "圆角", 6);
  await doClick(p, "整卡");
  await expect(dialog).toContainText(sample);
  await doClick(p, "清除试排文字");
  await expect(dialog).toContainText("栖遥");
  await expect(dialog).toContainText("白、白、蓝");
  await dialog.locator(".csOptions").evaluate((e) => (e.scrollTop = 0));
  await shot(p, "editor");
  await doClick(p, "查看改动 · 6");
  const report = dialog.locator(".csReport");
  await expect(report).toContainText(
    "外观改变 5 组，保留单独设置 2 组，固定版本 1 组。",
  );
  await expect(report.locator("article")).toHaveCount(6);
  await expect(report.locator("article").first()).toContainText(
    "保留单独设置 · 字号",
  );
  await shot(p, "impact");
  await report.getByRole("button", { name: "查看分组" }).nth(1).click();
  await expect(coord(p, "当前分组")).toHaveValue("1");
  await expect(btn(p, "恢复跟随")).toBeVisible();
  await doClick(p, "应用样式");
  const saved = await save(p, info.outputPath("v2.trpgproject"));
  expect(saved.model).toEqual(lightHouse(true).def.model);
  await expect(p.getByLabel("使用上次试跑结果")).toBeChecked();
  await doClick(p, "放大预览");
  await expect(p.locator(".readerBody")).toContainText("栖遥");
  await expect(p.locator(".readerBody")).not.toContainText(sample);
});

test("local reset, follow, pin and detach work at narrow widths and a duplicate cannot be applied", async ({
  page: p,
}, info) => {
  await importProject(p);
  await styles(p);
  const d = editor(p);
  await expect(coord(p, "字号")).toHaveValue("122");
  await doClick(p, "重置字号");
  await expect(coord(p, "字号")).toHaveValue("105");
  await doClick(p, "全部重置", "撤销样式", "撤销样式");
  await expect(coord(p, "字号")).toHaveValue("122");
  await doClick(p, "重做样式", "固定当前版", "编辑模板");
  await coord(p, "模板名称").fill("　航行册 ");
  await expect(d.getByRole("alert")).toContainText("重复");
  await expect(btn(p, "应用样式")).toBeDisabled();
  await coord(p, "模板名称").fill("新铭牌");
  await doClick(p, "使用配色冰川", "本组样式");
  await expect(coord(p, "底色")).toHaveValue("#123337");
  await doClick(p, "恢复跟随");
  await expect(coord(p, "底色")).toHaveValue("#e6edfa");
  await doClick(p, "解除关联");
  await expect(coord(p, "样式来源")).toHaveValue("own");
  await coord(p, "样式来源").selectOption("inherit");
  await expect(coord(p, "底色")).toHaveValue("#152638");
  await coord(p, "样式来源").selectOption("t:cover");
  await coord(p, "强调色").fill("#e6edfa");
  await coord(p, "强调色").press("Enter");
  await expect(d.locator(".csTip")).toContainText("调为");
  await coord(p, "临时试排文字").fill(sample.repeat(4));
  for (const width of [1024, 830, 768, 390, 320]) {
    await p.setViewportSize({ width, height: 812 });
    for (const child of [".csTop", ".csOptions", ".csViewport", ".csPreview"])
      await fits(d.locator(child));
    await doClick(p, "编辑模板");
    await fits(d.locator(".csOptions"));
    await doClick(p, "本组样式");
  }
  p.once("dialog", (d) => d.accept());
  await doClick(p, "取消样式修改");
  expect((await save(p, info.outputPath("discard.trpgproject"))).model).toEqual(
    lightHouse().def.model,
  );
});

test("removing both templates preserves inherited defaults, explicit links, overrides and pinned appearances", async ({
  page: p,
}, info) => {
  await importProject(p);
  await styles(p);
  await doClick(p, "编辑模板");
  await coord(p, "选择模板").selectOption("logbook");
  p.once("dialog", (d) => d.dismiss());
  await doClick(p, "删除模板");
  await expect(coord(p, "选择模板")).toHaveValue("logbook");
  p.once("dialog", (d) => d.accept());
  await doClick(p, "删除模板", "编辑模板");
  p.once("dialog", (d) => d.accept());
  await doClick(p, "删除模板", "应用样式");
  const next = (await save(p, info.outputPath("independent.trpgproject"))).model
    .sheet!;
  const before = lightHouse().def.model.sheet!;
  expect(next.styles).toBeUndefined();
  expect(next.defaultStyle).toBeUndefined();
  next.sections.forEach((s, i) => {
    expect(s.appearance?.template).toBeUndefined();
    expect(s.appearance?.snapshot).toBeDefined();
    expect(groupStyle(next, s)).toEqual(groupStyle(before, before.sections[i]));
  });
});

test("player uses the edited light and pinned dark palettes on the canvas, in narrow reading and in search", async ({
  page: p,
}) => {
  await importVoyage(p, 0);
  const card = p.locator(".characterCard");
  await p.setViewportSize({ width: 1280, height: 1070 });
  const windows = card.locator(".ccWindow[data-binding]");
  await expect(windows).toHaveCount(6);
  await expect(card.locator('[data-frame="heading"] .ccWindow')).toHaveCSS(
    "background-color",
    "rgb(247, 235, 212)",
  );
  await expect(card.locator('[data-frame="duty"] .ccWindow')).toHaveCSS(
    "background-color",
    "rgb(18, 51, 55)",
  );
  await expect(
    card.locator(".ccWindow").filter({ hasText: "随身行装" }),
  ).toHaveCSS("border-radius", "22px");
  await expect(
    card.locator('[data-frame="heading"] .spotlightValue'),
  ).toHaveCSS("text-align", "center");
  await shot(p, "play");
  await card.getByRole("button", { name: /查看辨向的数值来源/ }).click();
  await expect(p.locator(".breakdown")).toContainText("辨向的数值来源");
  await doClick(p, "角色卡");
  await p.setViewportSize({ width: 390, height: 844 });
  await expect(
    card.locator(".cardSections > .cardSection[data-binding]"),
  ).toHaveCount(6);
  await expect(card.locator(".cardSpotlight").first()).toHaveCSS(
    "background-color",
    "rgb(247, 235, 212)",
  );
  await fits(card);
  await shot(p, "phone");
  await doClick(p, "展开角色卡");
  const reader = p.locator(".cardReader");
  await reader.getByLabel("查找卡上内容").fill("绕过沉船");
  await expect(reader.locator(".readerMatch")).toBeInViewport();
  await expect(
    reader
      .locator(".cardSection[data-binding]")
      .filter({ hasText: "绕过沉船" }),
  ).toHaveCSS("background-color", "rgb(224, 238, 233)");
});
