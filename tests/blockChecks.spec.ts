import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { unzipSync, strFromU8 } from "fflate";
import { btn, studioServer, openStarter, download } from "./studioHelpers";
import { packCases } from "../src/studio/caseArchive";
import { packProject } from "../src/studio/project";
import { scenarios, twin } from "../examples/cases/matrix";
studioServer();
const click = async (p: Page, ...names: string[]) => {
  for (const name of names) await btn(p, name).click();
};
const open = async (p: Page) => {
  await click(p, "试跑案例");
  await expect(btn(p, "导入案例")).toBeEnabled();
};
const save = async (p: Page, name: string) => {
  await p.getByLabel("案例名称", { exact: true }).fill(name);
  await click(p, "保存为案例");
  await expect(p.locator(".caseList")).toContainText(name);
};
const file = (name: string, bytes: Uint8Array) => ({
  name,
  mimeType: "application/zip",
  buffer: Buffer.from(bytes),
});
const accept = (p: Page) => p.once("dialog", (d) => d.accept());
const book = (p: Page) => p.getByRole("dialog", { name: "试跑案例" });
const group = (p: Page) => book(p).getByLabel("要拦截的操作");
const row = (p: Page) => book(p).getByLabel("目标记录");
const review = (p: Page) => book(p).locator(".caseReview");
const author = async (
  p: Page,
  m: Awaited<ReturnType<typeof twin>>,
  changed = false,
) => {
  await p.goto("/#/studio");
  await expect(btn(p, "新建空白工程")).toBeEnabled();
  await p
    .getByLabel("选择工程或 MOD")
    .setInputFiles(
      file("工程.trpgproject", packProject(changed ? m.revision : m.project)),
    );
  await click(p, "试跑");
  await open(p);
  accept(p);
  await p
    .getByLabel("选择案例文件")
    .setInputFiles(file("案例.trpgtests", packCases(m.cases, m.mod.lock.id)));
  await expect(p.locator(".caseList button")).toHaveCount(m.cases.length);
  await click(p, "全部复测");
  await expect(p.locator(".caseCounts")).toContainText("未复测 0");
};
const screenshot = (p: Page, s: string, key: string) =>
  p.locator(s).screenshot({
    path: "output/studio/block-" + key + ".png",
    animations: "disabled",
  });
test("a first-step requirement can be saved, used as the start of a longer case and exported only with the cases", async ({
  page: p,
}, info) => {
  await openStarter(p, "按组换算");
  await click(p, "试跑");
  await open(p);
  await expect(btn(p, "保存为案例")).toHaveCount(0);
  await click(p, "添加拦截检查");
  await expect(book(p).locator(".blockEditor p")).toContainText(
    /预期拦截.*角色名/,
  );
  await save(p, "姓名不能为空");
  await click(p, "全部复测");
  await expect(review(p)).toContainText("结果一致 · 1 步");
  await click(p, "带入试跑");
  await p.getByLabel("角色名", { exact: true }).fill("云石");
  await click(p, "下一步", "完成试跑");
  await open(p);
  await expect(btn(p, "添加拦截检查")).toHaveCount(0);
  await save(p, "通过必填检查后成卡");
  await click(p, "全部复测");
  await expect(p.locator(".caseCounts")).toContainText("一致 2");
  await expect(book(p).locator(".blockSummary")).toContainText(
    "第 1 步 · 已拦截",
  );
  const archive = info.outputPath("两条.trpgtests");
  await download(p, "导出案例", archive);
  const data = JSON.parse(
    strFromU8(unzipSync(readFileSync(archive))["trials.json"]),
  );
  expect(data.format).toBe("tcw.trials/2");
  expect(data.cases[0].recording.steps[0].action.action).toBe("trial.block");
  await click(p, "关闭试跑案例", "返回编辑器");
  const project = info.outputPath("工坊.trpgproject");
  await download(p, "备份工程", project);
  const files = unzipSync(readFileSync(project));
  expect(files["trials.json"]).toBeUndefined();
  expect(strFromU8(files["project.json"])).not.toContain("trial.block");
});
test("an author previews a purchase, catches a missing hour on narrow screens, and the actual points remain untouched", async ({
  page: p,
}) => {
  await openStarter(p, "按组换算");
  await click(p, "试跑");
  await p.getByLabel("角色名", { exact: true }).fill("云石");
  await p.getByLabel("给雕刻购买等级").fill("4");
  await p.getByLabel("给镶嵌购买等级").fill("3");
  await open(p);
  await click(p, "添加拦截检查");
  await expect(btn(p, "保存为案例")).toBeDisabled();
  await group(p).selectOption({ label: "调整投入 · 研习点" });
  await row(p).selectOption("inlay");
  const amount = book(p).getByLabel("尝试投入至");
  await p.getByLabel("案例名称", { exact: true }).fill("最后一小时");
  for (const value of ["-1", "2.5", "10001", ""]) {
    await amount.fill(value);
    await expect(btn(p, "保存为案例")).toBeDisabled();
  }
  await amount.fill("2");
  await expect(book(p).locator(".blockEditor p")).toContainText("允许此操作");
  await expect(btn(p, "保存为案例")).toBeDisabled();
  await amount.fill("4");
  await expect(book(p).locator(".blockEditor p")).toContainText(
    "工时」还差 1 点",
  );
  await expect(btn(p, "保存为案例")).toBeEnabled();
  await screenshot(p, ".caseIntro", "rank");
  for (const width of [730, 390, 320]) {
    await p.setViewportSize({ width, height: 870 });
    for (const s of [".trialCases", ".caseIntro", ".blockInputs"])
      expect(
        await p.locator(s).evaluate((e) => e.scrollWidth - e.clientWidth),
      ).toBeLessThanOrEqual(1);
    if (width === 390) await screenshot(p, ".caseIntro", "phone");
  }
  await click(p, "保存为案例", "复测本条");
  await expect(review(p)).toContainText("结果一致");
  await expect(book(p).locator(".blockSummary")).toContainText(
    /已拦截.*镶嵌.*4/,
  );
  await click(p, "关闭试跑案例");
  await expect(p.getByLabel("给雕刻购买等级")).toHaveValue("4");
  await expect(p.getByLabel("给镶嵌购买等级")).toHaveValue("3");
  await p.reload();
  await click(p, "试跑");
  await open(p);
  await click(p, "全部复测");
  await expect(review(p)).toContainText("结果一致");
  await expect(btn(p, "添加拦截检查")).toHaveAttribute(
    "aria-expanded",
    "false",
  );
});
test("choosing a blocked record checks the prerequisite instead of granting it", async ({
  page: p,
}) => {
  await openStarter(p, "前置条件");
  await click(p, "试跑");
  await p.getByLabel("角色名", { exact: true }).fill("闻溪");
  const choose = (s: string) =>
    p.locator("button.option").filter({ hasText: new RegExp("^" + s) });
  await choose("寻迹").click();
  await choose("结绳").click();
  await click(p, "下一步");
  await expect(choose("听雷")).toBeDisabled();
  await open(p);
  await click(p, "添加拦截检查");
  await group(p).selectOption({ label: "尝试选择 · 进阶技艺" });
  await row(p).selectOption("circle");
  await expect(book(p).locator(".blockEditor p")).toContainText("允许此操作");
  await row(p).selectOption("thunder");
  await expect(book(p).locator(".blockEditor p")).toContainText(
    /预期拦截.*听风/,
  );
  await save(p, "缺少听风");
  await click(p, "复测本条");
  await expect(review(p)).toContainText("结果一致");
  await click(p, "关闭试跑案例");
  await expect(choose("听雷")).toBeDisabled();
});
test("changed swap permissions stop before the rejected action and preserve the exact next faces and cards", async ({
  page: p,
}, info) => {
  const m = await twin();
  await author(p, m, true);
  await expect(p.locator(".caseCounts")).toContainText("中断 2");
  await click(p, m.cases[2].name);
  await expect(review(p)).toContainText(/拦截原因改变.*只允许单张换牌/);
  await screenshot(p, ".trialCases article", "changed");
  await click(p, m.cases[1].name);
  await expect(review(p)).toContainText(/第 6 步.*已允许/);
  await expect(btn(p, "以本次结果更新预期")).toHaveCount(0);
  const path = info.outputPath("复测.json");
  await download(p, "导出报告", path);
  const data = JSON.parse(readFileSync(path, "utf8"));
  expect(data.cases[1].blocks[0]).toMatchObject({
    step: 6,
    passed: false,
    probe: { kind: "swap", row: "obsidian" },
  });
  await click(p, "从停点继续");
  await expect(p.getByLabel("待用骰面")).toHaveValue("3 2");
  await expect(p.getByRole("alert")).toContainText("复测停在第 6 步");
  await open(p);
  await expect(btn(p, "添加拦截检查")).toHaveCount(0);
});
for (const [i, make] of scenarios.entries())
  test("original and revised matrix · " + make.name, async ({ page: p }) => {
    const m = await make();
    await author(p, m);
    await expect(p.locator(".caseList button span")).toHaveText(
      m.cases.map(() => "一致"),
    );
    await click(p, m.cases[m.stop].name);
    await expect(book(p).locator(".blockSummary")).toContainText("已拦截");
    if (i === 4) await screenshot(p, ".trialCases", "passed");
    await click(p, "关闭试跑案例", "返回编辑器", "返回工程列表");
    await author(p, m, true);
    await click(p, m.cases[m.stop].name);
    await expect(review(p)).toContainText("当前规则已允许此操作");
    await expect(btn(p, "从停点继续")).toBeEnabled();
    if (i === 4) {
      await click(p, "从停点继续");
      await expect(p.getByLabel("写下回信")).toHaveValue("");
      await click(p, "确认并返回", "完成试跑");
      await expect(p.getByText("试跑完成")).toBeVisible();
    }
  });
