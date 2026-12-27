import { test, expect, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import templates from "../templates/studio.json" with { type: "json" };
import { starterProject } from "../src/studio/start";
import { newTable } from "../src/studio/records";
import { packProject, type Project } from "../src/studio/project";
import { openStarter, btn, studioServer, panel } from "./studioHelpers";

studioServer();
const dialog = (p: Page) =>
  p.getByRole("dialog", { name: "工程查找", exact: true });
const search = (p: Page) => dialog(p).getByLabel("搜索整个工程");
const see = (p: Page, name: string) =>
  dialog(p).getByRole("button", { name: "查看关联 " + name, exact: true });
const jump = (p: Page, name: string) =>
  dialog(p).getByRole("button", { name: "定位 " + name, exact: true });
const locate = (p: Page) => btn(p, "工程查找").click();
const back = (p: Page) => btn(p, "返回原处").click();
const focus = (p: Page, key: string) =>
  expect(p.locator(".studioCenter :focus")).toHaveAttribute("data-anchor", key);
async function load(p: Page, project: Project) {
  await p.goto("/#/studio");
  await p.getByLabel("选择工程或 MOD").setInputFiles({
    name: "定位测试.trpgproject",
    mimeType: "application/zip",
    buffer: Buffer.from(packProject(project)),
  });
  await expect(btn(p, "工程查找")).toBeVisible();
}

test("Follow a record into its branch and sheet, trace consumers of its entire table and return after renaming", async ({
  page: p,
}) => {
  await openStarter(p, "条件分支");
  await p.keyboard.press("Control+Slash");
  await expect(search(p)).toBeFocused();
  await search(p).fill("乘船");
  await expect(dialog(p).locator(".lookupHit")).toHaveCount(1);
  await search(p).press("Enter");
  await expect(p.getByLabel("记录名称")).toHaveValue("水路");
  await back(p);
  await expect(p.locator('.graphNode[aria-pressed="true"]')).toHaveAttribute(
    "data-node",
    "begin",
  );
  await panel(p, "规则数据");
  await expect(p.getByLabel("记录名称")).toHaveValue("山路");
  await btn(p, "查看记录引用").click();
  await expect(dialog(p).locator(".lookupSubject h4")).toHaveText("山路");
  await expect(dialog(p)).toContainText("直接引用此项 · 3");
  await expect(dialog(p)).toContainText("使用整张表 · 1");
  await expect(see(p, "旅行路线 · path")).toBeVisible();
  await p.screenshot({ path: "output/studio/project-refs.png" });
  await jump(p, "是否走山路 · fork").click();
  await expect(p.locator('.graphNode[aria-pressed="true"]')).toHaveAttribute(
    "data-node",
    "fork",
  );
  await back(p);
  await expect(p.getByLabel("记录名称")).toHaveValue("山路");
  await locate(p);
  await jump(p, "山间行装 · hill").click();
  await expect(p.locator('.sectionList [aria-pressed="true"]')).toHaveAttribute(
    "data-anchor",
    "sheet:hill",
  );
  await back(p);
  await locate(p);
  await see(p, "旅行路线 · path").click();
  await expect(dialog(p).locator(".lookupSubject h4")).toHaveText("旅行路线");
  await jump(p, "选择路线 · common").click();
  await focus(p, "field:path");
  await back(p);
  await expect(p.getByLabel("记录名称")).toHaveValue("山路");
  await expect(btn(p, "撤销")).toBeDisabled();
  await p.getByLabel("记录名称").fill("越岭");
  await locate(p);
  await btn(p, "上一级").click();
  await expect(dialog(p).locator(".lookupSubject h4")).toHaveText("越岭");
  await btn(p, "查找列表").click();
  await search(p).fill("越岭");
  await search(p).press("Shift+Enter");
  await expect(dialog(p)).toContainText("山间行装");
  await p.keyboard.press("Escape");
  await btn(p, "撤销").click();
  await expect(p.getByLabel("记录名称")).toHaveValue("山路");
});

test("A shared field jumps to its instance on the requested page and formula, pool, effect and engineering metadata have distinct focus targets", async ({
  page: p,
}) => {
  const draft = starterProject(templates.pricing);
  draft.def.pages[1].components.push({ type: "input", bind: "name" });
  draft.def.rules.effects.push({
    source: "reader",
    field: "role",
    target: "search",
    add: 1,
  });
  await load(p, draft);
  await locate(p);
  await search(p).fill("姓名");
  await see(p, "姓名 · name").click();
  await jump(p, "分配研习点 · points").click();
  await focus(p, "field:name");
  await expect(p.locator('.pageTabs [aria-pressed="true"]')).toContainText(
    "分配研习点",
  );
  await locate(p);
  await btn(p, "查找列表").click();
  await search(p).fill("调查");
  await see(p, "调查 · search").click();
  await jump(p, "专精 · focus").click();
  await focus(p, "formula:focus");
  await locate(p);
  await jump(p, "研习点 · study").click();
  await focus(p, "pool:study");
  await back(p);
  await focus(p, "formula:focus");
  await locate(p);
  await jump(p, "观星员 → 调查 · 第 1 条").click();
  await focus(p, "effect:0:role:reader:search");
  await locate(p);
  await btn(p, "查找列表").click();
  await search(p).fill("角色名称来源");
  await search(p).press("Enter");
  await focus(p, "info:nameField");
  await expect(btn(p, "撤销")).toBeDisabled();
});

test("Qualified IDs separate duplicate rows across tables and selecting an archived result opens the right tab", async ({
  page: p,
}) => {
  const draft = starterProject(templates.linkedChoices);
  const table = newTable(draft.def, "备用仓库", "records", "other");
  table.rows.push({
    id: "rope",
    name: "绳索",
    description: "待清点Ａ１７",
    archived: true,
  });
  await load(p, draft);
  await locate(p);
  await dialog(p).getByLabel("工程查找范围").selectOption("规则数据");
  await search(p).fill("绳索");
  await expect(dialog(p).locator(".lookupHit")).toHaveCount(3);
  await expect(
    dialog(p).locator(".lookupHit strong").filter({ hasText: "绳索" }),
  ).toHaveCount(2);
  await expect(dialog(p).locator(".hitExcerpt mark")).toHaveText("绳索");
  await search(p).press("ArrowDown");
  await search(p).press("Enter");
  await expect(p.getByLabel("数据表名称")).toHaveValue("备用仓库");
  await expect(btn(p, "恢复记录")).toBeVisible();
  await btn(p, "查看记录引用").click();
  await expect(dialog(p)).not.toContainText("选项加值");
  await btn(p, "查找列表").click();
  await search(p).fill("A17");
  await expect(dialog(p).locator(".lookupHit")).toHaveCount(1);
  await search(p).fill("用途 category");
  await search(p).press("Enter");
  await focus(p, "column:category");
  await expect(p.getByLabel("数据表名称")).toHaveValue("装备清单");
  await btn(p, "查看整表引用").click();
  await jump(p, "随身装备 · gear").click();
  await focus(p, "field:gear");
  await back(p);
  await expect(p.getByLabel("数据表名称")).toHaveValue("装备清单");
  await focus(p, "column:category");
  await expect(btn(p, "撤销")).toBeDisabled();
});
test("Searching PDF widgets crosses mapping blocks and filters, and returning finds the original occurrence", async ({
  page: p,
}) => {
  const draft = starterProject(templates.branchJourney);
  const doc = await PDFDocument.create(),
    first = doc.addPage([500, 640]),
    second = doc.addPage([500, 640]),
    form = doc.getForm();
  const name = form.createTextField("Shared.Name");
  for (const pg of [first, second])
    name.addToPage(pg, { x: 30, y: 560, width: 220, height: 35 });
  for (let i = 0; i < 45; i++)
    form.createTextField("Extra." + i).addToPage(second, {
      x: 30 + (i % 6) * 70,
      y: 30 + Math.floor(i / 6) * 55,
      width: 42,
      height: 30,
    });
  form
    .createCheckBox("Check Box56.2")
    .addToPage(second, { x: 40, y: 500, width: 20, height: 20 });
  draft.template = await doc.save();
  draft.def.pdf.mode = "editable";
  draft.def.pdf.bindings = [
    { type: "text", field: "Shared.Name", source: "name" },
    {
      type: "checkbox",
      field: "Check Box56.2",
      source: "path",
      equals: "hill",
    },
  ];
  await load(p, draft);
  await panel(p, "PDF 映射");
  await expect(p.locator(".mapProgress")).toContainText("2 / 47");
  await btn(p, "定位 Shared.Name").click();
  await btn(p, "切换位置 Shared.Name").click();
  await expect(btn(p, "纸面字段 Shared.Name 位置 2")).toBeInViewport();
  await p.getByLabel("搜索字段").fill("Shared");
  await locate(p);
  await search(p).fill("Extra.44");
  await search(p).press("Enter");
  await expect(p.getByLabel("绑定 Extra.44", { exact: true })).toBeFocused();
  await expect(btn(p, "纸面字段 Extra.44")).toHaveAttribute(
    "data-current",
    "true",
  );
  await back(p);
  await expect(btn(p, "纸面字段 Shared.Name 位置 2")).toHaveAttribute(
    "data-current",
    "true",
  );
  await locate(p);
  await search(p).fill("check ５６.２");
  await search(p).press("Shift+Enter");
  await jump(p, "山路 · hill").click();
  await expect(p.getByLabel("记录名称")).toHaveValue("山路");
  await btn(p, "查看记录引用").click();
  await jump(p, "Check Box56.2 · 复选框").click();
  await expect(
    p.getByLabel("绑定 Check Box56.2", { exact: true }),
  ).toBeFocused();
  await expect(btn(p, "纸面字段 Check Box56.2")).toHaveAttribute(
    "data-current",
    "true",
  );
  await expect(btn(p, "撤销")).toBeDisabled();
});

test("Long results, keyboard selection, compact layouts and flow shortcuts remain independent", async ({
  page: p,
}) => {
  const draft = starterProject(templates.pricing);
  const table = newTable(draft.def, "藏品索引", "records", "examples");
  for (let i = 0; i < 160; i++)
    table.rows.push({
      id: "rec" + i,
      name: i === 0 ? "长名称".repeat(90) : "手工藏品 " + i,
      description: "示例信息",
    });
  await load(p, draft);
  await p.keyboard.press("Control+k");
  await expect(p.getByLabel("搜索节点")).toBeVisible();
  await p.keyboard.press("Control+Slash");
  await expect(dialog(p)).not.toBeVisible();
  await p.keyboard.press("Escape");
  await locate(p);
  await search(p).fill("示例信息");
  await expect(dialog(p).locator(".lookupHit")).toHaveCount(40);
  await btn(p, "再显示 40 项").click();
  await expect(dialog(p).locator(".lookupHit")).toHaveCount(80);
  await search(p).fill("藏品索引");
  await dialog(p).getByLabel("工程查找范围").selectOption("规则数据");
  for (const [width, height] of [
    [1280, 900],
    [768, 700],
    [390, 800],
    [320, 660],
    [640, 350],
  ]) {
    await p.setViewportSize({ width, height });
    for (const el of [dialog(p), p.locator(".lookupList")]) {
      await expect
        .poll(() => el.evaluate((el) => el.scrollWidth - el.clientWidth))
        .toBeLessThanOrEqual(1);
    }
    await expect(btn(p, "关闭工程查找")).toBeInViewport();
    await expect(dialog(p).locator(".lookupHit").first()).toBeInViewport();
    if (width === 390)
      await p.screenshot({ path: "output/studio/project-find-mobile.png" });
  }
  await p.setViewportSize({ width: 1280, height: 900 });
  await search(p).fill("从未包含的内容");
  await btn(p, "清空筛选").click();
  await expect(search(p)).toBeFocused();
  await search(p).fill("研习");
  await p.mouse.move(2, 2);
  await p.screenshot({ path: "output/studio/project-finder.png" });
  await p.keyboard.press("Escape");
  await expect(btn(p, "撤销")).toBeDisabled();
});
test("Editing an effect cannot silently redirect the previous search to another effect", async ({
  page: p,
}) => {
  const draft = starterProject(templates.pricing);
  draft.def.rules.effects = [
    { field: "role", source: "reader", target: "search", add: 2 },
    { field: "role", source: "scribe", target: "note", add: 1 },
  ];
  await load(p, draft);
  await locate(p);
  await search(p).fill("观星员 调查");
  await search(p).press("Shift+Enter");
  await btn(p, "定位此项").click();
  await btn(p, "删除加值").first().click();
  await locate(p);
  await expect(dialog(p)).toContainText("此项已移除");
  await expect(dialog(p).locator(".lookupSubject")).toHaveCount(0);
  await search(p).fill("抄录员 记录");
  await search(p).press("Enter");
  await focus(p, "effect:0:role:scribe:note");
});
test("Narrow layouts still expose the record action and navigating a long result list restores its scroll position", async ({
  page: p,
}) => {
  const draft = starterProject(templates.pricing);
  const table = newTable(draft.def, "索引", "records", "library");
  for (let i = 0; i < 140; i++)
    table.rows.push({
      id: "entry" + i,
      name: "藏品" + i,
      description: "藏品说明",
    });
  await load(p, draft);
  await locate(p);
  await search(p).fill("藏品");
  await btn(p, "再显示 40 项").click();
  await jump(p, "藏品71 · entry71").click();
  await expect(p.getByLabel("记录名称")).toHaveValue("藏品71");
  await locate(p);
  await expect(jump(p, "藏品71 · entry71")).toBeInViewport();
  await p.keyboard.press("Escape");
  await expect(dialog(p)).toHaveCount(0);
  await locate(p);
  await expect(search(p)).toHaveValue("藏品");
  await expect(jump(p, "藏品71 · entry71")).toBeInViewport();
  await btn(p, "关闭工程查找").click();
  await panel(p, "规则数据");
  for (const width of [1080, 769, 721, 720, 390, 320]) {
    await p.setViewportSize({ width, height: 740 });
    for (const selector of [".recordEditor", ".dataBody"]) {
      await expect
        .poll(() =>
          p.locator(selector).evaluate((el) => el.scrollWidth - el.clientWidth),
        )
        .toBeLessThanOrEqual(1);
    }
  }
  await btn(p, "查看记录引用").click();
  await see(p, "索引 · library").click();
  await expect(btn(p, "回到查找列表")).toBeInViewport();
  await expect(
    dialog(p)
      .locator(".lookupHeading")
      .evaluate((el) => el.scrollWidth - el.clientWidth),
  ).resolves.toBeLessThanOrEqual(1);
  await btn(p, "回到查找列表").click();
  await expect(search(p)).toBeFocused();
});
