import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { btn, download, panel, studioServer } from "./studioHelpers";
import {
  blueprintRoutes,
  observatory,
  nestedFormula,
} from "../examples/cases/blueprint";
import {
  compile,
  packProject,
  unpackProject,
  type Project,
} from "../src/studio/project";
import { packCases } from "../src/studio/caseArchive";
studioServer();
const upload = (name: string, bytes: Uint8Array) => ({
  name,
  mimeType: "application/zip",
  buffer: Buffer.from(bytes),
});
const modal = (p: Page) => p.getByRole("dialog", { name: "逻辑蓝图" });
const node = (p: Page, id: string) =>
  modal(p).locator('[data-id="' + id + '"]');
const select = (p: Page, id: string) => node(p, id).click();
const click = async (p: Page, ...names: string[]) => {
  for (const n of names) await btn(p, n).click();
};
async function open(p: Page, project: Project = observatory()) {
  await p.goto("/#/studio");
  await expect(btn(p, "新建空白工程")).toBeEnabled();
  await p
    .getByLabel("选择工程或 MOD")
    .setInputFiles(upload("星台.trpgproject", packProject(project)));
  await panel(p, "计算与条件");
}
const codes = (p: Page) => modal(p).locator(".bpFormula code");
const input = (p: Page, name: string) =>
  modal(p).getByRole(
    ["常量数值", "固定除数"].includes(name) ? "textbox" : "combobox",
    { name, exact: true },
  );
const shot = (p: Page, key: string) =>
  modal(p).screenshot({
    path: "output/studio/blueprint-" + key + ".png",
    animations: "disabled",
  });
const append = async (p: Page, op: string) => {
  await input(p, "在结果后添加").selectOption(op);
  await click(p, "添加节点");
};
const value = (p: Page, n: string) => input(p, "常量数值").fill(n);
test("BLUE-01 · round-trip with unusual spacing, stage both edits in one undo step, and keep the editor digest stable", async ({
  page: p,
}, info) => {
  const project = observatory();
  const r = project.def.rules.modifiers![0];
  r.when = "  paid  >= 6  && base != -1";
  r.amount = "  1 ";
  await open(p, project);
  const backup = async (n: string) => {
    const file = info.outputPath(n + ".trpgproject");
    await download(p, "备份工程", file);
    return (await compile(unpackProject(readFileSync(file)))).mod;
  };
  const before = await backup("before");
  await click(p, "逻辑蓝图", "完成查看");
  await expect(btn(p, "配置条件")).toBeVisible();
  expect((await backup("same")).lock).toEqual(before.lock);
  await click(p, "逻辑蓝图");
  await select(p, "when.0.1");
  await value(p, "4");
  await click(p, "加值计算");
  await value(p, "3");
  await click(p, "撤销节点修改");
  await expect(codes(p).nth(1)).toHaveText("1");
  await click(p, "重做节点修改", "应用蓝图");
  await expect(btn(p, "配置条件")).toBeVisible();
  await click(p, "手写公式");
  await expect(p.getByLabel("触发条件")).toHaveValue("paid >= 4 && base != -1");
  await expect(p.getByLabel("加值公式")).toHaveValue("3");
  await click(p, "撤销");
  expect((await backup("undo")).lock).toEqual(before.lock);
  await click(p, "重做");
  const final = await backup("new");
  expect(final.rules.modifiers![0]).toMatchObject({
    selected: r.selected,
    target: r.target,
    amount: "3",
    when: "paid >= 4 && base != -1",
  });
  expect(final.manifest.specVersion).toBe(before.manifest.specVersion);
});
test("an author builds the nested example entirely with nodes, keeps the left and right operands, and replays eight cases", async ({
  page: p,
}, info) => {
  await open(p);
  await click(p, "逻辑蓝图");
  await select(p, "when.1");
  await value(p, "4");
  await select(p, "when");
  await append(p, "and");
  await append(p, "or");
  for (const [id, metric, limit, op] of [
    ["when.1.0", "roll", "8", ">="],
    ["when.1.1", "remaining", "0", "=="],
  ]) {
    await select(p, id);
    await input(p, "运算方式").selectOption(op);
    await select(p, id + ".0");
    await input(p, "输入来源").selectOption(metric);
    await select(p, id + ".1");
    await value(p, limit);
  }
  await expect(codes(p).first()).toHaveText(nestedFormula.when);
  await click(p, "加值计算");
  await input(p, "输入来源").selectOption("base");
  await append(p, "plus");
  await input(p, "输入来源").selectOption("spent");
  await select(p, "amount");
  await append(p, "per");
  await input(p, "固定除数").fill("3");
  await select(p, "amount");
  await append(p, "min");
  await value(p, "2");
  await select(p, "amount");
  await click(p, "交换左右输入");
  await expect(codes(p).nth(1)).toHaveText(nestedFormula.amount);
  await click(p, "应用蓝图");
  await expect(btn(p, "返回可视配置")).toBeDisabled();
  await expect(btn(p, "配置条件")).toHaveCount(0);
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await p.reload();
  await panel(p, "计算与条件");
  await expect(p.getByLabel("触发条件")).toHaveValue(nestedFormula.when);
  await expect(p.getByLabel("加值公式")).toHaveValue(nestedFormula.amount);
  const backup = info.outputPath("nodes.trpgproject");
  await download(p, "备份工程", backup);
  const computed = (await compile(unpackProject(readFileSync(backup)))).mod;
  const sample = await blueprintRoutes(true);
  expect(computed.rules.modifiers).toEqual(sample.mod.rules.modifiers);
  await click(p, "试跑", "试跑案例");
  await expect(btn(p, "导入案例")).toBeEnabled();
  p.once("dialog", (d) => d.accept());
  await p
    .getByLabel("选择案例文件")
    .setInputFiles(
      upload("星台案例.trpgtests", packCases(sample.cases, sample.mod.lock.id)),
    );
  await click(p, "全部复测");
  await expect(p.locator(".caseCounts")).toContainText("一致 8");
  await click(p, "改选抄录员，保留原投入", "带入试跑");
  await expect(p.getByText("试跑完成")).toBeVisible();
});
test("BLUE-02 · a gate and logical short-circuit skip later inputs; the precise breakpoint and scratch values stay outside the project", async ({
  page: p,
}) => {
  await open(p, observatory(true));
  await p.getByLabel("模拟等级").fill("4");
  await p.getByLabel("模拟骰点").fill("9");
  await click(p, "逻辑蓝图");
  await expect(modal(p).locator(".bpChain")).toContainText("+2");
  await expect(node(p, "when.1.1")).toContainText("已跳过");
  await select(p, "when.1.0");
  await click(p, "设置断点", "开始单步");
  await expect(modal(p).locator(".bpTrace")).toContainText(/第 1 .*本项花费/);
  await expect(node(p, "when.1.0")).toContainText("待运行");
  await click(p, "运行到断点");
  await expect(modal(p).locator(".bpTrace")).toContainText("到达断点");
  await expect(node(p, "when.1.0")).toHaveAttribute("data-hot", "true");
  await shot(p, "trace");
  await click(p, "运行到底");
  await expect(node(p, "amount")).toHaveAttribute("data-hot", "true");
  await expect(node(p, "amount")).toContainText("2");
  await shot(p, "amount");
  await modal(p).getByText("临时试算输入").click();
  const gate = modal(p).getByRole("checkbox");
  await gate.uncheck();
  await expect(modal(p).locator(".bpChain")).toContainText("指定选项未生效");
  await expect(btn(p, "开始单步")).toBeDisabled();
  await gate.check();
  await modal(p)
    .getByLabel(/临时输入 · 骰点/)
    .fill("3");
  await expect(modal(p).locator(".bpChain")).toContainText("条件未成立");
  await modal(p)
    .getByLabel(/临时输入 · 余额/)
    .fill("0");
  await expect(modal(p).locator(".bpChain")).toContainText("+2");
  await click(p, "触发条件");
  await expect(node(p, "when.1.1")).toContainText("成立");
  await click(p, "完成查看");
  await expect(p.getByLabel("模拟骰点")).toHaveValue("9");
  await expect(p.getByLabel("触发条件")).toHaveValue(nestedFormula.when);
});
test("BLUE-03 · an invalid or fractional division pinpoints the right operand, supports repair and never overwrites the source on cancel", async ({
  page: p,
}) => {
  await open(p);
  await click(p, "逻辑蓝图", "加值计算");
  await append(p, "/");
  await expect(btn(p, "应用蓝图")).toBeDisabled();
  await expect(modal(p).getByRole("alert")).toContainText("取整");
  await click(p, "触发条件", "定位问题节点");
  await expect(node(p, "amount")).toHaveAttribute("data-issue", "true");
  await append(p, "floor");
  await expect(btn(p, "应用蓝图")).toBeEnabled();
  await select(p, "amount.0.1");
  await input(p, "固定除数").fill("0");
  await expect(btn(p, "应用蓝图")).toBeDisabled();
  await expect(node(p, "amount.0.1")).toHaveAttribute("data-issue", "true");
  await shot(p, "repair");
  await input(p, "固定除数").fill("3");
  await expect(btn(p, "应用蓝图")).toBeEnabled();
  await p.keyboard.press("Escape");
  await expect(modal(p)).toHaveCount(0);
  await click(p, "手写公式");
  await expect(p.getByLabel("加值公式")).toHaveValue("1");
  await p.getByLabel("加值公式").fill("floor(base/0)");
  await click(p, "逻辑蓝图");
  await expect(modal(p).getByRole("alert")).toContainText("除数");
  await click(p, "返回手写公式");
  await expect(p.getByLabel("加值公式")).toHaveValue("floor(base/0)");
});
test("wires copy a typed subtree, protect self input and divisor, and preserve the other branch when an input changes", async ({
  page: p,
}) => {
  await open(p, observatory(true));
  await click(p, "逻辑蓝图", "连接到其他输入");
  await select(p, "when.1");
  await expect(modal(p).getByRole("alert")).toContainText("不能把节点接回");
  await click(p, "取消连线");
  await select(p, "when.0.0");
  await click(p, "连接到其他输入", "加值计算");
  await select(p, "amount.1.0.1");
  await expect(modal(p).getByRole("alert")).toContainText("正整数");
  await expect(node(p, "amount.1.0.0.0")).toHaveAttribute(
    "data-connect",
    "true",
  );
  await select(p, "amount.1.0.0.0");
  await expect(codes(p).nth(1)).toHaveText("min(2, floor((paid + spent) / 3))");
  await input(p, "输入来源").selectOption("roll");
  await expect(codes(p).first()).toHaveText(nestedFormula.when);
  await click(p, "撤销节点修改", "撤销节点修改", "完成查看");
  await expect(p.getByLabel("加值公式")).toHaveValue(nestedFormula.amount);
});
test("on a phone, inspect, zoom, step into a dependency and undo a change without horizontal dialog scroll", async ({
  page: p,
}) => {
  await open(p, observatory(true));
  await click(p, "逻辑蓝图", "加值计算");
  const d = modal(p);
  for (const width of [780, 390, 320]) {
    await p.setViewportSize({ width, height: 820 });
    await expect
      .poll(() => d.evaluate((e) => e.scrollWidth - e.clientWidth))
      .toBeLessThanOrEqual(1);
    if (width > 610) continue;
    await expect(btn(p, "查看全图")).toBeVisible();
    await select(p, "amount.1");
    await select(p, "amount.1.0");
    await expect(node(p, "amount")).toHaveCount(0);
    await expect(node(p, "amount.1")).toBeVisible();
    await expect(node(p, "amount.1.0.1")).toContainText("常量 3");
    if (width === 390)
      await p.screenshot({
        path: "output/studio/blueprint-phone.png",
        animations: "disabled",
      });
    await select(p, "amount.1.0.1");
    await input(p, "固定除数").fill("5");
    await click(
      p,
      "撤销节点修改",
      "查看全图",
      "放大蓝图",
      "缩小蓝图",
      "自动缩放",
      "聚焦节点",
      "加值计算",
    );
    await expect(node(p, "amount")).toHaveAttribute("aria-pressed", "true");
  }
  await click(p, "完成查看");
  await expect(p.getByLabel("加值公式")).toHaveValue(nestedFormula.amount);
});
test("a latent cross-table loop is rejected in the graph before publishing and the previous role remains intact", async ({
  page: p,
}) => {
  const project = observatory();
  const r = project.def.rules.modifiers![0];
  project.def.manifest.specVersion = "0.2.6";
  r.sourceRecord = "note";
  project.def.rules.modifiers!.push({
    id: "readBack",
    label: "引用调查",
    target: "note",
    sourceRecord: "search",
    amount: "source",
    when: "base >= 0",
  });
  await open(p, project);
  await btn(p, "逻辑蓝图").first().click();
  await click(p, "加值计算");
  await input(p, "输入来源").selectOption("source");
  await expect(modal(p).getByRole("alert")).toContainText("循环引用");
  await expect(btn(p, "应用蓝图")).toBeDisabled();
  await click(p, "取消");
  await btn(p, "手写公式").first().click();
  await expect(p.getByLabel("加值公式").first()).toHaveValue("1");
});
