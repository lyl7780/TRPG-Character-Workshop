import { test, expect, type Page, type Locator } from "@playwright/test";
import { readFileSync } from "node:fs";
import { unzipSync, zipSync, strToU8, strFromU8 } from "fflate";
import { btn, panel, download, studioServer } from "./studioHelpers";
import { packProject, unpackProject } from "../src/studio/project";
import { loadMod } from "../src/loader";
import { tideBook, tideRoutes } from "../examples/cases/profiles";
import { packCharacter } from "../src/backup";
studioServer();
const editor = (p: Page) =>
  p.getByRole("dialog", { name: "窄屏排版", exact: true });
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
  const { bytes, voyages } = await tideRoutes(true);
  await p.goto("/#/characters");
  await expect(btn(p, "导入角色")).toBeEnabled();
  const saved = packCharacter(voyages[n].t.draft, true, bytes);
  await p
    .getByLabel("角色档文件")
    .setInputFiles(upload("潮声手札.trpgchar", saved));
  await doClick(p, "确认导入副本");
  await p.locator(".openSheet").click();
  await expect(p.locator(".characterCard .ccHost")).toBeVisible();
}
const shot = async (p: Page, name: string) => {
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({
    path: "output/studio/profiles-" + name + ".png",
    animations: "disabled",
  });
};

async function importProject(p: Page, adaptive = true) {
  await p.goto("/#/studio");
  await p
    .getByLabel("选择工程或 MOD")
    .setInputFiles(
      upload("潮声手札.trpgproject", packProject(tideBook(adaptive))),
    );
}
async function edit(p: Page) {
  await panel(p, "成卡展示");
  await doClick(p, "窄屏排版");
  await expect(editor(p)).toBeVisible();
}
const sample = "艾瑞琳·赫卡忒·风暴之眼";

test("out of bounds phone widths, repeated groups and stale references cannot replace a valid local project", async ({
  page: p,
}, info) => {
  await p.goto("/#/studio");
  const project = tideBook(true),
    original = packProject(project);
  const send = async (bytes: Uint8Array) =>
    p
      .getByLabel("选择工程或 MOD")
      .setInputFiles(upload("窄屏.trpgproject", bytes));
  await send(original);
  const before = await save(p, info.outputPath("before.trpgproject"));
  await doClick(p, "返回工程列表");
  for (const [problem, check] of [
    [{ maxWidth: 601 }, /窄屏排版|最大宽度/],
    [{ section: "missing" }, /不存在的分组/],
    [{ section: "heading" }, /分组重复/],
    [{ folded: true }, /单项特写/],
  ] as const) {
    const parts = unzipSync(original);
    const data = JSON.parse(strFromU8(parts["project.json"]));
    const phone = data.def.model.sheet.responsive.phone;
    Object.assign("maxWidth" in problem ? phone : phone.groups[1], problem);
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

const preview = (p: Page) => editor(p).locator(".cpPaper");
async function order(card: Locator, ...expected: string[]) {
  await expect
    .poll(() =>
      card
        .locator(".cardSection")
        .evaluateAll((items) => items.map((e) => e.getAttribute("data-group"))),
    )
    .toEqual(expected);
}
test("two custom profiles preserve the desktop canvas, saved appearance and exact replays, and local history can be undone in one action", async ({
  page: p,
}, info) => {
  await importProject(p, false);
  const original = await save(p, info.outputPath("initial.trpgproject"));
  await edit(p);
  await doClick(p, "启用手机排版");
  await expect(preview(p).locator(".cardSpotlight").first()).toHaveText(
    "角色名",
  );
  await coord(p, "临时试排文字").fill(sample);
  await expect(preview(p)).toContainText(sample);
  await doClick(p, "上移航行本领", "上移登船记录", "设置分组随身行装");
  await editor(p)
    .getByRole("checkbox", { name: "初始收起", exact: true })
    .check();
  await doClick(p, "设置分组领航手记");
  await editor(p)
    .getByRole("checkbox", { name: "初始收起", exact: true })
    .check();
  await doClick(p, "撤销窄屏修改");
  await expect(
    editor(p).getByRole("checkbox", { name: "初始收起", exact: true }),
  ).not.toBeChecked();
  await doClick(p, "重做窄屏修改", "编辑平板排版", "从手机复制");
  await coord(p, "窄屏栏数").selectOption("2");
  for (const label of [
    "角色名",
    "船上职务",
    "航行本领",
    "登船记录",
    "随身行装",
    "领航手记",
  ]) {
    await doClick(p, "设置分组" + label);
    await coord(p, "本组占宽").selectOption(
      label === "领航手记" || label === "随身行装" ? "wide" : "narrow",
    );
    if (label === "随身行装" || label === "领航手记")
      await editor(p)
        .getByRole("checkbox", { name: "初始收起", exact: true })
        .uncheck();
  }
  await doClick(p, "应用排版");
  const saved = await save(p, info.outputPath("device.trpgproject"));
  expect(saved.manifest.specVersion).toBe("0.2.32");
  expect(JSON.stringify(saved)).not.toContain(sample);
  expect(saved.model).toEqual(tideBook(true).def.model);
  await doClick(p, "撤销");
  expect(await save(p, info.outputPath("undo.trpgproject"))).toEqual(original);
  await doClick(p, "重做");
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await p.reload();
  await edit(p);
  await doClick(p, "设置分组角色名");
  await expect(coord(p, "临时试排文字")).toHaveValue("");
  await doClick(p, "取消窄屏修改");
  const file = info.outputPath("revision.trpgmod");
  await download(p, "导出 MOD", file);
  expect((await loadMod(readFileSync(file))).model).toEqual(saved.model);
});

test("changing trial width alone is lossless and the live editor uses measured card widths, including both sides of each breakpoint", async ({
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
  await doClick(p, "窄屏排版");
  const dialog = editor(p);

  const card = preview(p),
    layout = card.locator(".cardSections");
  await expect(card).toContainText("栖遥");
  await expect(card).not.toContainText("白、白、蓝");
  await shot(p, "studio");
  await doClick(p, "展开分组随身行装");
  await expect(card).toContainText("白、白、蓝");
  await doClick(p, "编辑平板排版", "设置分组航行本领");
  await shot(p, "tablet");
  for (const w of [481, 880, 881, 480, 320, 340, 260, 1440]) {
    await fill(p, "试读宽度", w);
    await expect
      .poll(() =>
        card.locator(".characterCard").evaluate((el) => el.clientWidth),
      )
      .toBe(w);
    if (w > 880) await expect(layout).toHaveAttribute("data-paper", "true");
    else
      await expect(layout).toHaveAttribute(
        "data-device",
        w <= 480 ? "phone" : "tablet",
      );
    await fits(card);
  }
  await expect(btn(p, "应用排版")).toBeDisabled();
  await doClick(p, "取消窄屏修改");
  await expect(p.getByLabel("使用上次试跑结果")).toBeChecked();
  expect((await save(p, info.outputPath("same.trpgproject"))).model).toEqual(
    tideBook(true).def.model,
  );
});

test("phone, tablet and canvas are independently reversible, with readable mixed groups even on tiny screens", async ({
  page: p,
}, info) => {
  await importProject(p);
  await edit(p);
  await fill(p, "宽度上限", 303);
  await expect(coord(p, "宽度上限")).toHaveValue("320");
  await fill(p, "宽度上限", 720);
  await expect(coord(p, "宽度上限")).toHaveValue("600");
  await coord(p, "窄屏栏数").selectOption("2");
  await doClick(p, "设置分组航行本领");
  await coord(p, "本组展示方式").selectOption("list");
  await coord(p, "本组占宽").selectOption("narrow");
  await expect(
    preview(p).locator('[data-group="skills"] .cardValues'),
  ).toHaveAttribute("data-view", "list");
  await doClick(p, "展开全部 · 2", "设置分组角色名");
  await coord(p, "临时试排文字").fill(sample.repeat(6));
  await coord(p, "本组占宽").selectOption("narrow");
  for (const w of [339, 340, 392, 451, 600]) {
    await fill(p, "试读宽度", w);
    await expect
      .poll(() =>
        preview(p)
          .locator(".cardSections")
          .evaluate(
            (el) => getComputedStyle(el).gridTemplateColumns.split(" ").length,
          ),
      )
      .toBe(w >= 340 ? 2 : 1);
    await fits(preview(p));
    expect(
      await preview(p)
        .locator(".cardSection,.characterValue,.cardSectionTitle")
        .evaluateAll((es) =>
          es.every((e) => e.scrollWidth <= e.clientWidth + 1),
        ),
    ).toBe(true);
  }
  await doClick(p, "编辑平板排版");
  for (const width of [1024, 821, 820, 720, 390, 320]) {
    await p.setViewportSize({ width, height: 820 });
    for (const child of [".csTop", ".csOptions", ".csViewport", ".csPreview"])
      await fits(editor(p).locator(child));
    await expect(preview(p).locator(".cardSections")).toHaveAttribute(
      "data-device",
      "tablet",
    );
  }
  await p.setViewportSize({ width: 1280, height: 900 });
  p.once("dialog", (d) => d.dismiss());
  await doClick(p, "移除平板排版");
  await expect(coord(p, "宽度上限")).toHaveValue("880");
  p.once("dialog", (d) => d.accept());
  await doClick(p, "移除平板排版", "编辑手机排版");
  await doClick(p, "设置分组航行本领", "重置本组", "恢复原顺序");
  await expect(coord(p, "本组展示方式")).toHaveValue("auto");
  p.once("dialog", (d) => d.accept());
  await doClick(p, "移除手机排版", "应用排版");
  expect(
    (await save(p, info.outputPath("no-views.trpgproject"))).model,
  ).toEqual(tideBook().def.model);
});

test("the player can switch modes, unfold, inspect values, and locate the tail of a hidden note without losing the previous manual expansion", async ({
  page: p,
}) => {
  await importVoyage(p, 2);
  const card = p.locator(".characterCard");
  await p.setViewportSize({ width: 390, height: 910 });
  await order(card, "heading", "duty", "skills", "history", "cargo", "guide");
  await expect(card.locator("h1")).toHaveText("黎照");
  await expect(card).not.toContainText("回到雾港");
  await shot(p, "phone");
  await doClick(p, "展开全部 · 2");
  await expect(card).toContainText("回到雾港");
  await doClick(p, "恢复折叠", "自由画布");
  await expect(card.locator(".ccFrame")).toHaveCount(6);
  await doClick(p, "顺序阅读");
  await order(card, "heading", "duty", "cargo", "skills", "history", "guide");
  await expect(card).toContainText("回到雾港");
  await doClick(p, "手机排版", "展开分组领航手记");
  await expect(card).toContainText("回到雾港");
  await doClick(p, "展开角色卡");
  const reader = p.locator(".cardReader");
  await expect(reader.locator(".readerSize")).toContainText("手机排版");
  await reader
    .getByRole("button", { name: "展开分组随身行装", exact: true })
    .click();
  await reader.getByLabel("查找卡上内容").fill("回到雾港");
  await expect(reader.locator(".readerMatch")).toContainText("回到雾港");
  await expect(reader.locator(".readerMatch")).toBeInViewport();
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
  await doClick(p, "清空查找");
  await expect(
    reader.getByRole("button", { name: "收起分组随身行装" }),
  ).toBeVisible();
  await expect(reader).not.toContainText("回到雾港");
  await reader.getByLabel("定位分组").selectOption("5");
  await expect(reader.locator(".cardSection.readerMatch")).toContainText(
    "领航手记",
  );
  await doClick(p, "关闭大图");
  await expect(reader).toHaveCount(0);
  await expect(card).toContainText("回到雾港");
  await card.getByRole("button", { name: /查看辨向的数值来源/ }).click();
  await expect(p.locator(".breakdown")).toContainText("辨向的数值来源");
});

test("an ineligible section never reappears, even after expanding, changing width and searching", async ({
  page: p,
}) => {
  await importVoyage(p, 1);
  const card = p.locator(".characterCard");
  // A resize happens before ResizeObserver can switch the document layout.
  // Capture that frame as well as the settled phone, tablet and desktop views.
  await card.evaluate((el) => {
    const record = () => {
      const n = el.scrollWidth - el.clientWidth;
      if (n > 1) el.setAttribute("data-resize-overflow", String(n));
    };
    window.addEventListener("resize", record);
  });
  for (const width of [320, 390, 720, 848, 1280, 390]) {
    await p.setViewportSize({ width, height: 826 });
    if (width < 1000)
      await expect(card.locator(".cardSections")).toHaveAttribute(
        "data-device",
        width < 500 ? "phone" : "tablet",
      );
    else
      await expect(card.locator(".ccBoundary")).toHaveAttribute(
        "data-paper",
        "true",
      );
    expect(await card.getAttribute("data-resize-overflow")).toBeNull();
    await expect(card.locator(".cardSection")).toHaveCount(5);
    await expect(card).not.toContainText("领航手记");
    await fits(card);
  }
  await doClick(p, "展开全部 · 1");
  await expect(card).not.toContainText("领航手记");
  await doClick(p, "展开角色卡");
  const reader = p.locator(".cardReader");
  await reader.getByLabel("查找卡上内容").fill("领航手记");
  await expect(reader.locator(".readerMatch")).toHaveCount(0);
  await expect(reader.getByLabel("定位分组")).not.toContainText("领航手记");
});
