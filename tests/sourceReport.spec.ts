import { expect, test, type Page, type Locator } from "@playwright/test";
import { btn, panel, studioServer, download } from "./studioHelpers";
import { pointSources } from "../examples/author/pointSources";
import { packProject } from "../src/studio/project";

studioServer();
const detail = (p: Page) => p.locator("dialog.sourceDialog");
const reader = (p: Page) => p.locator("dialog.cardReader");
const press = (p: Page, name: string) => btn(p, name).click();
const rollChoice = (p: Page, name: string) =>
  p.getByRole("button", { name: new RegExp("^" + name) }).click();
async function open(p: Page, project = pointSources()) {
  await p.goto("/#/studio");
  await p.getByLabel("选择工程或 MOD").setInputFiles({
    name: "对照.trpgproject",
    mimeType: "application/zip",
    buffer: Buffer.from(packProject(project)),
  });
  await expect(btn(p, "试跑")).toBeEnabled();
}
async function trial(p: Page) {
  await press(p, "试跑");
  await p.getByLabel("试跑骰点").selectOption("fixed");
  await p.getByLabel("待用骰面").fill("60 55");
  await p.getByLabel("角色名").fill("松川");
}
async function fit(modal: Locator) {
  for (const loc of [modal, modal.locator(".breakdown")])
    await expect
      .poll(() => loc.evaluate((el) => el.scrollWidth - el.clientWidth))
      .toBeLessThanOrEqual(1);
}
test("Budget details use accepted dice and charges, reveal the adjusted value and preserve pending faces", async ({
  page: p,
}) => {
  await open(p);
  await trial(p);
  const m = detail(p),
    button = btn(p, "查看研修点的预算来源");
  await button.click();
  await expect(m).toContainText("待掷骰");
  await expect(m.locator(".sourceJump")).toHaveCount(0);
  await press(p, "关闭明细");
  await press(p, "掷骰");
  await rollChoice(p, "提升");
  const input = p.locator(".pointsInput input");
  await input.fill("2");
  await expect(p.locator(".limitHint")).toHaveText(
    "本池上限 3 点 · 还可投 1 点",
  );
  await expect(p.locator(".allocation .budgetTrace")).toContainText(
    /最终值为 65.*骰点 60/,
  );
  await button.click();
  await expect(m.locator("dd")).toHaveText([
    "0",
    "60 × 4 ＝ 240",
    "240",
    "2",
    "238",
  ]);
  await p.mouse.move(0, 0);
  await p.screenshot({ path: "output/studio/trace-budget.png" });
  await m.locator(".sourceJump").click();
  await expect(m.locator("h2")).toBeFocused();
  await expect(m.locator("dd")).toHaveText(["0", "+5", "+60", "65"]);
  await press(p, "返回上一级");
  await expect(m.locator("dd").last()).toHaveText("238");
  await p.keyboard.press("Escape");
  await expect(m).toHaveCount(0);
  await expect(button).toBeFocused();
  await expect(input).toHaveValue("2");
  await expect(p.getByLabel("待用骰面")).toHaveValue("55");
  await p.locator(".summaryValue").filter({ hasText: "260" }).click();
  await expect(m.locator(".sourceJump")).toContainText("学识 · 65");
  await press(p, "关闭明细");
  await rollChoice(p, "维持");
  await expect(p.locator(".allocation .traceHint")).toHaveCount(0);
  await button.click();
  await expect(m.locator(".sourceJump")).toContainText("最终值 60");
  await press(p, "关闭明细");
  await expect(p.getByLabel("待用骰面")).toHaveValue("55");
});

test("Search, focus and preview survive a nested detail, stale and example layouts do not expose source actions", async ({
  page: p,
}) => {
  await open(p);
  await trial(p);
  await press(p, "掷骰");
  await rollChoice(p, "提升");
  await p.locator(".pointsInput input").fill("2");
  await press(p, "完成试跑");
  await press(p, "展开角色卡");
  const q = reader(p).getByLabel("查找卡上内容"),
    current = reader(p).locator(".readerMatch");
  await q.fill("学识 260");
  await current.click();
  await expect(detail(p).locator(".sourceJump")).toContainText("65");
  await p.mouse.move(0, 0);
  await p.screenshot({ path: "output/studio/trace-source.png" });
  await detail(p).locator(".sourceJump").click();
  await expect(detail(p)).toContainText("选项修正");
  await p.keyboard.press("Escape");
  await expect(detail(p)).toHaveCount(0);
  await expect(q).toHaveValue("学识 260");
  await expect(current).toBeFocused();
  await q.fill("238");
  await current.click();
  await expect(detail(p).locator("dd").last()).toHaveText("238");
  await press(p, "关闭明细");
  await expect(current).toBeFocused();
  await expect(q).toHaveValue("238");
  await press(p, "关闭大图");
  await press(p, "编辑成卡展示");
  const preview = p.locator(".sheetPreview");
  await preview.getByRole("button", { name: /查看学识 × 4的数值来源/ }).click();
  await expect(detail(p)).toContainText("推算点数");
  await press(p, "关闭明细");
  await press(p, "放大预览");
  await reader(p)
    .getByRole("button", { name: /的预算来源/ })
    .click();
  await expect(detail(p)).toContainText("60 × 4");
  await press(p, "关闭明细");
  await press(p, "关闭大图");
  await p.getByLabel("使用上次试跑结果").uncheck();
  await expect(
    preview.getByRole("button", { name: /的数值来源|的预算来源/ }),
  ).toHaveCount(0);
  await p.getByLabel("使用上次试跑结果").check();
  await expect(btn(p, "撤销")).toBeDisabled();
  await panel(p, "计算与条件");
  await p.getByLabel("研读投入上限").fill("2");
  await panel(p, "成卡展示");
  await expect(preview).toContainText("规则已修改");
  await expect(
    preview.getByRole("button", { name: /的数值来源|的预算来源/ }),
  ).toHaveCount(0);
});
test("Cap resets can be cancelled or undone, and zero is a real cap even if current buying capacity is smaller", async ({
  page: p,
}) => {
  await open(p);
  await panel(p, "计算与条件");
  const cap = p.getByLabel("研读投入上限"),
    allowed = p.getByLabel("允许分配给研读");
  await cap.fill("300");
  await press(p, "试分配");
  const demo = p.locator(".poolPreview");
  await expect(demo.locator(".limitHint")).toHaveText(
    "本池上限 300 点 · 还可投 4 点",
  );
  await demo.getByRole("button", { name: /分配至上限/ }).click();
  await expect(demo.locator(".limitHint")).toHaveText(
    "本池上限 300 点 · 还可投 0 点",
  );
  for (const target of [btn(p, "全部不限"), btn(p, "清空选择"), allowed]) {
    const msg = p.waitForEvent("dialog");
    const action = target.click();
    const dialog = await msg;
    const message = dialog.message();
    await dialog.dismiss();
    await action;
    expect(message).toContain("上限");
    await expect(cap).toHaveValue("300");
    await expect(allowed).toBeChecked();
    await expect(demo.locator("input")).toHaveValue("4");
  }
  p.once("dialog", (d) => d.accept());
  await press(p, "全部不限");
  await expect(cap).toHaveValue("");
  await press(p, "撤销");
  await expect(cap).toHaveValue("300");
  await cap.fill("0");
  await expect(cap).toHaveValue("0");
  await expect(demo.locator(".limitHint")).toContainText("上限 0 点");
  await expect(demo.getByRole("button", { name: /分配至上限/ })).toBeDisabled();
  await trial(p);
  await press(p, "掷骰");
  await rollChoice(p, "维持");
  await expect(p.locator(".allocation .limitHint")).toHaveText(
    "本池上限 0 点 · 还可投 0 点",
  );
  await expect(p.locator(".pointsInput input")).toHaveAttribute("max", "0");
  await p.locator(".pointsInput input").fill("1");
  await expect(p.locator(".pointsInput [role=alert]")).toContainText(
    "已保留 0 点",
  );
});

test("Narrow saved cards show the adopted sum, cap and source without writing a revision or exposing the inactive rule", async ({
  page: p,
}, info) => {
  const project = pointSources();
  const title = "修".repeat(70);
  project.def.model.fields.find((f) => f.id === "raw")!.label = title;
  const budget = project.def.model.sheet!.sections.at(-1)!;
  budget.layout = "spotlight";
  delete budget.title;
  delete budget.note;
  await open(p, project);
  const file = info.outputPath("saved.trpgmod");
  await download(p, "导出 MOD", file);
  await p.goto("/#/rules");
  await expect(btn(p, "导入规则包")).toBeEnabled();
  await p.getByLabel("规则包文件").setInputFiles(file);
  for (const b of ["确认安装", "开始车卡"]) await press(p, b);
  await p.getByLabel("角色名").fill("风灯");
  await press(p, "掷骰");
  await rollChoice(p, "提升");
  await p.locator(".pointsInput input").fill("2");
  await press(p, "保存角色");
  await expect(btn(p, "展开角色卡")).toBeVisible();
  await p.reload();
  await p.setViewportSize({ width: 320, height: 670 });
  await press(p, "展开角色卡");
  const trigger = reader(p).getByRole("button", { name: /的预算来源/ });
  await trigger.click();
  await fit(detail(p));
  await expect(detail(p)).toContainText(title);
  const expected = await detail(p).locator("dd").allTextContents();
  expect(Number(expected[2]) - 2).toBe(Number(expected[4]));
  await detail(p).locator(".sourceJump").click();
  await fit(detail(p));
  await expect(detail(p).locator("dd").last()).toHaveText(
    String(Number(expected[2]) / 4 + 5),
  );
  await press(p, "关闭明细");
  await expect(trigger).toBeFocused();
  await press(p, "关闭大图");
  await p.getByRole("button", { name: /查看研读的数值来源/ }).click();
  await expect(p.locator(".breakdown")).toContainText("本池上限 3 点");
  await expect(p.locator(".roleCover")).toContainText("正式版 V1");
  await expect(p.locator(".breakdown dd").last()).toHaveText("12");
});
