import { expect, test, type Page, type Locator } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { makeExercise, journal } from "../examples/cases/mechanisms";
import { packCases } from "../src/studio/caseArchive";
import { readFileSync } from "node:fs";
import {
  btn,
  panel,
  studioServer,
  download,
  openStarter,
} from "./studioHelpers";
import { packProject, unpackProject } from "../src/studio/project";
import { pointSources } from "../examples/author/pointSources";
import { loadMod } from "../src/loader";
import { unpackCharacter, verifyBackup } from "../src/backup";

studioServer();
const starter = "最终值预算与动态上下限";
const press = async (p: Page, ...labels: string[]) => {
  for (const s of labels) await btn(p, s).click();
};
const choose = (p: Page, label: string) =>
  p.getByRole("button", { name: new RegExp("^" + label) }).click();
const give = (p: Page, label: string) =>
  p.getByLabel("给研习项目 · " + label + "分配点数");
const pool = (p: Page) => p.getByRole("group", { name: "研习点", exact: true });
const take = async (p: Page, file: string) => {
  await p.mouse.move(0, 0);
  await p.screenshot({
    path: "output/studio/live-" + file + ".png",
    animations: "disabled",
  });
};
async function fits(loc: Locator) {
  await expect
    .poll(() => loc.evaluate((e) => e.scrollWidth - e.clientWidth))
    .toBeLessThanOrEqual(1);
}
async function fixed(p: Page) {
  await openStarter(p, starter);
  await press(p, "试跑");
  await p.getByLabel("试跑骰点").selectOption("fixed");
  await p.getByLabel("待用骰面").fill("5 4 1 1");
  await p.getByRole("textbox", { name: "姓名", exact: true }).fill("闻潮");
  await choose(p, "观星员");
  await press(p, "掷骰");
  await expect(p.locator(".rollPanel")).toContainText("研习点预算 · 44 点");
  await press(p, "下一步");
  await expect(pool(p)).toContainText("44 / 44");
}
test("An author can opt into the enhanced value, set limits, undo and keep them in the project", async ({
  page: p,
}, info) => {
  await p.goto("/#/studio");
  await p
    .getByLabel("选择工程或 MOD")
    .setInputFiles({
      name: "预算.trpgproject",
      mimeType: "application/zip",
      buffer: Buffer.from(packProject(pointSources())),
    });
  await panel(p, "计算与条件");
  await press(p, "改用「研修记录 · 学识」最终值 × 4");
  await expect(p.getByLabel("预算骰点来源")).toHaveValue("");
  await expect(p.getByLabel("预算最终值来源")).toHaveValue("edu");
  await expect(p.getByLabel("最终值倍率")).toHaveValue("4");
  await press(p, "撤销");
  await expect(p.getByLabel("预算骰点来源")).toHaveValue("raw");
  await press(p, "改用「研修记录 · 学识」最终值 × 4");
  await p.getByLabel("研读投入下限").fill("1");
  await press(p, "添加分配范围");
  const group = p.getByRole("group", { name: "分配范围 1" });
  await expect(group.getByLabel(/下限/)).toHaveValue("");
  await expect(group.getByLabel(/上限/)).toHaveValue("");
  await expect(btn(p, "导出 MOD")).toBeDisabled();
  await expect(p.locator(".poolSettings")).toContainText("请填写下限或上限");
  await group.getByLabel("适用项目").selectOption({ label: "整表 · 研修项目" });
  await group.getByLabel("前置选项").selectOption("check:raise");
  await group.getByLabel("生效条件").selectOption("no");
  await group.getByLabel(/下限/).fill("2");
  await group.getByLabel(/上限/).fill("1");
  await expect(btn(p, "导出 MOD")).toBeDisabled();
  await expect(p.locator(".poolSettings")).toContainText("下限不能高于上限");
  await group.getByLabel(/上限/).fill("5");
  await expect(btn(p, "导出 MOD")).toBeEnabled();
  await press(p, "试分配");
  await p.getByLabel(/模拟最终值 · .*学识/).fill("65");
  const preview = p.locator(".poolPreview");
  await expect(preview).toContainText("260 / 260");
  await expect(preview).toContainText("2 至 5 点");
  await p.getByLabel(/模拟前置/).selectOption("raise");
  await expect(preview).toContainText("1 至 3 点");
  await preview.getByRole("button", { name: /分配至上限/ }).click();
  await expect(preview).toContainText("257 / 260");
  await expect(p.locator(".finalFormula")).not.toContainText("骰点 ×");
  await group.scrollIntoViewIfNeeded();
  await take(p, "author");
  await fits(group);
  await p.setViewportSize({ width: 1024, height: 800 });
  await fits(group);
  await fits(preview);
  const file = info.outputPath("live.trpgproject");
  await download(p, "备份工程", file);
  const project = unpackProject(readFileSync(file));
  expect(project.def.manifest.specVersion).toBe("0.2.21");
  expect(project.def.rules.pool).toMatchObject({
    budgetRecords: [{ record: "edu", multiplier: 4 }],
    targets: [{ min: 1, max: 3 }],
    limits: [{ min: 2, max: 5, when: { expected: false, row: "raise" } }],
  });
  expect(project.def.rules.pool.budgetRoll).toBeUndefined();
});

test("Changing a choice shows the preserved deficit, lets the player return, refund and trace the budget", async ({
  page: p,
}) => {
  await fixed(p);
  const group = pool(p);
  const count = give(p, "调查"),
    other = give(p, "记录");
  await expect(group).toContainText("最终值 11 × 4");
  await expect(group).toContainText("2 至 5 点");
  await press(p, "研习项目 · 调查补到下限");
  await expect(count).toHaveValue("2");
  await press(p, "给研习项目 · 调查分配至上限", "给研习项目 · 记录分配至上限");
  await expect(other).toHaveValue("39");
  await press(p, "上一步");
  await choose(p, "抄录员");
  await expect(p.locator(".budgetWarning")).toContainText(
    /旅途研习.*退回 8 点.*超出上限 3 点/,
  );
  await press(p, "下一步");
  await expect(group).toContainText("-8 / 36");
  await expect(count).toHaveValue("5");
  await expect(btn(p, "增加研习项目 · 调查")).toBeDisabled();
  await take(p, "refund");
  await press(p, "下一步");
  await expect(p.locator(".checkReview")).toContainText("退回 8 点");
  await expect(btn(p, "完成试跑")).toBeDisabled();
  await press(p, "返回调整 · 旅途研习");
  await count.fill("4");
  await expect(group).toContainText("-7 / 36");
  await press(p, "研习项目 · 调查退至上限");
  await expect(count).toHaveValue("2");
  await expect(group).toContainText("-5 / 36");
  await other.fill("34");
  await expect(group).toContainText("0 / 36");
  await press(p, "查看研习点的预算来源");
  const detail = p.locator("dialog.sourceDialog");
  await expect(detail.locator("dd")).toHaveText([
    "0",
    "9 × 4 ＝ 36",
    "36",
    "36",
    "0",
  ]);
  await detail.locator(".priceLog summary").click();
  await expect(detail).toContainText("当时预算 · 44 点");
  await expect(detail).toContainText("当时预算 · 36 点");
  await take(p, "trace");
  await detail.locator(".sourceJump").click();
  await expect(detail.locator("h2")).toContainText("灵感的数值来源");
  await expect(detail.locator("dd").last()).toHaveText("9");
  await press(p, "关闭明细", "下一步", "完成试跑");
  await expect(p.locator(".characterCard").first()).toContainText(
    "剩余 0 / 36",
  );
  await expect(p.getByLabel("待用骰面")).toHaveValue("1 1");
});

test("The layout editor and trial agree on limits and the latest reroll; a minimum blocks finish", async ({
  page: p,
}) => {
  await openStarter(p, starter);
  await panel(p, "页面布局");
  await press(p, "旅途研习");
  const settings = p.getByRole("group", {
    name: "点数分配 · 研习点",
    exact: true,
  });
  await expect(settings.getByLabel("预算最终值来源")).toHaveValue("insight");
  const r = settings.getByRole("group", { name: "分配范围 2" });
  await r.getByLabel(/上限/).fill("6");
  await r.scrollIntoViewIfNeeded();
  await fits(r);
  await take(p, "layout");
  await press(p, "试跑");
  await p.getByLabel("试跑骰点").selectOption("fixed");
  await p.getByLabel("待用骰面").fill("5 4 1 1");
  await p.getByRole("textbox", { name: "姓名", exact: true }).fill("流云");
  await choose(p, "观星员");
  await press(p, "掷骰", "下一步");
  await expect(pool(p)).toContainText("2 至 6 点");
  await press(p, "给研习项目 · 记录分配至上限", "下一步");
  await expect(p.locator(".checkReview")).toContainText("还差 2 点");
  await expect(btn(p, "完成试跑")).toBeDisabled();
  await press(p, "上一步", "上一步", "重掷", "确认重掷");
  await expect(p.locator(".budgetWarning")).toContainText("退回 28 点");
  await press(p, "下一步");
  await expect(give(p, "记录")).toHaveValue("44");
  await give(p, "记录").fill("10");
  await press(p, "给研习项目 · 调查分配至上限");
  await expect(give(p, "调查")).toHaveValue("6");
  await press(p, "下一步", "完成试跑");
  await expect(p.locator(".characterCard").first()).toContainText(
    "剩余 0 / 16",
  );
});

test("An installed MOD survives a live deficit on reload, V2 editing, full backup and a fresh profile", async ({
  page: p,
  browser,
}, info) => {
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await openStarter(p, starter);
  await panel(p, "工程信息");
  await p.getByLabel("许可").fill("Apache-2.0");
  const file = info.outputPath("traveller.trpgmod");
  await download(p, "导出 MOD", file);
  const bytes = readFileSync(file);
  expect((await loadMod(bytes)).manifest.specVersion).toBe("0.2.21");
  await p.goto("/#/rules");
  await expect(btn(p, "导入规则包")).toBeEnabled();
  await p.getByLabel("规则包文件").setInputFiles(file);
  await press(p, "确认安装", "开始车卡");
  await p.getByRole("textbox", { name: "姓名", exact: true }).fill("潮声");
  await choose(p, "观星员");
  await press(
    p,
    "掷骰",
    "下一步",
    "给研习项目 · 调查分配至上限",
    "给研习项目 · 记录分配至上限",
    "上一步",
  );
  await choose(p, "抄录员");
  await press(p, "下一步");
  await p.reload();
  const group = pool(p);
  await expect(group).toContainText("还需退回 8 点");
  await expect(give(p, "调查")).toHaveValue("5");
  const old = Number(await give(p, "记录").inputValue());
  await p.setViewportSize({ width: 320, height: 810 });
  await fits(p.locator("html"));
  await fits(group);
  await take(p, "phone");
  await press(p, "研习项目 · 调查退至上限");
  await give(p, "记录").fill(String(old - 5));
  await expect(group).toContainText("0 / " + (old - 3));
  await press(p, "下一步", "保存角色");
  const card = p.locator(".characterCard");
  await expect(card).toContainText("剩余 0 / " + (old - 3));
  await p.setViewportSize({ width: 1280, height: 900 });
  await press(p, "编辑角色");
  const jump = (s: string) =>
    p
      .getByRole("navigation", { name: "跳转到编辑步骤" })
      .getByRole("button", { name: new RegExp(s) })
      .click();
  await expect(p.locator(".editSteps [aria-current=step]")).toContainText(
    "旅人档案",
  );
  await choose(p, "观星员");
  await jump("旅途研习");
  await expect(group).toContainText("8 / " + (old + 5));
  await press(p, "给研习项目 · 记录分配至上限", "下一步");
  await expect(p.locator(".diff")).toContainText("研习点 · 预算");
  await press(p, "保存为 V2");
  await expect(card).toContainText("剩余 0 / " + (old + 5));
  await press(p, "返回工作区", "角色仓库", "备份角色");
  const full = info.outputPath("traveller.trpgchar");
  await download(p, "完整备份（含规则包）", full);
  const backup = unpackCharacter(readFileSync(full));
  await verifyBackup(backup, bytes);
  expect(backup.draft.rolls).toHaveLength(1);
  expect(backup.history?.ancestors).toHaveLength(1);
  const fresh = await browser.newPage({
    viewport: { width: 360, height: 820 },
  });
  try {
    fresh.on("pageerror", (e) => errors.push(e.message));
    await fresh.goto(new URL("/", p.url()).href);
    await expect(btn(fresh, "导入角色")).toBeEnabled();
    await fresh.getByLabel("角色档文件").setInputFiles(full);
    await press(fresh, "确认导入副本");
    await fresh.getByRole("button", { name: /潮声/ }).first().click();
    await expect(fresh.locator(".characterCard")).toContainText(
      "剩余 0 / " + (old + 5),
    );
    await fresh
      .getByRole("button", { name: /查看研习点的预算来源/ })
      .first()
      .click();
    await fits(fresh.locator(".sourceDialog"));
    await expect(fresh.locator(".sourceDialog")).toContainText("最终值 × 4");
    await take(fresh, "phone-budget");
    expect(errors).toEqual([]);
  } finally {
    await fresh.close();
  }
});

test("A pool can be rebound from Studio and the printed worksheet reflects both a refund and a surplus", async ({
  page: p,
}) => {
  const { project, items } = await makeExercise(journal);
  const upload = (name: string, bytes: Uint8Array) => ({
    name,
    buffer: Buffer.from(bytes),
    mimeType: "application/zip",
  });
  await p.goto("/#/studio");
  await p
    .getByLabel("选择工程或 MOD")
    .setInputFiles(upload("观星手记.trpgproject", packProject(project)));
  await panel(p, "PDF 映射");
  const field = p.getByLabel("绑定 remaining", { exact: true });
  await expect(field).toHaveValue("pool:training:remaining");
  await field.selectOption("");
  await field.selectOption("pool:training:paid");
  await expect(field).toHaveAttribute("title", "点数池 · 研习点 · 已花费");
  await field.selectOption("pool:training:remaining");
  await expect(field).toHaveAttribute("title", "点数池 · 研习点 · 剩余点数");
  await press(p, "试跑", "试跑案例");
  await expect(btn(p, "导入案例")).toBeEnabled();
  p.once("dialog", (d) => d.accept());
  await p
    .getByLabel("选择案例文件")
    .setInputFiles(
      upload("路线.trpgtests", packCases(items, project.def.manifest.id)),
    );
  for (const [i, values] of [
    [1, ["36", "36", "0"]],
    [3, ["36", "16", "20"]],
  ] as const) {
    if (i === 3) {
      await press(p, "试跑案例");
      p.once("dialog", (d) => d.accept());
    }
    await press(p, items[i].name, "带入试跑", "测试导出 PDF");
    const file =
      i === 1
        ? "output/studio/journal-refund.pdf"
        : "output/studio/journal-surplus.pdf";
    await download(p, "下载 PDF", file);
    const form = (await PDFDocument.load(readFileSync(file))).getForm();
    expect(form.getFields()).toHaveLength(12);
    expect(
      ["budget", "paid", "remaining"].map((k) =>
        form.getTextField(k).getText(),
      ),
    ).toEqual(values);
    expect(form.getTextField("post").getText()).toBe("抄录员");
    expect(form.getCheckBox("scribe").isChecked()).toBe(true);
    expect(form.getCheckBox("observer").isChecked()).toBe(false);
  }
});
