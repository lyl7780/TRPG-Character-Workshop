import { test, expect, type Page, type Locator } from "@playwright/test";
import { readFileSync } from "node:fs";
import {
  addNode,
  packProject,
  unpackProject,
  type Project,
} from "../src/studio/project";
import { blankProject } from "../src/studio/start";
import { studioServer, btn, openStarter, download } from "./studioHelpers";

studioServer();
const selected = (p: Page) => p.locator('.graphNode[aria-pressed="true"]');
async function point(item: Locator, x = 0.5, y = 0.5) {
  const box = (await item.boundingBox())!;
  return { x: box.x + x * box.width, y: box.y + y * box.height };
}
async function drag(
  p: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
  abort = false,
) {
  await p.mouse.move(from.x, from.y);
  await p.mouse.down();
  await p.mouse.move(to.x, to.y, { steps: 6 });
  if (abort) await p.keyboard.press("Escape");
  await p.mouse.up();
}
const layout = (p: Page) =>
  p.locator(".graphNode").evaluateAll((nodes) =>
    nodes.map((node) => {
      const el = node as HTMLElement;
      return { x: parseFloat(el.style.left), y: parseFloat(el.style.top) };
    }),
  );
async function loadDraft(p: Page, project: Project) {
  await p.goto("/#/studio");
  await p.getByLabel("选择工程或 MOD").setInputFiles({
    name: "画布.trpgproject",
    mimeType: "application/zip",
    buffer: Buffer.from(packProject(project)),
  });
  await expect(p.locator(".graphNode")).toHaveCount(
    project.def.flows.nodes.length,
  );
}

test("Search the flow by field, table and issue, then connect only compatible destinations", async ({
  page: p,
}) => {
  await openStarter(p, "条件分支");
  const dialog = p.getByRole("dialog");
  const filter = p.getByLabel("筛选节点");
  const term = p.getByRole("combobox", { name: "搜索节点" });
  const results = dialog.getByRole("option");
  await p.keyboard.press("Control+k");
  await expect(term).toBeFocused();
  await term.fill("路线");
  await expect(dialog.locator(".finderResults button")).toHaveCount(2);
  await term.press("ArrowDown");
  await term.press("Enter");
  await expect(selected(p)).toHaveAttribute("data-node", "fork");
  await expect(selected(p)).toBeFocused();
  await btn(p, "查找节点").click();
  await term.fill("旅人不存在");
  await expect(dialog).toContainText("没有匹配的节点");
  await term.fill("攀登工具");
  await expect(dialog.locator(".finderResults button")).toHaveCount(1);
  await expect(dialog.locator(".finderResults")).toContainText("翻越山岭");
  await p.screenshot({ path: "output/studio/flow-finder.png" });
  await term.press("Enter");
  await expect(selected(p)).toHaveAttribute("data-node", "high");
  await btn(p, "连接返回").click();
  await btn(p, "查找连线目标").click();
  await expect(dialog).toHaveAccessibleName("选择连线目标");
  await expect(dialog.locator(".finderResults button")).toHaveCount(3);
  await expect(results.filter({ hasText: "是否走山路" })).toHaveCount(0);
  await term.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(btn(p, "连接返回")).toHaveAttribute("aria-pressed", "true");
  await btn(p, "查找连线目标").click();
  await term.fill("渡口名称");
  await term.press("Enter");
  await expect(p.getByLabel("返回目标")).toHaveValue("low");
  await btn(p, "撤销").click();
  await expect(p.getByLabel("返回目标")).toHaveValue("begin");
  await btn(p, "添加节点").click();
  await btn(p, "流程说明").click();
  await btn(p, "查找节点").click();
  await filter.selectOption("missing");
  await expect(dialog.locator(".finderResults button")).toHaveCount(1);
  await expect(dialog.locator(".finderResults")).toContainText("未接入入口");
  await term.press("Enter");
  await expect(selected(p)).toContainText("流程说明");
});

test("Marquee selection, cancelled gesture, movement and group arrangement are undoable as single edits", async ({
  page: p,
}, info) => {
  await openStarter(p, "数值表掷骰");
  const a = btn(p, "节点 旅人和行装"),
    b = btn(p, "节点 分配历练点"),
    c = btn(p, "节点 核对数据");
  const original = await layout(p);
  await btn(p, "框选节点").click();
  await drag(p, await point(b, 1.14, 1.33), await point(a, -0.12, -0.2));
  await expect(selected(p)).toHaveCount(2);
  await expect(btn(p, "框选节点")).toHaveAttribute("aria-pressed", "false");
  await expect(btn(p, "撤销")).toBeDisabled();
  const origin = await point(a);
  const end = { x: origin.x + 41, y: origin.y + 44 };
  await drag(p, origin, end, true);
  expect(await layout(p)).toEqual(original);
  await expect(btn(p, "撤销")).toBeDisabled();
  await drag(p, origin, end);
  const moved = await layout(p);
  expect(moved[0].x).toBeGreaterThan(original[0].x);
  expect(moved[0].y).toBeGreaterThan(original[0].y);
  expect(moved[1].x - moved[0].x).toBe(272);
  expect(moved[1].y).toBe(moved[0].y);
  expect(moved.slice(2)).toEqual(original.slice(2));
  await btn(p, "撤销").click();
  expect(await layout(p)).toEqual(original);
  await btn(p, "重做").click();
  expect(await layout(p)).toEqual(moved);
  await btn(p, "排成一列").click();
  const aligned = await layout(p);
  expect(aligned[1]).toEqual({ x: moved[0].x, y: moved[0].y + 192 });
  await c.click({ modifiers: ["Shift"] });
  await expect(selected(p)).toHaveCount(3);
  await expect(btn(p, "左对齐")).toHaveAttribute("aria-disabled", "true");
  await p.screenshot({ path: "output/studio/flow-group.png" });
  await btn(p, "撤销").click();
  expect(await layout(p)).toEqual(moved);
  await btn(p, "重做").click();
  await btn(p, "退出多选").click();
  await a.focus();
  await p.keyboard.press("Control+a");
  await expect(selected(p)).toHaveCount(4);
  await p.keyboard.press("Shift+ArrowRight");
  const final = aligned.map((v) => ({ ...v, x: v.x + 24 }));
  expect(await layout(p)).toEqual(final);
  await p.keyboard.press("Escape");
  await expect(selected(p)).toHaveCount(1);
  await expect(p.locator(".saveState")).toHaveText("已保存");
  const file = info.outputPath("moved.trpgproject");
  await download(p, "备份工程", file);
  expect(Object.values(unpackProject(readFileSync(file)).layout)).toEqual(
    final,
  );
  await p.reload();
  await expect(a).toBeVisible();
  expect(await layout(p)).toEqual(final);
});

test("All 120 nodes fit, navigation pans the viewport and does not dirty the draft", async ({
  page: p,
}) => {
  const draft = blankProject();
  addNode(draft, "page", "first");
  for (let i = 1; i < 119; i++) addNode(draft, "notice", "part" + i);
  addNode(draft, "end", "last");
  await loadDraft(p, draft);
  const area = p.locator(".graphScroll"),
    start = btn(p, "节点 页面 1"),
    end = btn(p, "节点 创建完成");
  const scrolled = () => area.evaluate((el) => el.scrollTop);
  await btn(p, "适应画布").click();
  await expect(start).toBeInViewport();
  await expect(end).toBeInViewport();
  expect(
    await area.evaluate((el) => el.scrollHeight - el.clientHeight),
  ).toBeLessThanOrEqual(1);
  await end.click();
  await expect(selected(p)).toHaveAttribute("data-node", "last");
  await expect(end).toBeInViewport();
  expect(await scrolled()).toBeGreaterThan(6000);
  await btn(p, "流程小地图").click();
  const map = btn(p, "移动画布视野");
  await map.click({ position: { x: 15, y: 1 } });
  await expect(start).toBeInViewport();
  await map.press("ArrowDown");
  expect(await scrolled()).toBeGreaterThan(0);
  await btn(p, "定位所选节点").click();
  await expect(end).toBeInViewport();
  await btn(p, "查找节点").click();
  const input = p.getByLabel("搜索节点");
  await input.fill("part103");
  await input.press("Enter");
  await expect(selected(p)).toHaveAttribute("data-node", "part103");
  await expect(selected(p)).toBeInViewport({ ratio: 1 });
  await p.screenshot({ path: "output/studio/flow-map.png" });
  await btn(p, "关闭小地图").click();
  const before = await scrolled();
  const middle = await point(area, 0.48, 0.9);
  await drag(p, middle, { x: middle.x, y: middle.y - 100 });
  expect(await scrolled()).toBeGreaterThan(before);
  await expect(btn(p, "撤销")).toBeDisabled();
});

test("The minimap leaves the located corner node clickable", async ({
  page: p,
}) => {
  const draft = blankProject();
  addNode(draft, "page", "first");
  addNode(draft, "end", "last");
  draft.layout.last = { x: 598, y: 486 };
  await loadDraft(p, draft);
  await btn(p, "流程小地图").click();
  await btn(p, "查找节点").click();
  const input = p.getByLabel("搜索节点");
  await input.fill("创建完成");
  await input.press("Enter");
  await expect(p.locator(".flowMap")).toHaveAttribute("data-left", "true");
  await btn(p, "节点 创建完成").click();
  await expect(selected(p)).toHaveAttribute("data-node", "last");
  await expect(btn(p, "撤销")).toBeDisabled();
});

test.describe("Compact canvas", () => {
  test.use({ hasTouch: true });
  test("A single toolbar stays within its own panel and touch selection works without modifiers", async ({
    page: p,
  }) => {
    await openStarter(p, "条件分支");
    for (const width of [1280, 1061, 900, 768, 721, 720, 390, 360, 320]) {
      await p.setViewportSize({ width, height: 840 });
      const bar = p.locator(".graphBar");
      await expect
        .poll(() => bar.evaluate((el) => el.scrollWidth - el.clientWidth))
        .toBeLessThanOrEqual(1);
      expect(await bar.evaluate((el) => el.clientHeight)).toBeLessThan(58);
      expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(
        width,
      );
    }
    await btn(p, "框选节点").tap();
    await btn(p, "节点 是否走山路").tap();
    await expect(selected(p)).toHaveCount(2);
    await btn(p, "框选节点").tap();
    await btn(p, "查找节点").tap();
    await p.getByLabel("搜索节点").fill("山路");
    await expect(p.getByRole("dialog")).toBeInViewport();
    await p.screenshot({ path: "output/studio/flow-mobile.png" });
    await btn(p, "关闭查找").tap();
    await expect(selected(p)).toHaveCount(2);
  });
});
