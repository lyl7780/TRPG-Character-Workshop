import { test, expect, type Page, type Locator } from "@playwright/test";
import { readFileSync } from "node:fs";
import { btn, panel, download, studioServer } from "./studioHelpers";
import { packProject, unpackProject } from "../src/studio/project";
import { loadMod } from "../src/loader";
import { chartBook, chartRoutes } from "../examples/cases/grid";
import { packCharacter } from "../src/backup";
studioServer();
const editor = (p: Page) =>
  p.getByRole("dialog", { name: "成卡数值表格", exact: true });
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
  const { bytes, voyages } = await chartRoutes(true);
  await p.goto("/#/characters");
  await expect(btn(p, "导入角色")).toBeEnabled();
  const saved = packCharacter(voyages[n].t.draft, true, bytes);
  await p
    .getByLabel("角色档文件")
    .setInputFiles(upload("远潮测绘.trpgchar", saved));
  await doClick(p, "确认导入副本");
  await p.locator(".openSheet").click();
  await expect(p.locator(".characterCard .ccHost")).toBeVisible();
}
const shot = async (p: Page, name: string) => {
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({
    path: "output/studio/grid-" + name + ".png",
    animations: "disabled",
  });
};

async function importProject(p: Page, adaptive = true) {
  await p.goto("/#/studio");
  await p
    .getByLabel("选择工程或 MOD")
    .setInputFiles(
      upload("远潮测绘.trpgproject", packProject(chartBook(adaptive))),
    );
}

const tableFilter = (h: Locator) =>
  h.getByLabel("筛选航行本领表格", { exact: true });
const tableIndex = (h: Locator) => h.getByLabel("表格页码", { exact: true });
const lastRow = (h: Locator) => h.locator('[data-table-row="22"]');
const control = (h: Locator, name: string) =>
  h.getByRole("button", { name, exact: true });

test("turning an existing group into a table is one edit, with aliases, ordering, undo, reload, export and source protection", async ({
  page: p,
}, info) => {
  await importProject(p, false);
  await panel(p, "成卡展示");
  await doClick(p, "选择分组航行本领", "表格", "移除列成长");
  await expect(btn(p, "移除列最终值")).toBeDisabled();
  await expect(coord(p, "可添加的列")).not.toContainText("内部备注");
  await coord(p, "可添加的列").selectOption("property:area");
  await doClick(p, "添加列", ...Array(4).fill("上移列领域"));
  await coord(p, "最终值列标题").fill("名称");
  await expect(editor(p).getByRole("alert")).toContainText("列名重复");
  await expect(btn(p, "应用表格")).toBeDisabled();
  await coord(p, "最终值列标题").fill("合计");
  await coord(p, "每页行数").selectOption("5");
  await doClick(p, "应用表格");
  const saved = await save(p, info.outputPath("sheet.trpgproject"));
  expect(saved.manifest.specVersion).toBe("0.2.33");
  expect(saved.model).toEqual(chartBook(true).def.model);
  await doClick(p, "撤销");
  expect(await save(p, info.outputPath("undo.trpgproject"))).toEqual(
    chartBook().def,
  );
  await doClick(p, "重做");
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await p.reload();
  await panel(p, "成卡展示");
  await doClick(p, "选择分组航行本领", "编辑表格");
  await expect(coord(p, "最终值列标题")).toHaveValue("合计");
  await expect(btn(p, "应用表格")).toBeDisabled();
  await doClick(p, "取消表格编辑");
  const file = info.outputPath("chart.trpgmod");
  await download(p, "导出 MOD", file);
  expect((await loadMod(readFileSync(file))).model).toEqual(saved.model);
  await panel(p, "规则数据");
  await p.locator(".tableRail").getByTitle("航行本领").click();
  await doClick(p, "自定义列 5");
  const row = p.locator('[data-anchor="column:area"]');
  await expect(row).toContainText("隐藏或删除前先从成卡表格移除");
  await expect(row.getByRole("checkbox")).toBeDisabled();
  await expect(btn(p, "删除列领域")).toBeDisabled();
  await expect(btn(p, "删除列适合值夜")).toBeEnabled();
});

test("a mixed group is preserved, with independent cancellation, a new responsive frame and a reversible change to list", async ({
  page: p,
}, info) => {
  await importProject(p);
  await panel(p, "成卡展示");
  await doClick(p, "选择分组随身行装", "表格");
  await expect(editor(p)).toContainText("保留「随身行装」中的原有内容");
  await coord(p, "表格分组标题").fill("额外记录");
  p.once("dialog", (d) => d.accept());
  await doClick(p, "取消表格编辑");
  expect(
    (await save(p, info.outputPath("unchanged.trpgproject"))).model,
  ).toEqual(chartBook(true).def.model);
  await doClick(p, "添加数值表格");
  await coord(p, "表格分组标题").fill("额外记录");
  for (const c of ["cost:learning", "allocation:learning", "property:guide"]) {
    await coord(p, "可添加的列").selectOption(c);
    await doClick(p, "添加列");
  }
  await expect(btn(p, "添加列")).toBeDisabled();
  await doClick(p, "应用表格");
  const sheet = (await save(p, info.outputPath("added.trpgproject"))).model
    .sheet!;
  expect(sheet.sections).toHaveLength(7);
  expect(sheet.sections.slice(0, 6)).toEqual(
    chartBook(true).def.model.sheet!.sections,
  );
  const last = sheet.sections.at(-1)!;
  expect(last.grid!.columns).toHaveLength(8);
  for (const list of [
    sheet.responsive!.phone!.groups,
    sheet.responsive!.tablet!.groups,
    sheet.canvas!.frames,
  ])
    expect(list.filter((x) => x.section === last.id)).toHaveLength(1);
  p.once("dialog", (d) => d.dismiss());
  await doClick(p, "列表");
  await expect(btn(p, "编辑表格")).toBeVisible();
  p.once("dialog", (d) => d.accept());
  await doClick(p, "列表");
  const list = (
    await save(p, info.outputPath("list.trpgproject"))
  ).model.sheet!.sections.at(-1)!;
  expect(list.grid).toBeUndefined();
  expect(list.items).toEqual(last.items);
  await doClick(p, "撤销");
  expect(
    (await save(p, info.outputPath("back.trpgproject"))).model.sheet,
  ).toEqual(sheet);
});

test("live trial shows the actual adjustment and paid ranks, with no hidden data and keyboard-ready controls down to 320px", async ({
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

  await p.setViewportSize({ width: 1410, height: 880 });
  await doClick(p, "选择分组航行本领", "编辑表格");
  const dialog = editor(p),
    grid = dialog.locator(".ctGrid");
  await expect(dialog.locator(".csSummary")).toContainText("试跑结果");
  await expect(grid.locator('[data-table-row="2"] td')).toHaveText([
    "观测",
    "1",
    "+1",
    "2",
    "4",
  ]);
  await expect(grid).not.toContainText("内部校对");
  await shot(p, "editor");
  await doClick(p, "手机试读");
  await expect(grid).toHaveAttribute("data-stacked", "true");
  await expect(grid.locator('[data-table-row="2"]')).toContainText("合计4");
  for (const width of [1280, 1024, 821, 768, 390, 360, 320]) {
    await p.setViewportSize({ width, height: 850 });
    for (const item of [
      ".csTop",
      ".csOptions",
      ".csViewport",
      ".ctGrid",
      ".ctTools",
      "table",
      ".cgAdd",
    ])
      await fits(dialog.locator(item));
  }
  await tableFilter(dialog).fill("潮门");
  await expect(lastRow(dialog)).toContainText("逆流操舵");
  await doClick(p, "取消表格编辑");
  await p.setViewportSize({ width: 1280, height: 880 });
  const saved = await save(p, info.outputPath("no-change.trpgproject"));
  expect(saved.model).toEqual(chartBook(true).def.model);
});

test("player filters, sorts, pages and inspects by stable record id even as the board goes in and out of view", async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 1480, height: 1000 });
  await importVoyage(p, 0);
  const card = p.locator(".characterCard"),
    grid = card.locator(".ctGrid");
  await expect(grid).toHaveAttribute("data-stacked", "false");
  await expect(grid.locator('[data-table-row="2"] td')).toHaveText([
    "观测",
    "1",
    "+1",
    "2",
    "4",
  ]);
  await tableFilter(grid).click();
  await expect(tableFilter(grid)).toBeFocused();
  await shot(p, "player");
  await expect(grid.getByRole("status")).toHaveText("1–5 / 23");
  await control(grid, "表尾下一页").click();
  await expect(tableIndex(grid)).toHaveValue("1");
  await expect(tableFilter(grid)).toBeFocused();
  await tableIndex(grid).selectOption("4");
  await expect(lastRow(grid)).toContainText("潮门航道");
  await expect(grid.getByRole("status")).toHaveText("21–23 / 23");
  await expect(control(grid, "表格下一页")).toBeDisabled();
  await control(grid, "按合计排序").click();
  await expect(grid.locator("thead th").last()).toHaveAttribute(
    "aria-sort",
    "ascending",
  );
  await control(grid, "改为降序").click();
  await expect(grid.locator(".ctCell").nth(4)).toHaveText("10");
  await tableFilter(grid).fill("内部校对");
  await expect(grid).toContainText("没有匹配");
  await tableFilter(grid).fill("观测 ＋１");
  await expect(grid.locator("tbody tr")).toHaveCount(1);
  await p.setViewportSize({ width: 390, height: 898 });
  await expect(grid).toHaveAttribute("data-stacked", "true");
  await expect(tableFilter(grid)).toHaveValue("观测 ＋１");
  await expect(grid.getByLabel("表格排序依据")).toHaveValue("5");
  await control(grid, "清空表内筛选").click();
  await grid.getByLabel("表格排序依据").selectOption("-1");
  await grid.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await shot(p, "phone");
  await grid.getByRole("button", { name: /查看聆听的数值来源/ }).click();
  await expect(p.locator(".breakdown")).toContainText("聆听的数值来源");
});

test("global lookup finds a hidden fifth-page property and restores the local filter, sort, page and contrast", async ({
  page: p,
}) => {
  await importVoyage(p, 2);
  await p.setViewportSize({ width: 390, height: 900 });
  await doClick(p, "展开角色卡");
  const reader = p.locator(".cardReader"),
    grid = reader.locator(".ctGrid"),
    find = reader.getByLabel("查找卡上内容");
  await tableFilter(grid).fill("航法");
  await grid.getByLabel("表格排序依据").selectOption("5");
  await control(grid, "改为降序").click();
  await tableIndex(grid).selectOption("1");
  await expect(lastRow(grid)).toHaveCount(0);
  await find.fill("潮门航道");
  await expect(reader.locator("tr.readerMatch")).toHaveAttribute(
    "data-table-row",
    "22",
  );
  await expect(reader.locator("tr.readerMatch")).toBeInViewport();
  await expect(tableIndex(grid)).toBeDisabled();
  await expect(tableIndex(grid)).toHaveValue("4");
  await expect(grid).toContainText("已定位到原表第 23 行");
  const tones = await reader.locator(".readerMatch").evaluate((el) => {
    const style = getComputedStyle(el);
    function lum(rgb: string) {
      const [r, g, b] = (rgb.match(/\d+/g) ?? [])
        .map((n) => Number(n) / 255)
        .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
    const bg = lum(style.backgroundColor);
    return [...el.querySelectorAll("span,strong")].map((node) => {
      const fg = lum(getComputedStyle(node).color);
      return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
    });
  });
  expect(tones.length).toBeGreaterThanOrEqual(2);
  expect(Math.min(...tones)).toBeGreaterThanOrEqual(4.5);
  await shot(p, "search");

  await find.fill("内部校对");
  await expect(reader.locator(".readerMatch")).toHaveCount(0);
  await find.fill("停用旗语");
  await expect(reader.locator(".readerMatch")).toHaveCount(0);
  await doClick(p, "清空查找");
  await expect(tableFilter(grid)).toHaveValue("航法");
  await expect(grid.getByLabel("表格排序依据")).toHaveValue("5");
  await expect(control(grid, "改为升序")).toBeVisible();
  await expect(tableIndex(grid)).toHaveValue("1");
  await expect(lastRow(grid)).toHaveCount(0);
  await doClick(p, "关闭大图");
  await expect(reader).toHaveCount(0);
  await expect(tableFilter(p.locator(".characterCard"))).toHaveValue("");
});
