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
import { harbourProject, harbourRoutes } from "../examples/cases/canvas";
import { packCharacter } from "../src/backup";
import { unzipSync, zipSync, strToU8, strFromU8 } from "fflate";
studioServer();
const editor = (p: Page) =>
  p.getByRole("dialog", { name: "成卡自由画布", exact: true });
const coord = (p: Page, name: string) =>
  editor(p).getByLabel(name, { exact: true });
const frame = (p: Page, id: string) =>
  editor(p).locator('.ccFrame[data-frame="' + id + '"]');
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
async function open(p: Page, preset = true) {
  await openStarter(p, preset ? "成卡自由画布" : "成卡展示");
  await panel(p, "成卡展示");
  await doClick(p, preset ? "编辑自由画布" : "自由画布");
  await expect(editor(p)).toBeVisible();
}
async function save(p: Page, file: string) {
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await download(p, "备份工程", file);
  return unpackProject(readFileSync(file)).def;
}
async function at(p: Page, name: string, n: number) {
  await expect(coord(p, name)).toHaveValue(String(n));
}
async function fits(el: Locator) {
  await expect(el).toBeVisible();
  expect(
    await el.evaluate((e) => e.scrollWidth - e.clientWidth),
  ).toBeLessThanOrEqual(1);
}
async function importVoyage(p: Page, n: number) {
  const { bytes, voyages } = await harbourRoutes();
  await p.goto("/#/characters");
  await expect(btn(p, "导入角色")).toBeEnabled();
  const saved = packCharacter(voyages[n].t.draft, true, bytes);
  await p
    .getByLabel("角色档文件")
    .setInputFiles(upload("雾港.trpgchar", saved));
  await doClick(p, "确认导入副本");
  await p.locator(".openSheet").click();
  await expect(p.locator(".characterCard .ccHost")).toBeVisible();
}
const shot = async (p: Page, name: string) => {
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({
    path: "output/studio/freecard-" + name + ".png",
    animations: "disabled",
  });
};

test("opening and cancelling is lossless, applying creates one undo point, pausing auto layout keeps frames and ordinary changes preserve the right group", async ({
  page: p,
}, info) => {
  await open(p, false);
  await doClick(p, "取消排版");
  const old = await save(p, info.outputPath("original.trpgproject"));
  expect(old.model.sheet?.canvas).toBeUndefined();
  await doClick(p, "自由画布");
  await fill(p, "横坐标", 52);
  await fill(p, "分组高度", 234);
  p.once("dialog", (d) => d.accept());
  await doClick(p, "取消排版");
  expect(await save(p, info.outputPath("discard.trpgproject"))).toEqual(old);
  await doClick(p, "自由画布");
  await fill(p, "横坐标", 52);
  await fill(p, "分组高度", 234);
  await doClick(p, "移到最上层", "应用画布");
  const active = await save(p, info.outputPath("free.trpgproject"));
  const board = active.model.sheet!.canvas!;
  expect(board.frames.at(-1)).toMatchObject({
    section: "profile",
    x: 52,
    height: 234,
  });
  expect(active.manifest.specVersion).toBe("0.2.30");
  expect(active.model.sheet!.sections).toEqual(old.model.sheet!.sections);
  await doClick(p, "撤销");
  expect(await save(p, info.outputPath("undo.trpgproject"))).toEqual(old);
  await doClick(p, "重做", "改用自动分栏");
  await expect(p.locator(".ccHost")).toHaveCount(0);
  await p.reload();
  await panel(p, "成卡展示");
  await doClick(p, "启用自由画布", "选择分组船员档案", "下移分组", "添加分组");
  await p.getByLabel("分组标题").fill("寄语");
  await expect(p.locator(".sheetPreview .ccSwitch")).toBeVisible();
  await doClick(p, "编辑自由画布");
  await expect(editor(p).locator(".ceLayer")).toHaveCount(5);
  await doClick(p, "定位图层船员档案");
  await at(p, "横坐标", 52);
  await doClick(p, "取消排版", "选择分组寄语", "删除分组");
  const edited = await save(p, info.outputPath("reorder.trpgproject"));
  expect(edited.model.sheet!.sections[1].id).toBe("profile");
  expect(edited.model.sheet!.canvas?.frames).toEqual(board.frames);
});

test("the editor maps pointer motion through zoom, snaps to grid, cancels a held pointer, resizes and records one undo per gesture", async ({
  page: p,
}, info) => {
  await p.setViewportSize({ width: 1440, height: 930 });
  await open(p);
  await doClick(p, "缩小画布", "缩小画布");
  const move = async (
    node: Locator,
    dx: number,
    dy: number,
    cancel = false,
  ) => {
    const scale =
      (await editor(p).locator(".cardSections").boundingBox())!.width / 896;
    const b = (await node.boundingBox())!,
      x = b.x + b.width / 2,
      y = b.y + b.height / 2;
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x + dx * scale, y + dy * scale, { steps: 5 });
    if (cancel) await p.keyboard.press("Escape");
    await p.mouse.up();
  };
  await move(btn(p, "移动分组角色名"), 25, 17, true);
  await at(p, "横坐标", 16);
  await at(p, "纵坐标", 16);
  await expect(btn(p, "撤销排版")).toBeDisabled();
  await move(btn(p, "移动分组角色名"), 25, 17);
  await at(p, "横坐标", 40);
  await at(p, "纵坐标", 32);
  await doClick(p, "撤销排版");
  await at(p, "横坐标", 16);
  await at(p, "纵坐标", 16);
  await doClick(p, "重做排版");
  await move(btn(p, "调整大小角色名"), -48, 16);
  await at(p, "分组宽度", 472);
  await at(p, "分组高度", 128);
  await btn(p, "移动分组角色名").press("Shift+ArrowLeft");
  await btn(p, "移动分组角色名").press("ArrowUp");
  await btn(p, "调整大小角色名").press("ArrowRight");
  await at(p, "横坐标", 30);
  await at(p, "纵坐标", 31);
  await at(p, "分组宽度", 473);
  await doClick(p, "应用画布");
  const file = info.outputPath("layout.trpgmod");
  await download(p, "导出 MOD", file);
  const mod = await loadMod(readFileSync(file));
  expect(mod.model.sheet!.canvas!.frames.at(-1)).toEqual({
    section: "heading",
    x: 30,
    y: 31,
    width: 473,
    height: 128,
  });
});

test("the layer controls honour lock, alignment, rotation, invalid dimensions and multiple selection without drag", async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 1410, height: 904 });
  await open(p);
  await doClick(p, "锁定分组");
  await expect(coord(p, "横坐标")).toBeDisabled();
  await expect(btn(p, "移到最下层")).toBeDisabled();
  await btn(p, "移动分组角色名").press("Shift+ArrowRight");
  await at(p, "横坐标", 16);
  await doClick(p, "解锁分组", "移到最下层");
  await expect(frame(p, "heading")).toHaveCSS("z-index", "1");
  await doClick(p, "上移一层");
  await expect(frame(p, "heading")).toHaveCSS("z-index", "2");
  await fill(p, "画布高度", 300);
  await at(p, "画布高度", 608);
  await fill(p, "画布高度", 770);
  await fill(p, "分组宽度", 800);
  await fill(p, "旋转角度", 90);
  await expect(editor(p).getByRole("status")).toContainText("超出画布");
  await at(p, "旋转角度", 0);
  await doClick(p, "撤销排版");
  await fill(p, "旋转角度", 5);
  await expect(frame(p, "heading")).not.toHaveCSS("transform", "none");
  await doClick(p, "顶对齐");
  await at(p, "纵坐标", 23);
  await doClick(p, "撤销排版", "撤销排版");
  await coord(p, "多选图层船上职务").check();
  await doClick(p, "顶对齐");
  await btn(p, "移动分组角色名").press("Shift+ArrowDown");
  for (const id of ["duty", "heading"])
    await expect(frame(p, id)).toHaveCSS("top", "26px");
  await doClick(p, "只选当前组", "定位图层随身行装", "适应内容");
  const natural = await frame(p, "cargo")
    .locator(".cardSection")
    .evaluate((el) => (el as HTMLElement).offsetHeight + 2);
  expect(natural).toBeLessThan(244);
  await at(p, "分组高度", natural);
  await expect(frame(p, "cargo")).toHaveCSS("height", natural + "px");
  await doClick(p, "撤销排版", "定位图层角色名");
  await fill(p, "横坐标", 130);
  await expect(editor(p).getByRole("status")).toContainText("重叠");
  await doClick(p, "应用画布");
  await p.reload();
  await panel(p, "成卡展示");
  await doClick(p, "编辑自由画布");
  await at(p, "横坐标", 130);
  await expect(frame(p, "heading")).toHaveCSS("z-index", "2");
});

test("the new template has usable layers, dimensions and alternate reading controls at 320 through 1120 px", async ({
  page: p,
}) => {
  await open(p);
  for (const width of [1120, 780, 728, 390, 320]) {
    await p.setViewportSize({ width, height: 820 });
    for (const part of [
      editor(p),
      editor(p).locator(".ceBar"),
      editor(p).locator(".ceDesk"),
      editor(p).locator(".ceProps"),
    ])
      await fits(part);
    await doClick(p, "图层");
    await fits(editor(p).locator(".ceLayers"));
    await doClick(p, "定位图层角色名", "排版属性");
    await fill(p, "横坐标", width === 320 ? 21 : 20);
    await at(p, "横坐标", width === 320 ? 21 : 20);
  }
  await shot(p, "small-editor");
  await doClick(p, "应用画布", "查看成卡预览");
  const preview = p.locator(".sheetPreview");
  await fits(preview);
  await expect(preview.locator(".cardSections")).toHaveAttribute(
    "data-paper",
    "false",
  );
  await preview.getByRole("button", { name: "自由画布", exact: true }).click();
  await expect(preview.locator(".ccFrame")).toHaveCount(6);
  await fits(preview);
  await fits(preview.locator(".ccBoundary"));
  await preview.getByRole("button", { name: "顺序阅读", exact: true }).click();
  await expect(preview.locator(".cardSection")).toHaveCount(6);
});

test("real trial values survive sizing, editor groups use their own binding and role cover controls stay reachable", async ({
  page: p,
}) => {
  await openStarter(p, "成卡自由画布");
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
  await p.setViewportSize({ width: 1430, height: 880 });
  await doClick(p, "编辑自由画布");
  await expect(editor(p)).toContainText("栖遥");
  await expect(editor(p)).toContainText("白、白、蓝");
  await doClick(p, "定位图层航行本领");
  await shot(p, "editor");
  await fill(p, "纵坐标", 152);
  await doClick(p, "应用画布", "放大预览");
  const reader = p.locator(".cardReader");
  await expect(reader.locator(".readerSize")).toContainText("自由画布");
  await expect(reader).toContainText("栖遥");
  await doClick(p, "模拟手机宽度");
  await expect(reader.locator(".readerSize")).toContainText("单栏");
  await fits(reader.locator(".readerBody"));
  await doClick(p, "关闭大图");
  await expect(p.getByLabel("使用上次试跑结果")).toBeChecked();
});
test("a restored card follows the published geometry, keeps visible source links, reflows at narrow widths and restores conditional sections on V3", async ({
  page: p,
}) => {
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await importVoyage(p, 0);
  const card = p.locator(".characterCard");
  await expect(card.locator("h1")).toHaveText("栖遥");
  await expect(card.locator(".ccFrame")).toHaveCount(6);
  await expect(card.locator('[data-frame="heading"]')).toHaveCSS(
    "left",
    "16px",
  );
  await expect(card).toContainText("罗盘、雾号簿");
  await p.setViewportSize({ width: 1280, height: 1070 });
  await shot(p, "player");
  await card.getByRole("button", { name: /查看辨向的数值来源/ }).click();
  await expect(p.locator(".breakdown")).toContainText("辨向的数值来源");
  await doClick(p, "角色卡");
  for (const width of [390, 320]) {
    await p.setViewportSize({ width, height: 844 });
    await expect(card.locator(".cardSections")).toHaveAttribute(
      "data-paper",
      "false",
    );
    await fits(card);
    await fits(p.locator("html"));
    await expect(card).toContainText("白、白、蓝");
    if (width === 390) await shot(p, "phone");
  }
  await doClick(p, "编辑角色");
  await p.getByRole("button", { name: /记录员/ }).click();
  await doClick(p, "下一步", "下一步", "保存为 V2");
  await expect(card).toContainText("记录员");
  await expect(card).not.toContainText("领航手记");
  await p.setViewportSize({ width: 1280, height: 900 });
  await expect(card.locator(".ccFrame")).toHaveCount(5);
  await expect(card.locator('[data-frame="history"]')).toHaveCSS(
    "top",
    "404px",
  );
  await doClick(p, "角色资料");
  await expect(p.locator("main")).toContainText("向东绕过沉船");
  await doClick(p, "版本历史");
  await p.locator(".versionRow").filter({ hasText: "初始版本" }).click();
  p.once("dialog", (d) => d.accept());
  await doClick(p, "恢复为 V3");
  await p.reload();
  await expect(card.locator(".ccFrame")).toHaveCount(6);
  await expect(card).toContainText("领航手记");
  expect(errors).toEqual([]);
});

test("long notes have visible scroll guidance, alternative reading, keyboard access and search expands a match beneath the fold", async ({
  page: p,
}) => {
  await importVoyage(p, 2);
  const card = p.locator(".characterCard");
  await expect(card.locator(".ccSwitch")).toContainText("1 组可滚动");
  const group = card.getByRole("region", { name: "领航手记，可滚动阅读" });
  await group.press("End");
  await expect
    .poll(() => group.evaluate((e) => e.scrollTop))
    .toBeGreaterThan(0);
  await doClick(p, "顺序阅读");
  await expect(card.locator(".ccFrame")).toHaveCount(0);
  await expect(card).toContainText("终点，回到雾港。");
  await doClick(p, "自由画布", "展开角色卡");
  const reader = p.locator(".cardReader");
  await expect(reader.locator(".ccFrame")).toHaveCount(6);
  await reader.getByLabel("查找卡上内容").fill("回到雾港");
  await expect(reader.locator(".readerMatch")).toContainText("回到雾港");
  await expect(reader.locator(".ccFrame")).toHaveCount(0);
  await expect(reader.locator(".readerMatch")).toBeInViewport();
  for (const [width, height] of [
    [1280, 720],
    [360, 720],
    [360, 600],
    [390, 814],
  ]) {
    await p.setViewportSize({ width, height });
    await expect
      .poll(() =>
        reader.locator(".readerBody").evaluate((container) => {
          const [range] = CSS.highlights.get("tcw-card-hit") ?? [];
          if (!(range instanceof Range) || range.toString() !== "回到雾港")
            return false;
          const r = range.getBoundingClientRect(),
            box = container.getBoundingClientRect();
          return r.top >= box.top && r.bottom <= box.bottom;
        }),
      )
      .toBe(true);
  }
  const text = reader.locator(".readerMatch strong");
  await expect(text).toHaveCSS("text-align", "start");
  expect(
    await text.evaluate((e) => e.clientWidth / e.parentElement!.clientWidth),
  ).toBeGreaterThan(0.95);
  await shot(p, "search");
  await p.setViewportSize({ width: 1280, height: 900 });
  await doClick(p, "清空查找");
  expect(await p.evaluate(() => CSS.highlights.has("tcw-card-hit"))).toBe(
    false,
  );
  await expect(reader.locator(".ccFrame")).toHaveCount(6);
  await reader.getByLabel("定位分组").selectOption("5");
  await expect(reader.locator(".cardSection.readerMatch")).toContainText(
    "领航手记",
  );
  await reader.getByLabel("定位分组").selectOption("");
  await expect(reader.locator(".ccFrame")).toHaveCount(6);
  await doClick(p, "关闭大图");
  await expect(btn(p, "展开角色卡")).toBeFocused();
});

test("a project with no sheet can enter the canvas directly, discard safely, then edit the selected group and undo", async ({
  page: p,
}, info) => {
  await openStarter(p, "数值表掷骰");
  await panel(p, "成卡展示");
  const before = await save(p, info.outputPath("start.trpgproject"));
  expect(before.model.sheet).toBeUndefined();
  await doClick(p, "从自由画布开始", "取消排版");
  expect(await save(p, info.outputPath("cancel.trpgproject"))).toEqual(before);
  await doClick(p, "从自由画布开始");
  const row = editor(p).locator(".ceLayer button").first();
  const label = await row.locator("span").innerText();
  await row.click();
  await fill(p, "纵坐标", 32);
  await doClick(p, "应用并编辑分组内容");
  await expect(p.getByLabel("分组标题")).toHaveValue(label);
  const edited = await save(p, info.outputPath("saved.trpgproject"));
  expect(edited.model.sheet?.canvas?.frames.at(-1)?.y).toBe(32);
  expect(edited.manifest.specVersion).toBe("0.2.30");
  await doClick(p, "撤销");
  expect(await save(p, info.outputPath("undone.trpgproject"))).toEqual(before);
});

test("invalid geometry and dangling ids cannot replace a valid local project", async ({
  page: p,
}, info) => {
  await p.goto("/#/studio");
  const project = harbourProject(),
    original = packProject(project);
  const send = async (bytes: Uint8Array) =>
    p
      .getByLabel("选择工程或 MOD")
      .setInputFiles(upload("画布.trpgproject", bytes));
  await send(original);
  const before = await save(p, info.outputPath("before.trpgproject"));
  await doClick(p, "返回工程列表");
  for (const [problem, check] of [
    [{ x: 2000 }, /横坐标|自由画布/],
    [{ section: "missing" }, /分组不存在|自由画布/],
    [{ width: 1600 }, /超出画布|自由画布/],
  ] as const) {
    const parts = unzipSync(original);
    const data = JSON.parse(strFromU8(parts["project.json"]));
    Object.assign(data.def.model.sheet.canvas.frames[0], problem);
    parts["project.json"] = strToU8(JSON.stringify(data));
    await send(zipSync(parts));
    await expect(p.locator(".importNotice")).toContainText(check);
    await expect(btn(p, "导入修复副本")).toHaveCount(0);
    await expect(p.locator(".projectOpen")).toHaveCount(1);
  }
  await p.reload();
  await p.locator(".projectOpen").click();
  expect(await save(p, info.outputPath("after.trpgproject"))).toEqual(before);
});
