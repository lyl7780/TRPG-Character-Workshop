import { test, expect, type Page, type Locator } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { readFileSync } from "node:fs";
import { mistMail } from "../examples/cases/mistMail";
import { packCharacter, unpackCharacter, verifyBackup } from "../src/backup";
import { packProject, unpackProject } from "../src/studio/project";
import { packCases } from "../src/studio/caseArchive";
import { capture } from "../src/studio/trialCases";
import {
  btn,
  openStarter,
  panel,
  studioServer,
  download,
} from "./studioHelpers";

studioServer();
let demo: Awaited<ReturnType<typeof mistMail>>;
test.beforeAll(async () => {
  demo = await mistMail();
});
const press = async (p: Page, ...names: string[]) => {
  for (const name of names) await btn(p, name).click();
};
const upload = (name: string, bytes: Uint8Array) => ({
  name,
  mimeType: "application/zip",
  buffer: Buffer.from(bytes),
});
const act = (p: Page, name: string) =>
  p.getByRole("button", { name: new RegExp("^" + name) }).click();
const fit = async (loc: Locator) =>
  expect
    .poll(() => loc.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBeLessThanOrEqual(1);
const shot = async (loc: Locator, label: string) =>
  loc.screenshot({
    path: "output/studio/generation-" + label + ".png",
    animations: "disabled",
  });
const open = "打开子流程 · 航海手记",
  yes = "确认并返回";
const note = (p: Page) => p.getByRole("textbox", { name: /写下回信/ });
const queue = (p: Page) => p.getByRole("textbox", { name: "待用随机位置" });
async function load(
  p: Page,
  which: "waiting" | "stopped" | "completed" | "paused",
) {
  await p.goto("/#/characters");
  await expect(btn(p, "导入角色")).toBeEnabled();
  const bytes = packCharacter(
    demo[which].draft,
    which === "completed",
    demo.bytes,
  );
  await p
    .getByLabel("角色档文件")
    .setInputFiles(upload("来信.trpgchar", bytes));
  await press(p, "确认导入副本");
  if (which === "completed") await p.locator(".openSheet").click();
  else await p.getByRole("button", { name: /白露/ }).first().click();
}
async function run(p: Page) {
  await openStarter(p, "嵌套随机经历");
  await press(p, "试跑");
  await p.getByLabel("随机方式").selectOption("fixed");
  await p.getByRole("textbox", { name: "姓名" }).fill("白露");
  await act(p, "白班");
  await press(p, open);
}
test("A Studio author builds the chain from manual mode, controls weights, sees blocked paths, and can undo", async ({
  page: p,
}, info) => {
  await openStarter(p, "嵌套随机经历");
  await panel(p, "页面布局");
  const field = p.locator('[data-anchor="field:story"].componentCard');
  await field.getByRole("button", { name: "编辑随机填写" }).click();
  const dialog = p.getByRole("dialog", { name: "随机填写" });
  await expect(dialog.locator(".generatorLayer")).toHaveCount(3);
  await expect(dialog).toContainText("有 1 个分支无法到达结果");
  await p.mouse.move(0, 0);
  await shot(dialog, "author");
  await press(p, "关闭随机填写功能");
  await expect(field.getByLabel("选择方式")).toBeEnabled();
  await field.getByRole("button", { name: "随机填写", exact: true }).click();
  await expect(dialog.locator(".generatorLayer")).toHaveCount(1);
  await press(p, "添加上级表", "添加上级表");
  await dialog.getByLabel("海域整数权重").selectOption("weight");
  await dialog.getByLabel("航标开关筛选").selectOption("open");
  await dialog.getByLabel("见闻整数权重").selectOption("weight");
  await dialog.getByLabel("空分支重试次数").fill("6");
  await expect(btn(p, "应用随机填写")).toBeDisabled();
  await dialog.getByLabel("空分支重试次数").fill("2");
  await p.setViewportSize({ width: 360, height: 770 });
  await fit(dialog);
  await fit(dialog.locator(".rollSetBody"));
  await press(p, "应用随机填写");
  await p.setViewportSize({ width: 1360, height: 940 });
  await expect(field.getByLabel("选择方式")).toBeDisabled();
  await expect(field).toContainText("最多重试 2 次");
  await press(p, "撤销");
  await expect(field.getByLabel("选择方式")).toBeEnabled();
  await press(p, "重做");
  const file = info.outputPath("雾海.trpgproject");
  await download(p, "备份工程", file);
  const { def } = unpackProject(readFileSync(file));
  expect(def.manifest.specVersion).toBe("0.2.29");
  expect(def.model.fields.find((f) => f.id === "story")).toMatchObject({
    generator: {
      retries: 2,
      weightColumn: "weight",
      parents: [
        { via: "beacon", table: "beacons", includeColumn: "open" },
        { via: "water", table: "waters", weightColumn: "weight" },
      ],
    },
  });
});
test("Studio consumes tickets atomically across a failed branch, stops at a manual step and replays without switching to live dice", async ({
  page: p,
}) => {
  await run(p);
  await queue(p).fill("1 1");
  await press(p, "连续填写");
  await expect(p.getByText(/固定序列不足/)).toBeVisible();
  await expect(queue(p)).toHaveValue("1 1");
  await expect(p.locator(".generationTrail")).toHaveCount(0);
  await queue(p).fill("1 1 4 5");
  await press(p, "连续填写");
  await expect(queue(p)).toHaveValue("5");
  await expect(note(p)).toHaveValue("");
  const report = p.locator(".generatedSummary");
  await expect(report).toContainText("请手动完成当前步骤");
  await report.locator("summary").first().click();
  await expect(report).toContainText(
    /浅湾.*旧栈桥.*无候选.*重试.*白塔.*鸥羽信封/,
  );
  await shot(report, "path");
  await note(p).fill("我会去那座岛。");
  await press(p, yes, "完成试跑");
  await expect(p.getByText("试跑完成")).toBeVisible();
  await press(p, "返回编辑器", "试跑", "复测上次试跑");
  await expect(p.getByText("试跑完成")).toBeVisible();
});
test("A real narrow player keeps the manual stop over refresh, completes a card and restores the saved path", async ({
  page: p,
}, info) => {
  await p.setViewportSize({ width: 320, height: 840 });
  await load(p, "waiting");
  await expect(note(p)).toBeVisible();
  await p.reload();
  await expect(note(p)).toBeVisible();
  const summary = p.locator(".generatedSummary");
  await expect(summary).toContainText("守塔人");
  await summary.locator("summary").first().click();
  await fit(p.locator("html"));
  await fit(summary);
  await shot(summary, "narrow");
  await note(p).fill("西边有光。");
  await press(p, yes, "保存角色", "角色资料");
  await expect(summary).toContainText("鸥羽信封");
  await summary.locator("summary").first().click();
  await expect(summary).toContainText("位置 4 / 4");
  await fit(p.locator("html"));
  await press(p, "返回工作区", "角色仓库", "备份角色");
  const path = info.outputPath("白露.trpgchar");
  await download(p, "完整备份（含规则包）", path);
  const saved = unpackCharacter(readFileSync(path));
  await verifyBackup(saved, demo.bytes);
  expect(saved.draft.inputs.reply).toBe("西边有光。");
  expect(saved.draft.generated).toEqual(demo.waiting.draft.generated);
});
test("Limited retries and an empty eligible child allow a manual completion, no unrelated generated result survives", async ({
  page: p,
}) => {
  await load(p, "stopped");
  await expect(p.locator(".generationControls")).toContainText("达到重试上限");
  await p.locator(".generationTrail summary").click();
  await expect(p.locator(".generationTrail")).toContainText(
    /外海.*无候选.*回声礁.*回声浮标.*无候选/,
  );
  await shot(p.locator(".choicePanel"), "stop");
  await act(p, "港口便笺");
  await press(p, "下一步", "连续填写");
  await expect(p.locator(".generationControls")).toContainText("没有可用结果");
  await act(p, "邮差");
  await press(p, "下一步");
  await note(p).fill("见信如面");
  await press(p, yes, "保存角色", "角色资料");
  await expect(p.locator(".generatedSummary")).toHaveCount(0);
  await expect(p.getByText("港口便笺", { exact: true })).toBeVisible();
});
test("Edit a formal card, cancel a partial correction after reload and recover the original route", async ({
  page: p,
}) => {
  await load(p, "completed");
  await press(p, "编辑角色", open);
  await expect(btn(p, "随机填写")).toHaveCount(0);
  await act(p, "风里的短歌");
  await expect(p.locator(".generationTrail")).toHaveCount(0);
  await p.reload();
  await expect(btn(p, "取消子流程 · 航海手记")).toBeVisible();
  p.once("dialog", (d) => d.accept());
  await press(p, "取消子流程 · 航海手记");
  await expect(p.locator(".callEntry")).toContainText("鸥羽信封");
  await press(p, open);
  await expect(p.locator(".generationTrail")).toContainText("鸥羽信封");
});
test("The eight recoverable examples can be imported independently, replayed and inspected", async ({
  page: p,
}) => {
  await p.goto("/#/studio");
  await expect(btn(p, "新建空白工程")).toBeEnabled();
  await p
    .getByLabel("选择工程或 MOD")
    .setInputFiles(upload("雾海.trpgproject", packProject(demo.project)));
  await press(p, "试跑", "试跑案例");
  const cases = demo.examples.map(([name, t]) => capture(demo.mod, t, name));
  await expect(btn(p, "导入案例")).toBeEnabled();
  p.once("dialog", (d) => d.accept());
  await p
    .getByLabel("选择案例文件")
    .setInputFiles(
      upload("八条.trpgtests", packCases(cases, demo.mod.lock.id)),
    );
  await press(p, "全部复测");
  await expect(p.locator(".caseCounts")).toContainText("未复测 0");
  await expect(p.locator(".caseList button span")).toHaveText(
    Array(8).fill("一致"),
  );
  for (const [i, label] of [
    [1, "day"],
    [2, "night"],
    [5, "manual"],
  ] as const) {
    if (i !== 1) p.once("dialog", (dialog) => dialog.accept());
    await press(p, cases[i].name, "带入试跑", "测试导出 PDF");
    const file = "output/studio/mist-mail-" + label + ".pdf";
    await download(p, "下载 PDF", file);
    const form = (await PDFDocument.load(readFileSync(file))).getForm();
    expect(form.getFields()).toHaveLength(8);
    expect(form.getCheckBox("day").isChecked()).toBe(i !== 2);
    expect(form.getCheckBox("night").isChecked()).toBe(i === 2);
    expect(form.getTextField("beacon").getText() ?? "").toBe(
      i === 1 ? "白塔" : i === 2 ? "回声浮标" : "",
    );
    expect(form.getTextField("reply").getText()).toBe(
      demo.examples[i][1].draft.inputs.reply,
    );
    await press(p, "试跑案例");
  }
  p.once("dialog", (dialog) => dialog.accept());
  await press(p, cases[0].name);
  await expect(p.getByRole("dialog")).toContainText("旧栈桥");
  await press(p, "带入试跑");
  await expect(note(p)).toBeVisible();
  await expect(p.locator(".generatedSummary")).toContainText("鸥羽信封");
});
