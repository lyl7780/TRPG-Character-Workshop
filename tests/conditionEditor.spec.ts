import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { btn, download, panel, start, studioServer } from "./studioHelpers";
import { starterProject, starters } from "../src/studio/start";
import { packProject, type Project } from "../src/studio/project";
import { createControl, createRollSet } from "../src/studio/components";
import { addRecord, newTable } from "../src/studio/records";
import { loadMod } from "../src/loader";

studioServer();
async function openProject(p: Page, project: Project) {
  await p.goto("/#/studio");
  await p.getByLabel("选择工程或 MOD").setInputFiles({
    name: "preset.trpgproject",
    mimeType: "application/zip",
    buffer: Buffer.from(packProject(project)),
  });
  await panel(p, "计算与条件");
}
function numeric() {
  const project = starterProject(starters[0]);
  const table = newTable(project.def, "研习", "numbers");
  const record = addRecord(table, "调查");
  record.base = 2;
  const second = addRecord(table, "记录");
  return { project, record, second };
}
test("A gated any-of bonus is edited in one undoable step, validates drafts, and tests other spending and missing choices", async ({
  page: p,
}, info) => {
  await start(p);
  await panel(p, "计算与条件");
  const click = (s: string) => btn(p, s).click();
  await click("添加条件加值");
  await expect(p.locator(".formulaCard")).toBeFocused();
  const option = p.getByLabel("适用选项");
  await option.selectOption({ label: "身份 · 观星员" });
  const summary = p.locator(
    ".formulaCard > .conditionFields > .conditionHeader .conditionSummary",
  );
  const initial = await summary.innerText();
  await click("配置条件");
  const d = p.getByRole("dialog");
  await d.getByLabel("每档点数").fill("0");
  await expect(btn(p, "应用配置")).toBeDisabled();
  await expect(d.getByRole("alert")).toContainText("正整数");
  await p.keyboard.press("Escape");
  await expect(d).toHaveCount(0);
  expect(await summary.innerText()).toBe(initial);
  await click("配置条件");
  await d.getByLabel("比较值").fill("3");
  await click("添加条件");
  const other = d.getByRole("group", { name: "条件 2" });
  await other.getByLabel("比较项目").selectOption("remaining");
  await other.getByLabel("比较方式").selectOption("==");
  await other.getByLabel("比较值").fill("0");
  await d.getByLabel("条件关系").selectOption("or");
  await d.getByLabel("每档加值").fill("2");
  await d.getByLabel("限制加值上限").check();
  await d.getByLabel("加值上限", { exact: true }).fill("3");
  await expect(d.locator(".conditionGate")).toContainText("观星员");
  await expect(d.locator(".conditionReview")).toContainText("未触发");
  await p.screenshot({ path: "output/studio/condition-steps.png" });
  await p.setViewportSize({ width: 360, height: 780 });
  for (const el of [d, d.locator(".conditionBody")])
    expect(await el.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
  await expect(btn(p, "应用配置")).toBeInViewport();
  await click("应用配置");
  await expect(summary).toContainText("任一");
  await p.setViewportSize({ width: 1280, height: 900 });
  await click("撤销");
  expect(await summary.innerText()).toBe(initial);
  await click("重做");
  await expect(summary).toContainText("最多增加 3 点");
  const result = p.locator(".formulaTest output");
  await expect(result).toContainText("未触发");
  await p.getByLabel("同池其他投入").fill("4");
  await expect(result).toContainText("触发 +2");
  await p.getByLabel("试算选项").selectOption("");
  await expect(result).toContainText("未触发");
  await p.getByLabel("试算选项").selectOption({ label: "身份 · 观星员" });
  await p.getByLabel("模拟投入").fill("5");
  await expect(result).toContainText("触发 +3");
  await expect(p.getByLabel("同池其他投入")).toHaveValue("1");
  await click("手写公式");
  await expect(p.getByLabel("触发条件")).toHaveValue(
    "spent >= 3 or remaining == 0",
  );
  await expect(p.getByLabel("加值公式")).toHaveValue(
    "min(3, floor(spent / 2) * 2)",
  );
  await click("返回可视配置");
  const file = info.outputPath("gated.trpgmod");
  await download(p, "导出 MOD", file);
  const updated = await loadMod(readFileSync(file));
  expect(updated.rules.modifiers![0].when).toBe("spent >= 3 or remaining == 0");
  expect(updated.rules.modifiers![0].selected).toBeDefined();
});

test("Only available inputs are offered, and unsupported nested formulas survive reopening and export intact", async ({
  page: p,
}, info) => {
  const { project } = numeric();
  await openProject(p, project);
  const click = (s: string) => btn(p, s).click();
  await click("添加条件加值");
  await click("配置条件");
  await expect(p.getByRole("dialog")).toContainText("当前始终生效");
  await click("添加条件");
  const d = p.getByRole("dialog");
  await expect(d.getByLabel("比较项目").locator("option")).toHaveText([
    "基础值",
  ]);
  await d.getByLabel("加减点数").fill("-2");
  await click("移除条件 1");
  await click("应用配置");
  await expect(p.locator(".formulaTest output")).toContainText(
    "触发 -2 · 调查 0",
  );
  await click("手写公式");
  const when = "base >=  1 &&  base < 4";
  const amount = "-2";
  await p.getByLabel("触发条件").fill(when);
  const a = info.outputPath("original.trpgmod");
  const b = info.outputPath("same.trpgmod");
  await download(p, "导出 MOD", a);
  await click("返回可视配置");
  await click("配置条件");
  await click("应用配置");
  await download(p, "导出 MOD", b);
  expect(readFileSync(a).equals(readFileSync(b))).toBe(true);
  await click("手写公式");
  await expect(p.getByLabel("触发条件")).toHaveValue(when);
  await expect(p.getByLabel("加值公式")).toHaveValue(amount);
  const advanced = "base >= 2 and (base < 3 or bonus > 0)";
  const expression = "max(-4, ceil(base / 3) + 1)";
  await p.getByLabel("触发条件").fill(advanced);
  await p.getByLabel("加值公式").fill(expression);
  await expect(btn(p, "返回可视配置")).toBeDisabled();
  await expect(p.locator(".missingMetric")).toContainText("已保留原公式");
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await p.reload();
  await panel(p, "计算与条件");
  await expect(p.getByLabel("触发条件")).toHaveValue(advanced);
  await expect(p.getByLabel("加值公式")).toHaveValue(expression);
  await expect(btn(p, "配置条件")).toHaveCount(0);
  await panel(p, "工程信息");
  await click("递增版本");
  const c = info.outputPath("nested.trpgmod");
  await download(p, "导出 MOD", c);
  expect((await loadMod(readFileSync(c))).rules.modifiers![0]).toMatchObject({
    when: advanced,
    amount: expression,
  });
});

test("The selected die and pool control both the simulation and actual playtest, including the directly bound roll", async ({
  page: p,
}, info) => {
  const { project, record, second: otherRow } = numeric();
  const d = project.def;
  const page = d.pages[0];
  createRollSet(d, page.id, [{ name: "甲" }], "1d8", 0, false);
  createRollSet(
    d,
    page.id,
    [{ name: "乙", skill: record.id }],
    "1d6",
    0,
    false,
  );
  page.components.push(createControl(d, "pool"));
  page.components.push(createControl(d, "pool"));
  Object.assign(d.rules.pool, { label: "主池", budget: 6 });
  d.rules.validation.spendAll = false;
  const pool = d.rules.extraPools![0],
    roll = d.rules.extraRolls![0];
  Object.assign(pool, {
    label: "补充池",
    budget: 4,
    spendAll: false,
    targets: [{ skill: record.id }, { skill: otherRow.id, max: 2 }],
  });
  await openProject(p, project);
  const click = (s: string) => btn(p, s).click();
  await click("添加条件加值");
  await p
    .locator(".formulaCard")
    .getByLabel("骰点来源")
    .selectOption(roll.target);
  await p.getByLabel("点数池来源").selectOption(pool.id);
  await expect(p.getByLabel("模拟骰点")).toHaveValue("6");
  await p.getByLabel("模拟骰点").fill("4");
  await p.getByLabel("模拟投入").fill("1");
  await p.getByLabel("同池其他投入").fill("4");
  await expect(p.getByLabel("同池其他投入")).toHaveValue("2");
  await p.getByLabel("模拟投入").fill("2");
  await click("配置条件");
  const dialog = p.getByRole("dialog");
  await dialog.getByLabel("比较项目").selectOption("roll");
  await dialog.getByLabel("比较值").fill("4");
  await click("添加条件");
  const other = dialog.getByRole("group", { name: "条件 2" });
  await other.getByLabel("比较项目").selectOption("remaining");
  await other.getByLabel("比较方式").selectOption("==");
  await other.getByLabel("比较值").fill("0");
  await dialog.getByLabel("加值方式").selectOption("fixed");
  await dialog.getByLabel("加减点数").fill("-2");
  await expect(dialog.locator(".conditionReview")).toContainText("触发 -2");
  await click("应用配置");
  await expect(p.locator(".formulaTest output")).toContainText(
    "触发 -2 · 调查 6",
  );
  const file = info.outputPath("multiple.trpgmod");
  await download(p, "导出 MOD", file);
  const updated = await loadMod(readFileSync(file));
  expect(updated.rules.modifiers![0]).toMatchObject({
    pool: pool.id,
    rollTarget: roll.target,
    when: "roll >= 4 and remaining == 0",
    amount: "-2",
  });
  await click("试跑");
  await p.getByLabel("试跑骰点").selectOption("fixed");
  await p.getByLabel("待用骰面").fill("7 4");
  await click("一键掷骰");
  const second = p.locator(".allocation").last();
  await second.getByLabel("给调查分配点数").fill("2");
  await expect(second.locator(".skill").first()).toContainText("＝ 8");
  await second.getByLabel("给记录分配点数").fill("2");
  await expect(second.locator(".skill").first()).toContainText("＝ 6");
  await second.getByLabel("给记录分配点数").fill("1");
  await expect(second.locator(".skill").first()).toContainText("＝ 8");
});

test("Baseline rules keep the original field on backup, round down across zero and follow rerolls", async ({
  page: p,
}, info) => {
  const { project, record } = numeric();
  const field = "读数";
  record.base = 0;
  createRollSet(
    project.def,
    project.def.pages[0].id,
    [{ name: field }],
    "1d12",
    2,
    false,
  );
  await openProject(p, project);
  const click = (s: string) => btn(p, s).click();
  await click("添加条件加值");
  await p.getByLabel("加值名称").fill("温差");
  await p.getByLabel("模拟骰点").fill("6");
  await click("配置条件");
  const dialog = p.getByRole("dialog");
  await click("添加条件");
  await dialog.getByLabel("比较项目").selectOption("roll");
  await dialog.getByLabel("比较值").fill("1");
  await dialog.getByLabel("加值方式").selectOption("steps");
  await dialog.getByLabel("计算依据").selectOption("roll");
  await dialog.getByLabel("每档点数").fill("3");
  await dialog.getByLabel("先减去基准值").check();
  const baseline = dialog.getByLabel("基准值", { exact: true });
  await baseline.fill("-1");
  await expect(btn(p, "应用配置")).toBeDisabled();
  await expect(dialog.getByRole("alert")).toContainText("非负整数");
  await baseline.fill("7");
  await expect(dialog.locator(".conditionReview")).toContainText("触发 -1");
  await p.screenshot({ path: "output/studio/condition-baseline.png" });
  await p.setViewportSize({ width: 360, height: 730 });
  await expect(btn(p, "应用配置")).toBeInViewport();
  expect(
    await dialog
      .locator(".conditionBody")
      .evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBe(0);
  await click("应用配置");
  await p.setViewportSize({ width: 1280, height: 900 });
  const path = info.outputPath("with-baseline.trpgproject");
  await download(p, "备份工程", path);
  await click("返回工程列表");
  await p.getByLabel("选择工程或 MOD").setInputFiles(path);
  await panel(p, "计算与条件");
  await click("配置条件");
  await expect(baseline).toHaveValue("7");
  await click("取消");
  await click("试跑");
  await p.getByLabel("试跑骰点").selectOption("fixed");
  await p.getByLabel("待用骰面").fill("6 7 10");
  const value = p
    .locator(".trialViewport aside dt")
    .filter({ hasText: "调查" })
    .locator("..")
    .locator("dd");
  await click("掷骰");
  await expect(value).toHaveText("-1");
  for (const expected of ["0", "1"]) {
    await click("重掷");
    await click("确认重掷");
    await expect(value).toHaveText(expected);
  }
});
