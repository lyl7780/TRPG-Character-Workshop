import { test, expect, type Page } from "@playwright/test";
import { pointSources } from "../examples/author/pointSources";
import { btn, studioServer, panel, download } from "./studioHelpers";
import { packProject } from "../src/studio/project";

studioServer();
const reader = (p: Page) =>
  p.getByRole("dialog", { name: /角色卡阅读|成卡大图预览/ });
const query = (p: Page) => reader(p).getByLabel("查找卡上内容");
const open = async (p: Page, project = pointSources()) => {
  await p.goto("/#/studio");
  await p.getByLabel("选择工程或 MOD").setInputFiles({
    name: "数值来源对照.trpgproject",
    mimeType: "application/zip",
    buffer: Buffer.from(packProject(project)),
  });
  await expect(btn(p, "试跑")).toBeEnabled();
};
async function fits(p: Page) {
  const input = query(p);
  expect(
    await input.evaluate(
      (el) =>
        el.getBoundingClientRect().height - el.parentElement!.clientHeight,
    ),
  ).toBeLessThanOrEqual(1);
  for (const el of [
    reader(p),
    reader(p).locator(".readerBody"),
    reader(p).locator(".readerTools"),
  ])
    expect(
      await el.evaluate((e) => e.scrollWidth - e.clientWidth),
    ).toBeLessThanOrEqual(1);
}

test("Pool guidance distinguishes adopted dice, per-pool caps and conditional checks in both editors", async ({
  page: p,
}) => {
  await open(p);
  await download(p, "备份工程", "output/studio/数值来源对照.trpgproject");
  await download(p, "导出 MOD", "output/studio/数值来源对照.trpgmod");
  for (const tab of ["页面布局", "计算与条件"]) {
    await panel(p, tab);
    await expect(p.locator(".fundingInputsNote")).toContainText("引用数值项");
    await expect(p.locator(".budgetTrace")).toContainText(
      "条件加值都不计入预算",
    );
    await expect(p.getByLabel("研读投入上限")).toHaveValue("3");
    await p.locator(".pointLimitsHelp summary").click();
    await expect(p.locator(".pointLimitsHelp")).toContainText("何时校验");
    await expect(p.locator(".pointLimitsHelp")).toContainText("不会改变分配");
  }
  await expect(p.locator(".requirementCard")).toHaveCount(2);
  await expect(btn(p, "撤销")).toBeDisabled();
});

test("A trial compares computed values and source rolls with the same inputs, then shows the live desktop and phone previews", async ({
  page: p,
}) => {
  await open(p);
  const click = (name: string) => btn(p, name).click();
  await click("试跑");
  await p.getByLabel("试跑骰点").selectOption("fixed");
  await p.getByLabel("待用骰面").fill("60 55");
  await p.getByLabel("角色名").fill("松川");
  const choice = (name: string) =>
    p.getByRole("button", { name: new RegExp("^" + name) }).click();
  await click("掷骰");
  await choice("维持");
  await expect(p.locator(".budgetTrace").last()).toContainText("预算 240");
  await choice("提升");
  await expect(
    p
      .getByText("研修提升后，研读至少为 11，请增加投入。", { exact: false })
      .first(),
  ).toBeVisible();
  await p.getByRole("button", { name: /研读分配至上限/ }).click();
  await expect(p.locator(".skill")).toContainText("13");
  await expect(
    p
      .getByText("研修提升后，研读最多为 12，请退回 1 点。", { exact: false })
      .first(),
  ).toBeVisible();
  await expect(p.locator("body")).toContainText("260");
  await expect(p.locator(".budgetTrace").last()).toContainText("预算 240");
  await p.locator(".pointsInput input").fill("2");
  await expect(p.locator(".skill")).toContainText("投入 2");
  await click("完成试跑");
  await expect(btn(p, "编辑成卡展示")).toBeVisible();
  await click("展开角色卡");
  await expect(reader(p)).toContainText("260");
  await query(p).fill("学识 260");
  await expect(reader(p).locator(".readerMatch")).toContainText("260");
  await query(p).press("Escape");
  await expect(reader(p)).toHaveCount(0);
  await click("编辑成卡展示");
  const card = p.locator(".sheetPreview .characterCard");
  await expect(card).toContainText("松川");
  await expect(card).toContainText("260");
  await expect(card).toContainText("238");
  await p.setViewportSize({ width: 900, height: 820 });
  await expect
    .poll(() =>
      card
        .locator(".cardSections")
        .evaluate(
          (el) => getComputedStyle(el).gridTemplateColumns.split(" ").length,
        ),
    )
    .toBe(1);
  await click("放大预览");
  const dialog = reader(p);
  await expect(dialog.locator(".readerSize")).toContainText("双栏 · 试跑结果");
  await expect(dialog.locator(".sectionPick")).toHaveCount(0);
  await dialog.getByLabel("定位分组").selectOption("3");
  await expect(dialog.locator(".readerMatch")).toContainText("238 / 240");
  await query(p).fill("学识");
  await expect(dialog.getByRole("status")).toContainText("1 / 2");
  await query(p).press("Enter");
  await expect(dialog.locator(".readerMatch")).toContainText("260");
  await query(p).press("Shift+Enter");
  await expect(dialog.locator(".readerMatch")).toContainText("65");
  await click("下一个匹配");
  await p.mouse.move(0, 0);
  await p.screenshot({ path: "output/studio/card-reader.png" });
  await click("模拟手机宽度");
  await expect(dialog.locator(".readerSize")).toContainText("单栏");
  await expect(dialog.locator(".readerMatch")).toContainText("260");
  await click("关闭大图");
  await expect(btn(p, "放大预览")).toBeFocused();
  await expect(p.getByLabel("使用上次试跑结果")).toBeChecked();
});

test("Long cards can be navigated by section or content at narrow widths without matching hidden text", async ({
  page: p,
}) => {
  const project = pointSources(),
    sheet = project.def.model.sheet!;
  sheet.sections[0].title = "隐藏标题";
  sheet.sections[0].items = [
    { kind: "field", source: "name", label: "隐藏字段" },
  ];
  for (let i = 0; i < 22; i++)
    sheet.sections.push({
      id: "section" + i,
      title: "观察 " + i + " 天".repeat(40),
      layout: "list",
      note: "手记 " + i + " 本".repeat(26),
      items: [{ kind: "record", source: "edu", label: "第 " + i + " 项" }],
    });
  await open(p, project);
  await panel(p, "成卡展示");
  await btn(p, "放大预览").click();
  const d = reader(p),
    field = query(p);
  await field.fill("隐藏");
  await expect(d.getByRole("status")).toHaveText("无匹配");
  await expect(d).not.toContainText("隐藏标题");
  await expect(d).not.toContainText("隐藏字段");
  for (const [width, height] of [
    [320, 640],
    [390, 800],
    [720, 380],
    [1320, 900],
  ]) {
    await p.setViewportSize({ width, height });
    await field.fill("第 ２１ 项");
    const match = d.locator(".readerMatch");
    await expect(match).toContainText("第 21 项");
    await expect(match).toBeInViewport();
    await fits(p);
    await d.getByLabel("定位分组").selectOption("12");
    await expect(field).toHaveValue("");
    await expect(match).toContainText("手记 8 ");
    await expect(match).toBeInViewport();
  }
  await btn(p, "关闭大图").click();
  await expect(btn(p, "撤销")).toBeDisabled();
});

test("Installed cards only search rendered sections and still link to the player's source detail after reopening", async ({
  page: p,
}, info) => {
  const project = pointSources();
  project.def.model.sheet!.sections.push({
    id: "hidden",
    title: "不该出现的分组",
    layout: "list",
    when: {
      type: "option",
      source: "check",
      table: "steps",
      row: "raise",
      expected: true,
    },
    note: "隐藏内容",
    items: [],
  });
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await open(p, project);
  const click = (name: string) => btn(p, name).click();
  const file = info.outputPath("sample.trpgmod");
  await download(p, "导出 MOD", file);
  await p.goto("/#/rules");
  await expect(btn(p, "导入规则包")).toBeEnabled();
  await p.getByLabel("规则包文件").setInputFiles(file);
  await click("确认安装");
  await click("开始车卡");
  await p.getByLabel("角色名").fill("青鸦");
  await click("掷骰");
  await p.getByRole("button", { name: /^维持/ }).click();
  await click("保存角色");
  await expect(btn(p, "展开角色卡")).toBeVisible();
  await p.reload();
  await p.setViewportSize({ width: 320, height: 720 });
  await click("展开角色卡");
  const d = reader(p);
  await expect(d).toContainText("青鸦");
  await expect(d).not.toContainText("不该出现");
  await query(p).fill("隐藏内容");
  await expect(d.getByRole("status")).toHaveText("无匹配");
  await query(p).fill("学识 × 4");
  await fits(p);
  await expect(d.locator(".readerMatch")).toBeInViewport();
  await d.locator(".readerMatch").click();
  await expect(d).toHaveCount(0);
  await expect(p.locator(".breakdown")).toContainText("推算点数的数值来源");
  expect(errors).toEqual([]);
});
