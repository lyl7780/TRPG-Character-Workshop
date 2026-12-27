import { test, expect, chromium, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";
import { unpackProject, packProject, addNode } from "../src/studio/project";
import { blankProject } from "../src/studio/start";
import { saveGroup, setNote } from "../src/studio/canvasMeta";
import {
  studioServer,
  btn,
  download,
  openStarter,
  panel,
} from "./studioHelpers";

studioServer();
const chosen = (p: Page) => p.locator('.graphNode[aria-pressed="true"]');
const modal = (p: Page) => p.getByRole("dialog");
const action = (p: Page, name: string) =>
  modal(p).getByRole("button", { name, exact: true });
const note = (p: Page) => p.getByLabel("节点作者备注");
const name = (p: Page) => modal(p).getByLabel("分组名称");
const positions = (p: Page) =>
  p.locator("[data-node]").evaluateAll((nodes) =>
    Object.fromEntries(
      nodes.map((node) => {
        const el = node as HTMLElement;
        return [
          el.dataset.node,
          [parseFloat(el.style.left), parseFloat(el.style.top)],
        ];
      }),
    ),
  );
async function routes(p: Page) {
  await btn(p, "节点 翻越山岭").click();
  await btn(p, "节点 沿河而行").click({ modifiers: ["Shift"] });
  await btn(p, "新建分组").click();
  await expect(name(p)).toBeFocused();
  await name(p).fill("分路探索");
  await action(p, "松绿").click();
  await modal(p)
    .getByLabel("分组备注")
    .fill("比较山路和水路的选择，核对汇合页。");
  await action(p, "创建分组").click();
  await expect(p.locator(".memberName")).toHaveText("分路探索 · 2");
}
async function list(p: Page) {
  await btn(p, "流程分组").click();
  await expect(modal(p)).toHaveAccessibleName("流程分组");
}
test("Organize a selection, preserve edits through reload and recover the same annotations from backup", async ({
  page: p,
  browser,
  baseURL,
}, info) => {
  await openStarter(p, "条件分支");
  const before = await positions(p);
  await routes(p);
  await expect(chosen(p)).toHaveCount(2);
  await expect(p.locator('.graphNode[data-tone="green"]')).toHaveCount(2);
  await btn(p, "撤销").click();
  await expect(p.locator(".memberName")).toHaveCount(0);
  await btn(p, "重做").click();
  await btn(p, "节点 翻越山岭").click();
  await p
    .locator(".canvasMembership summary")
    .filter({ hasText: "作者备注" })
    .click();
  await note(p).fill("待核对绳索的价格\n仅供编辑查看");
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await expect(p.locator(".noteIcon")).toHaveCount(1);
  await btn(p, "选择整组").click();
  await expect(chosen(p)).toHaveCount(2);
  await btn(p, "编辑分组").click();
  await name(p).fill("临时名称");
  await action(p, "珊瑚").click();
  await modal(p)
    .getByRole("checkbox", { name: /是否走山路/ })
    .check();
  await action(p, "取消").click();
  await expect(p.locator(".memberName")).toHaveText("分路探索 · 2");
  expect(await positions(p)).toEqual(before);
  await p.reload();
  await expect(p.locator('.graphNode[data-tone="green"]')).toHaveCount(2);
  await btn(p, "查找节点").click();
  await p.getByLabel("搜索节点").fill("分路探索 绳索");
  await expect(modal(p).getByRole("listbox").getByRole("option")).toHaveCount(
    1,
  );
  await p.getByLabel("搜索节点").press("Enter");
  await expect(chosen(p)).toHaveAttribute("data-node", "high");
  await p.getByText("作者备注 · 已填写", { exact: true }).click();
  await expect(note(p)).toHaveValue("待核对绳索的价格\n仅供编辑查看");
  const backup = info.outputPath("routes.trpgproject");
  await download(p, "备份工程", backup);
  const project = unpackProject(readFileSync(backup));
  expect(project.canvas?.notes[0].node).toBe("high");
  expect(project.canvas?.groups[0].nodes).toEqual(["high", "low"]);
  await panel(p, "工程信息");
  const copy = info.outputPath("plain.trpgproject");
  await download(p, "导出无分组和备注的副本", copy);
  const content = unzipSync(readFileSync(copy));
  expect(content["canvas.json"]).toBeUndefined();
  expect(
    Buffer.from(content["project.json"]).equals(
      Buffer.from(unzipSync(readFileSync(backup))["project.json"]),
    ),
  ).toBe(true);
  const plain = unpackProject(readFileSync(copy));
  expect(plain.layout).toEqual(project.layout);
  expect(plain.canvas).toBeUndefined();
  await panel(p, "车卡流程");
  await expect(p.locator(".noteIcon")).toHaveCount(1);
  await expect(p.locator(".graphNode[data-tone]")).toHaveCount(2);
  const file = info.outputPath("routes.trpgmod");
  await download(p, "导出 MOD", file);
  const published = unzipSync(readFileSync(file));
  expect(published["canvas.json"]).toBeUndefined();
  expect(
    Object.values(published)
      .map((b) => Buffer.from(b).toString())
      .join("\n"),
  ).not.toContain("仅供编辑查看");
  const alt = process.env.TCW_PRACTICE_PLAYER;
  const reader = alt ? await chromium.launch({ channel: alt }) : browser;
  const other = await reader.newPage({ baseURL });
  try {
    await other.goto("/#/studio");
    await other.getByLabel("选择工程或 MOD").setInputFiles(backup);
    await expect(other.locator(".noteIcon")).toHaveCount(1);
    await btn(other, "节点 翻越山岭").click();
    await other.getByText("分组备注", { exact: true }).click();
    await expect(other.locator(".canvasMembership")).toContainText(
      "核对汇合页",
    );
    await list(other);
    other.once("dialog", (d) => d.accept());
    await action(other, "解散分组 分路探索").click();
    await expect(other.locator(".graphNode[data-tone]")).toHaveCount(0);
    await expect(other.locator(".noteIcon")).toHaveCount(1);
    expect(await positions(other)).toEqual(before);
    await btn(other, "撤销").click();
    await expect(other.locator(".graphNode[data-tone]")).toHaveCount(2);
  } finally {
    await other.close();
    if (alt) await reader.close();
  }
});
test("Build groups in the toolbar, find free members and follow folded paths back to their original steps", async ({
  page: p,
}) => {
  await openStarter(p, "条件分支");
  const before = await positions(p);
  await routes(p);
  await btn(p, "节点 选择路线").click();
  await list(p);
  await action(p, "新建分组").click();
  const submit = action(p, "创建分组");
  await expect(submit).toBeDisabled();
  await expect(
    modal(p).getByRole("checkbox", { name: /翻越山岭/ }),
  ).toBeDisabled();
  const filter = modal(p).getByLabel("筛选分组成员");
  await filter.fill("fork");
  await expect(modal(p).getByRole("checkbox")).toHaveCount(1);
  await modal(p)
    .getByRole("checkbox", { name: /是否走山路/ })
    .check();
  await name(p).fill(" 分路探索 ");
  await expect(submit).toBeDisabled();
  await expect(modal(p)).toContainText("已有同名分组");
  await name(p).fill("启程与准备");
  await filter.clear();
  await modal(p)
    .getByLabel("分组备注")
    .fill("核对入口处的路线选择，分别试跑两个方向。");
  await action(p, "藤紫").click();
  await p.screenshot({ path: "output/studio/canvas-groups.png" });
  await submit.click();
  await list(p);
  await modal(p).getByLabel("搜索流程分组").fill("汇合");
  await expect(modal(p).locator(".findMembers")).toHaveCount(1);
  await modal(p).locator(".findMembers").click();
  await expect(chosen(p)).toHaveCount(2);
  await expect(chosen(p).first()).toBeInViewport();
  await btn(p, "折叠总览").click();
  await expect(p.locator(".foldedGroup")).toHaveCount(2);
  await expect(p.locator(".foldedView .graphNode")).toHaveCount(4);
  await expect(p.locator(".foldedView polyline")).toHaveCount(5);
  await expect(p.locator(".foldedView .wireHandle")).toHaveCount(0);
  await expect(
    p.locator(".graphPaper text").filter({ hasText: "2 条" }),
  ).toHaveCount(3);
  const edges = p.locator(".outlineEdges").first();
  await edges.locator("summary").click();
  await expect(edges.getByRole("button")).toHaveCount(7);
  await p.screenshot({ path: "output/studio/canvas-folded.png" });
  await edges.getByRole("button").filter({ hasText: "fork → low" }).click();
  await expect(chosen(p)).toHaveAttribute("data-node", "fork");
  await list(p);
  await action(p, "折叠总览").click();
  for (let i = 0; i < 5; i++) await btn(p, "放大总览").click();
  const canvas = p.getByRole("region", { name: "分组总览画布" });
  const box = (await canvas.boundingBox())!;
  const prior = await canvas.evaluate((el) => el.scrollLeft);
  await p.mouse.move(box.x + box.width * 0.7, box.y + 24);
  await p.mouse.down();
  await p.mouse.move(box.x + box.width * 0.4, box.y + 24, { steps: 5 });
  await p.mouse.up();
  expect(await canvas.evaluate((el) => el.scrollLeft)).toBeGreaterThan(prior);
  await btn(p, "适应总览").click();
  await btn(p, "展开分组 启程与准备").click();
  await expect(p.locator(".foldedGroup")).toHaveCount(1);
  await btn(p, "展开全部").click();
  await expect(p.locator(".foldedView .graphNode")).toHaveCount(6);
  await expect(p.locator(".foldedView polyline")).toHaveCount(9);
  await btn(p, "折叠全部").click();
  await btn(p, "在总览展开 分路探索").click();
  await btn(p, "编辑节点 沿河而行 · low").click();
  await expect(chosen(p)).toHaveAttribute("data-node", "low");
  await expect(chosen(p)).toBeInViewport({ ratio: 0.999 });
  expect(await positions(p)).toEqual(before);
  await expect(p.getByLabel("返回目标")).toHaveValue("begin");
  await btn(p, "撤销").click();
  await expect(p.locator('.graphNode[data-tone="purple"]')).toHaveCount(0);
  await expect(p.locator(".graphNode[data-tone]")).toHaveCount(2);
});
test("Editing membership is one step, and inserting pages or notices preserves manual positions", async ({
  page: p,
}) => {
  await openStarter(p, "条件分支");
  await routes(p);
  await list(p);
  await action(p, "编辑分组 分路探索").click();
  await modal(p)
    .getByRole("checkbox", { name: /沿河而行/ })
    .uncheck();
  await modal(p)
    .getByRole("checkbox", { name: /核对旅途/ })
    .check();
  await name(p).fill("山路复核");
  await action(p, "保存分组").click();
  await expect(p.locator(".memberName")).toHaveText("山路复核 · 2");
  await btn(p, "节点 翻越山岭").click();
  await chosen(p).press("ArrowRight");
  const before = await positions(p);
  await btn(p, "在此后插入页面").click();
  await expect(p.locator(".graphNode")).toHaveCount(7);
  expect(await positions(p)).toMatchObject(before);
  await expect(p.getByLabel("返回目标")).toHaveValue("high");
  const middle = await positions(p);
  await btn(p, "在此后插入说明").click();
  expect(await positions(p)).toMatchObject(middle);
  await expect(p.locator(".graphNode")).toHaveCount(8);
  await btn(p, "撤销").click();
  await btn(p, "撤销").click();
  expect(await positions(p)).toEqual(before);
  await btn(p, "节点 翻越山岭").click();
  await btn(p, "删除此页").click();
  await btn(p, "节点 核对旅途").click();
  await expect(p.locator(".memberName")).toHaveText("山路复核 · 1");
  await btn(p, "撤销").click();
  await expect(p.locator(".memberName")).toHaveText("山路复核 · 2");
  await list(p);
  await action(p, "折叠总览").click();
  await btn(p, "返回编辑").click();
  await expect(p.locator(".graphNode")).toHaveCount(6);
  expect(await positions(p)).toEqual(before);
});
test.describe("Large annotated drafts", () => {
  test.use({ hasTouch: true });
  test("Long names, notes, repeated labels and the 120th node stay usable on compact screens", async ({
    page: p,
  }) => {
    const project = blankProject();
    addNode(project, "page", "start");
    for (let i = 1; i < 119; i++) addNode(project, "notice", "part" + i);
    addNode(project, "end", "last");
    const label = "作者测试".repeat(12);
    saveGroup(project, {
      id: "lastGroup",
      label,
      color: "gold",
      nodes: ["part118", "last"],
      note: "请检查".repeat(200),
    });
    setNote(project, "last", "备注".repeat(300));
    await p.goto("/#/studio");
    await p.getByLabel("选择工程或 MOD").setInputFiles({
      name: "长流程.trpgproject",
      mimeType: "application/zip",
      buffer: Buffer.from(packProject(project)),
    });
    await expect(p.locator(".graphNode")).toHaveCount(120);
    for (const width of [768, 390, 320]) {
      await p.setViewportSize({ width, height: 750 });
      await list(p);
      await expect(modal(p)).toBeInViewport({ ratio: 1 });
      await expect
        .poll(() => modal(p).evaluate((el) => el.scrollWidth - el.clientWidth))
        .toBeLessThanOrEqual(1);
      await action(p, "编辑分组 " + label).click();
      await expect
        .poll(() =>
          p
            .locator(".organizerBody")
            .evaluate((el) => el.scrollWidth - el.clientWidth),
        )
        .toBeLessThanOrEqual(1);
      await modal(p).getByLabel("筛选分组成员").fill("part118");
      await expect(modal(p).getByRole("checkbox")).toBeChecked();
      if (width === 320)
        await p.screenshot({ path: "output/studio/canvas-groups-mobile.png" });
      await action(p, "取消").tap();
      await list(p);
      await modal(p).locator(".findMembers").tap();
      await expect(chosen(p)).toHaveCount(2);
      await expect(chosen(p).last()).toBeInViewport({ ratio: 0.95 });
      await btn(p, "折叠总览").tap();
      await expect
        .poll(() =>
          p
            .locator(".graphBar")
            .evaluate((el) => el.scrollWidth - el.clientWidth),
        )
        .toBeLessThanOrEqual(1);
      await expect(p.locator(".groupOutline")).toContainText("已折叠 1 个");
      await p
        .locator(".groupOutline summary")
        .filter({ hasText: "查看" })
        .tap();
      await p.locator(".groupOutline details[open] button").last().tap();
      await expect(chosen(p)).toHaveAttribute("data-node", "last");
      expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(
        width,
      );
      await expect(btn(p, "撤销")).toBeDisabled();
    }
  });
});
