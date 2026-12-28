import { expect, test, type Page, type Locator } from "@playwright/test";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { expedition, makeExercise } from "../examples/cases/mechanisms";
import { compile, packProject, unpackProject } from "../src/studio/project";
import { packCases } from "../src/studio/caseArchive";
import { unpackCharacter, verifyBackup } from "../src/backup";
import {
  btn,
  download,
  panel,
  openStarter,
  studioServer,
} from "./studioHelpers";
studioServer();
const press = async (p: Page, ...labels: string[]) => {
  for (const label of labels) await btn(p, label).click();
};
const choose = (p: Page, label: string) =>
  p.getByRole("button", { name: new RegExp("^" + label) }).click();
const pool = (p: Page, name: string) =>
  p.getByRole("group", { name, exact: true });
const amount = (group: Locator, name: string) =>
  group.getByLabel("给" + name + "分配点数");
const upload = (name: string, bytes: Uint8Array) => ({
  name,
  buffer: Buffer.from(bytes),
  mimeType: "application/zip",
});
const fits = async (loc: Locator) => {
  await expect
    .poll(() => loc.evaluate((e) => e.scrollWidth - e.clientWidth))
    .toBeLessThanOrEqual(1);
};
async function shot(p: Page, label: string, focus: Locator) {
  await focus.evaluate((e) =>
    e.scrollIntoView({ block: "center", behavior: "instant" }),
  );
  await p.mouse.move(0, 0);
  await p.screenshot({
    path: "output/studio/switch-" + label + ".png",
    animations: "disabled",
  });
}
const releaseName = "退回「专修点」全部投入";
async function confirmRelease(p: Page, ok: boolean) {
  const message = new Promise<string>((resolve) =>
    p.once("dialog", async (dialog) => {
      const text = dialog.message();
      if (ok) await dialog.accept();
      else await dialog.dismiss();
      resolve(text);
    }),
  );
  await press(p, releaseName);
  expect(await message).toMatch(
    /退回「专修点」的 2 项投入，共 3 点.*释放「工时」4 点/,
  );
}
test("Studio can opt in from an older template, preview both polarities and reopen an intact project", async ({
  page: p,
}, info) => {
  await openStarter(p, "最终值预算与动态上下限");
  await panel(p, "计算与条件");
  const settings = p.locator('[data-anchor="pool:training"] .poolSettings');
  const gate = settings.getByLabel("点数池启用条件");
  await expect(gate).toHaveValue("");
  await gate.selectOption("role:observer");
  const how = settings.getByLabel("启用方式");
  await expect(how).toHaveValue("yes");
  await how.selectOption("no");
  await expect(settings).toContainText("未选择时也会启用");
  await press(p, "撤销");
  await expect(how).toHaveValue("yes");
  await press(p, "试分配");
  await expect(settings).toContainText("试分配已暂停");
  await expect(settings.locator(".poolPreview")).toHaveCount(0);
  await settings.getByLabel(/模拟前置/).selectOption("observer");
  await expect(settings.locator(".poolPreview")).toBeVisible();
  await settings.getByLabel(/模拟前置/).selectOption("scribe");
  await expect(settings).toContainText("随行职务包含「观星员」时启用");
  await p.setViewportSize({ width: 1024, height: 820 });
  await fits(settings);
  await shot(p, "author", gate);
  await expect(btn(p, "导出 MOD")).toBeEnabled();
  const file = info.outputPath("choice.trpgproject");
  await download(p, "备份工程", file);
  const project = unpackProject(readFileSync(file));
  expect(project.def.manifest.specVersion).toBe("0.2.22");
  expect(project.def.rules.pool.activeWhen).toEqual({
    source: "role",
    table: "posts",
    row: "observer",
    expected: true,
  });
  await gate.selectOption("");
  await expect(how).toHaveCount(0);
  await expect(settings.locator(".poolPreview")).toBeVisible();
  await press(p, "撤销");
  await expect(gate).toHaveValue("role:observer");
});

test("The single formula probe and project checks agree on which accounts are usable", async ({
  page: p,
}) => {
  await openStarter(p, "按选择启用点数池");
  await panel(p, "计算与条件");
  const gate = p
    .locator('[data-anchor="pool:hours"]')
    .getByLabel("点数池启用条件");
  await gate.selectOption("role:observer");
  await expect(p.locator('[data-anchor="pool:office"]')).toContainText(
    /启用条件互相冲突.*随行岗位/,
  );
  await expect(btn(p, "导出 MOD")).toBeDisabled();
  await press(p, "撤销");
  await expect(gate).toHaveValue("");
  await press(p, "添加条件加值");
  const test = p.locator(".formulaTest");
  const output = test.locator("output");
  await p.getByLabel("点数池来源").selectOption("special");
  await expect(output).toContainText("点数池已暂停");
  await test.getByLabel("试算选项").selectOption("role:observer");
  await expect(output).toContainText("触发 +1");
  await test.getByLabel("试算选项").selectOption("role:scribe");
  await expect(output).toContainText("点数池已暂停");
  await expect(test.getByLabel("模拟投入")).toBeDisabled();
  await press(p, "配置条件");
  await expect(p.getByRole("dialog")).toContainText("点数池已暂停");
});

test("An installed character can leave and resume a job, cancel or confirm a refund, and restore unchanged V1 alongside V2", async ({
  page: p,
  browser,
}, info) => {
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const { project } = await makeExercise(expedition);
  const { bytes } = await compile(project);
  await p.goto("/#/rules");
  const chooser = p.waitForEvent("filechooser");
  await press(p, "导入规则包");
  await (await chooser).setFiles(upload("旅团调令.trpgmod", bytes));
  await expect(btn(p, "确认安装")).toBeEnabled();
  await press(p, "确认安装", "开始车卡");
  await p.getByRole("textbox", { name: "姓名", exact: true }).fill("归舟");
  await choose(p, "勘察员");
  await press(p, "下一步");
  const common = pool(p, "通用点"),
    special = pool(p, "专修点"),
    office = pool(p, "文书点"),
    hours = pool(p, "工时");
  await expect(office).toContainText("已暂停");
  await expect(office.locator("input")).toHaveCount(0);
  await amount(common, "勘察").fill("2");
  await amount(special, "勘察").fill("2");
  await amount(special, "记录").fill("1");
  await expect(hours).toContainText("0 / 4");
  await press(p, "下一步", "保存角色");
  const card = p.locator(".characterCard");
  await expect(card).toContainText("勘察员");
  await expect(card).toContainText("专修点");
  await expect(card).not.toContainText("文书点");
  await press(p, "编辑角色");
  await choose(p, "记录员");
  await expect(p.locator(".budgetWarning")).toContainText(
    /分配训练.*专修点.*2 项投入共 3 点.*勘察 2 点、记录 1 点.*暂留「工时」4 点/,
  );
  await shot(p, "impact", p.locator(".budgetWarning"));
  const jump = (title: string) =>
    p
      .getByRole("navigation", { name: "跳转到编辑步骤" })
      .getByRole("button", { name: new RegExp(title) })
      .click();
  await press(p, "前往分配训练");
  await expect(special).toContainText("保留通用点 2 点");
  await expect(hours).toContainText("已暂停 · 暂留");
  await expect(amount(office, "记录")).toHaveAttribute("max", "0");
  await jump("选择岗位");
  await choose(p, "勘察员");
  await jump("分配训练");
  await expect(amount(special, "勘察")).toHaveValue("2");
  await expect(amount(special, "记录")).toHaveValue("1");
  await expect(amount(common, "勘察")).toHaveValue("2");
  await jump("选择岗位");
  await choose(p, "记录员");
  await jump("分配训练");
  await p.reload();
  await expect(special).toContainText("暂留「工时」4 点");
  await expect(special).toContainText("当前值 12");
  await expect(special).toContainText("当前值 5");
  await expect(hours).toContainText("0 / 4");
  await shot(p, "player", special);
  await press(p, "查看工时的预算来源");
  const dialog = p.locator(".sourceDialog");
  await expect(dialog).toContainText(/已花费0.*暂停投入暂留4/);
  await p.keyboard.press("Escape");
  await jump("核对分配");
  await expect(p.locator(".checkReview")).toContainText("已暂停");
  await expect(btn(p, "保存为 V2")).toBeDisabled();
  await press(p, "返回调整 · 分配训练");
  await confirmRelease(p, false);
  await expect(special).toContainText("暂停 2 点");
  await expect(hours).toContainText("0 / 4");
  await p.setViewportSize({ width: 320, height: 835 });
  await fits(p.locator("html"));
  await fits(special);
  await fits(office);
  await shot(p, "phone", special);
  await confirmRelease(p, true);
  await expect(hours).toContainText("4 / 4");
  await expect(btn(p, releaseName)).toHaveCount(0);
  await expect(amount(common, "勘察")).toHaveValue("2");
  await expect(amount(office, "记录")).toHaveAttribute("max", "1");
  await special.locator("summary").click();
  await expect(
    special.locator(".priceLog li").filter({ hasText: "暂停退回" }),
  ).toHaveCount(2);
  await fits(special);
  await amount(office, "记录").fill("1");
  await expect(hours).toContainText("2 / 4");
  await press(p, "下一步");
  await expect(p.locator(".diff")).toContainText("专修点 · 状态");
  await fits(p.locator("html"));
  await p.setViewportSize({ width: 1280, height: 900 });
  await shot(p, "changes", p.locator(".diff"));
  await press(p, "保存为 V2");
  await expect(card).toContainText("记录员");
  await expect(card).toContainText("文书点");
  await expect(card).not.toContainText("专修点");
  await expect(card).toContainText("剩余 2 / 4");
  await press(p, "返回工作区", "角色仓库", "备份角色");
  const file = info.outputPath("expedition.trpgchar");
  await download(p, "完整备份（含规则包）", file);
  const backup = unpackCharacter(readFileSync(file));
  await verifyBackup(backup, bytes);
  expect(backup.history?.ancestors).toHaveLength(1);
  expect(backup.draft.snapshot.values.survey).toBe(12);
  expect(backup.draft.purchases?.filter((entry) => entry.release)).toHaveLength(
    2,
  );
  const fresh = await browser.newPage({
    viewport: { width: 360, height: 850 },
  });
  try {
    fresh.on("pageerror", (e) => errors.push(e.message));
    await fresh.goto(new URL("/", p.url()).href);
    await expect(btn(fresh, "导入角色")).toBeEnabled();
    await fresh.getByLabel("角色档文件").setInputFiles(file);
    await press(fresh, "确认导入副本");
    await fresh.getByRole("button", { name: /归舟/ }).first().click();
    await expect(fresh.locator(".characterCard")).toContainText("剩余 2 / 4");
    await expect(fresh.locator(".characterCard")).not.toContainText("专修点");
    await fits(fresh.locator("html"));
    await press(fresh, "版本历史");
    await fresh.locator(".versionRow").filter({ hasText: "初始版本" }).click();
    fresh.once("dialog", (d) => d.accept());
    await press(fresh, "恢复为 V3");
    await expect(fresh.getByText("正式版 V3")).toBeVisible();
    const restored = fresh.locator(".characterCard");
    await expect(restored).toContainText("勘察员");
    await expect(restored).toContainText(/勘察\s*14/);
    await expect(restored).toContainText("剩余 0 / 4");
    await expect(restored).not.toContainText("文书点");
    await fresh.reload();
    await expect(fresh.getByText("正式版 V3")).toBeVisible();
    await press(fresh, "版本历史");
    await expect(fresh.locator(".versionRow")).toHaveCount(3);
  } finally {
    await fresh.close();
  }
  expect(errors).toEqual([]);
});

test("Exercise 09 exports only the enabled sources, including visible zero balances and blank inactive fields", async ({
  page: p,
}) => {
  const { project, items } = await makeExercise(expedition);
  await p.goto("/#/studio");
  await p
    .getByLabel("选择工程或 MOD")
    .setInputFiles(upload("旅团调令.trpgproject", packProject(project)));
  await press(p, "试跑", "试跑案例");
  await expect(btn(p, "导入案例")).toBeEnabled();
  p.once("dialog", (d) => d.accept());
  await p
    .getByLabel("选择案例文件")
    .setInputFiles(
      upload("换岗.trpgtests", packCases(items, project.def.manifest.id)),
    );
  for (const [index, role] of ["observer", "scribe"].entries()) {
    if (index) {
      await press(p, "试跑案例");
      p.once("dialog", (d) => d.accept());
    }
    await press(p, items[index].name, "带入试跑", "测试导出 PDF");
    const file = "output/studio/expedition-" + role + ".pdf";
    await download(p, "下载 PDF", file);
    const form = (await PDFDocument.load(readFileSync(file))).getForm();
    expect(form.getFields()).toHaveLength(16);
    const values = (pool: string) =>
      ["budget", "paid", "remaining"].map(
        (metric) => form.getTextField(pool + "_" + metric).getText() ?? "",
      );
    const blank = ["", "", ""];
    expect(values("general")).toEqual(["2", "2", "0"]);
    expect(values("special")).toEqual(index ? blank : ["3", "3", "0"]);
    expect(values("office")).toEqual(index ? ["1", "1", "0"] : blank);
    expect(values("hours")).toEqual(index ? ["4", "2", "2"] : ["4", "4", "0"]);
    expect(form.getTextField("survey").getText()).toBe(index ? "12" : "15");
    expect(form.getTextField("role").getText()).toBe(
      index ? "记录员" : "勘察员",
    );
  }
});
