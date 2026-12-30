import { test, expect, type Page, type Locator } from "@playwright/test";
import { readFileSync } from "node:fs";
import templates from "../templates/studio.json" with { type: "json" };
import { starterProject } from "../src/studio/start";
import { compile, unpackProject, packProject } from "../src/studio/project";
import { stations, makeExercise } from "../examples/cases/mechanisms";
import { packCases } from "../src/studio/caseArchive";
import { PDFDocument } from "pdf-lib";
import { unpackCharacter, verifyBackup } from "../src/backup";
import {
  btn,
  download,
  openStarter,
  panel,
  studioServer,
} from "./studioHelpers";
const previewURL = studioServer();
const press = async (p: Page, ...labels: string[]) => {
  for (const l of labels) await btn(p, l).click();
};
const choose = (p: Page, label: string) =>
  p.getByRole("button", { name: new RegExp("^" + label) }).click();
const fits = async (loc: Locator) =>
  expect
    .poll(() => loc.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBeLessThanOrEqual(1);
const shot = async (p: Page, label: string) => {
  await p.mouse.move(1, 1);
  await p.screenshot({
    path: "output/studio/stations-" + label + ".png",
    animations: "disabled",
  });
};

const upload = (name: string, bytes: Uint8Array) => ({
  name,
  mimeType: "application/zip",
  buffer: Buffer.from(bytes),
});
const dawn = "打开子流程 · 晨湾登记",
  dusk = "打开子流程 · 暮港登记",
  review = "打开子流程 · 两站核对",
  yes = "确认并返回";
const task = (p: Page, name: string) =>
  p.getByRole("textbox", { name: new RegExp(name + "手记") });
const pay = (p: Page, label: string, amount: number) =>
  p.getByLabel("给" + label + "分配点数").fill(String(amount));
const assign = (p: Page, index: number, key: string) =>
  p
    .getByRole("dialog")
    .getByLabel(new RegExp("^替换第 " + index + " 步"))
    .selectOption(key);
const enter = async (p: Page, changed = false) => {
  const { project, revised } = await makeExercise(stations);
  const { bytes } = await compile(changed ? revised : project);
  await p.goto("/#/rules");
  const chooser = p.waitForEvent("filechooser");
  await press(p, "导入规则包");
  await (await chooser).setFiles(upload("双港手册.trpgmod", bytes));
  await press(p, "确认安装", "开始车卡");
  await p.getByRole("textbox", { name: "姓名" }).fill("青屿");
  await press(p, dawn);
  await task(p, "晨湾").fill("灯塔外的浅滩");
  await press(p, "下一步");
  await choose(p, "踏勘");
  await press(p, "下一步");
  await pay(p, "测绘", 2);
  await press(p, yes, dusk);
  await expect(task(p, "暮港")).toHaveValue("");
  await task(p, "暮港").fill("潮水向东");
  await press(p, "下一步");
  await choose(p, "领航");
  await press(p, "下一步");
  await pay(p, "航行", 3);
  await press(p, yes);
  return bytes;
};
async function checkForm(path: string, keep: boolean, changed = false) {
  const form = (await PDFDocument.load(readFileSync(path))).getForm();
  expect(form.getFields()).toHaveLength(17);
  const values = {
    traveller: "青屿",
    dawnNote: "灯塔外的浅滩",
    duskNote: keep ? "潮水转向" : "潮水向东",
    dawnTask: "踏勘",
    duskTask: keep ? "踏勘" : "领航",
    dawn_budget: "2",
    dawn_paid: "2",
    dawn_remaining: "0",
    dusk_budget: "3",
    dusk_paid: "3",
    dusk_remaining: "0",
    chart: keep ? "7" : "4",
    sail: keep ? "3" : changed ? "7" : "6",
  };
  for (const [name, value] of Object.entries(values))
    expect(form.getTextField(name).getText(), name).toBe(value);
  for (const key of ["dawn", "dusk"]) {
    const scout = key === "dawn" || keep;
    expect(form.getCheckBox(key + "_scout").isChecked()).toBe(scout);
    expect(form.getCheckBox(key + "_guide").isChecked()).toBe(!scout);
  }
}

test("Bind fields on an older project, refuse overlap, retain one source, then unlink and undo without losing page data", async ({
  page: p,
}, info) => {
  const project = starterProject(templates.instances),
    d = project.def;
  delete d.flows.instances;
  d.flows.subflows!.pop();
  d.pages[0].subflows = ["morning"];
  delete d.pages[1].subflows;
  d.manifest.specVersion = "0.2.23";
  await compile(project);
  await p.goto("/#/studio");
  await p
    .getByLabel("选择工程或 MOD")
    .setInputFiles(upload("行程.trpgproject", packProject(project)));
  await panel(p, "页面布局");
  await press(p, "改用其他字段 · 晨湾登记");
  const dialog = p.getByRole("dialog");
  await dialog.getByLabel("入口名称").fill("暮港登记");
  await expect(btn(p, "创建关联入口")).toBeDisabled();
  await assign(p, 1, "duskNote");
  await expect(dialog.getByRole("status")).toContainText("共用");
  await expect(btn(p, "创建关联入口")).toBeDisabled();
  await assign(p, 2, "duskTask");
  await assign(p, 3, "duskStudy");
  await expect(dialog).toContainText("已更换 3 / 3");
  await expect(btn(p, "创建关联入口")).toBeEnabled();
  await fits(dialog);
  await shot(p, "bind");
  await press(p, "创建关联入口");
  await expect(p.locator(".sfLink")).toHaveCount(2);
  const file = info.outputPath("linked.trpgproject");
  await download(p, "备份工程", file);
  const definition = unpackProject(readFileSync(file)).def;
  expect(definition.manifest.specVersion).toBe("0.2.25");
  expect(definition.flows.subflows).toHaveLength(1);
  const binding = definition.flows.instances![0];
  expect(binding.bindings.map((v) => v.to)).toEqual([
    "duskNote",
    "duskTask",
    "duskStudy",
  ]);
  expect(definition.pages[0].subflows).toEqual(["morning", binding.id]);
  await p.reload();
  await panel(p, "页面布局");
  await press(p, "编辑子流程 · 晨湾登记", "提前步骤 · 晨湾任务");
  await dialog.getByLabel("允许玩家自由跳转步骤").uncheck();
  await press(p, "保存子流程");
  await expect(p.locator(".sfLink").last()).toContainText(
    "暮港任务 → 暮港手记 → 暮港研习点",
  );
  await press(p, "编辑绑定 · 暮港登记");
  p.once("dialog", (d) => d.accept());
  await press(p, "转为独立子流程");
  await expect(btn(p, "编辑子流程 · 暮港登记")).toBeEnabled();
  await press(p, "撤销");
  await expect(btn(p, "编辑绑定 · 暮港登记")).toBeEnabled();
  await press(p, "试跑", dusk);
  await expect(btn(p, "跳到子流程步骤 · 暮港手记")).toHaveCount(0);
  await choose(p, "踏勘");
  await press(p, "下一步");
  await expect(task(p, "暮港")).toBeVisible();
});

test("Linked starter works without catalog; narrow binding editor previews parent pages and preserves existing selections", async ({
  page: p,
}) => {
  await openStarter(p, "同一流程分开填写");
  await panel(p, "页面布局");
  await press(p, "编辑绑定 · 暮港登记");
  const dialog = p.getByRole("dialog");
  await expect(dialog).toContainText("上层子流程 · 两站核对");
  await expect(dialog).toContainText("涉及 2 个页面");
  await expect(dialog.getByLabel(/替换第 3 步/)).toHaveValue("duskStudy");
  await p.setViewportSize({ width: 320, height: 760 });
  await fits(dialog);
  await fits(dialog.locator(".sfScroll"));
  await assign(p, 3, "dawnStudy");
  await expect(btn(p, "保存绑定")).toBeDisabled();
  await assign(p, 3, "duskStudy");
  await dialog.getByLabel("入口名称").fill("远港登记");
  await press(p, "保存绑定");
  await expect(btn(p, "编辑绑定 · 远港登记")).toBeEnabled();
  await p.setViewportSize({ width: 1380, height: 880 });
  await press(p, "复用与管理");
  await dialog.getByLabel("选择子流程").selectOption("evening");
  await expect(dialog).toContainText("来源 · 晨湾登记");
  await press(p, "编辑绑定");
  await expect(dialog.getByLabel("入口名称")).toHaveValue("远港登记");
  await press(p, "关闭绑定设置");
  await press(p, "试跑", dawn);
  await expect(btn(p, "跳到子流程步骤 · 晨湾任务")).toBeEnabled();
});

test("Editing source steps previews the released controls, resolves overlaps in the same dialog and undoes both pages", async ({
  page: p,
}, info) => {
  await openStarter(p, "同一流程分开填写");
  await panel(p, "页面布局");
  const dialog = p.getByRole("dialog");
  const edit = "编辑子流程 · 晨湾登记",
    save = "同步更新 2 页";
  await press(p, edit, "移除步骤 · 晨湾手记", "查看关联入口");
  await expect(dialog.locator(".sfRelated")).toContainText(
    "移出「暮港登记」的步骤 · 暮港手记",
  );
  await expect(
    dialog.locator(".sfImpact small").filter({ hasText: "2 个组件恢复平铺" }),
  ).toHaveCount(2);
  await press(p, save);
  await expect(p.locator(".sfLink").last()).not.toContainText("暮港手记");
  await press(p, edit, "添加步骤 · 晨湾手记", "查看关联入口");
  await expect(dialog.getByRole("status")).toContainText(/重复使用|共用/);
  await expect(dialog.locator("button.primary")).toBeDisabled();
  await dialog
    .getByLabel("暮港登记 · 替换第 3 步 · 晨湾手记")
    .selectOption("duskNote");
  await expect(btn(p, save)).toBeEnabled();
  await shot(p, "related");
  await press(p, save);
  await expect(p.locator(".sfLink").last()).toContainText(
    "暮港任务 → 暮港研习点 → 暮港手记",
  );
  const path = info.outputPath("sync.trpgproject");
  await download(p, "备份工程", path);
  await compile(unpackProject(readFileSync(path)));
  await press(p, "撤销");
  await expect(p.locator(".sfLink").first()).not.toContainText("晨湾手记");
  await expect(p.locator(".sfLink").last()).not.toContainText("暮港手记");
  await press(p, "撤销");
  await expect(p.locator(".sfLink").last()).toContainText(
    "暮港手记 → 暮港任务 → 暮港研习点",
  );
});

test("A player cancels a nested change, resumes a second change on another device and exports the two independent sets", async ({
  page: p,
  browser,
}, info) => {
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const bytes = await enter(p);
  await expect(p.locator(".callEntry").first()).toContainText("灯塔外的浅滩");
  await expect(p.locator(".callEntry").last()).toContainText("潮水向东");
  await shot(p, "entries");
  await press(p, "下一步");
  const edit = async () => {
    await press(p, review, "跳到子流程步骤 · 暮港登记", dusk);
    await expect(task(p, "暮港")).toHaveValue("潮水向东");
    await task(p, "暮港").fill("潮水转向");
    await press(p, "下一步");
    await choose(p, "踏勘");
    await press(p, "下一步");
    await pay(p, "航行", 1);
    await pay(p, "测绘", 2);
  };
  await edit();
  await press(p, yes);
  p.once("dialog", (d) => d.accept());
  await press(p, "取消子流程 · 两站核对");
  await edit();
  await expect(p.getByText("已保存到本机", { exact: true })).toBeVisible();
  await p.reload();
  await expect(p.locator(".callHeading")).toContainText("暮港登记");
  await expect(p.locator(".callTrail")).toContainText("核对手册 / 两站核对");
  await press(p, "返回工作区", "角色仓库", "备份角色");
  const file = info.outputPath("both.trpgchar");
  await download(p, "完整备份（含规则包）", file);
  const backup = unpackCharacter(readFileSync(file));
  await verifyBackup(backup, bytes);
  expect(backup.draft.subflow?.frames.map((f) => f.flow)).toEqual([
    "tour",
    "evening",
  ]);
  expect(backup.draft.snapshot.values).toMatchObject({
    dawnNote: "灯塔外的浅滩",
    duskNote: "潮水转向",
    chart: 7,
    sail: 3,
  });
  const fresh = await browser.newPage({
    viewport: { width: 320, height: 836 },
  });
  try {
    fresh.on("pageerror", (e) => errors.push(e.message));
    await fresh.goto(previewURL("/#/characters"));
    await expect(btn(fresh, "导入角色")).toBeEnabled();
    await fresh.getByLabel("角色档文件").setInputFiles(file);
    await press(fresh, "确认导入副本");
    await fresh.locator(".openSheet").click();
    await expect(fresh.locator(".callHeading")).toContainText("暮港登记");
    await fits(fresh.locator("html"));
    await press(fresh, yes, yes, "保存角色");
    await expect(fresh.locator(".characterCard")).toContainText("灯塔外的浅滩");
    await expect(fresh.locator(".characterCard")).toContainText("潮水转向");
    await fits(fresh.locator("html"));
    await press(fresh, "导出可填 PDF");
    const path = "output/studio/stations-player.pdf";
    await download(fresh, "下载 PDF", path);
    await checkForm(path, true);
    await fresh.setViewportSize({ width: 1440, height: 920 });
    await expect(fresh.locator(".pdfDialog")).toHaveCount(0);
    await shot(fresh, "sheet");
    await press(fresh, "编辑角色", dusk);
    await expect(task(fresh, "暮港")).toHaveValue("潮水转向");
    await task(fresh, "暮港").fill("潮退");
    await press(
      fresh,
      "跳到子流程步骤 · 暮港研习点",
      yes,
      "下一步",
      "保存为 V2",
    );
    await expect(fresh.getByText("正式版 V2")).toBeVisible();
    await expect(fresh.locator(".characterCard")).toContainText("灯塔外的浅滩");
    await expect(fresh.locator(".characterCard")).toContainText("潮退");
  } finally {
    await fresh.close();
  }
  expect(errors).toEqual([]);
});

test("A revised MOD prints the new guide bonus without changing the dawn values", async ({
  page: p,
}) => {
  await enter(p, true);
  await press(p, "下一步", "保存角色", "导出可填 PDF");
  const output = "output/studio/stations-revised.pdf";
  await download(p, "下载 PDF", output);
  await checkForm(output, false, true);
});

test("Exercise 11 resumes in the linked entry and exports both parent decisions with separate notes, checkboxes and totals", async ({
  page: p,
}) => {
  const { project, items } = await makeExercise(stations);
  await p.goto("/#/studio");
  await p
    .getByLabel("选择工程或 MOD")
    .setInputFiles(upload("手册.trpgproject", packProject(project)));
  await press(p, "试跑", "试跑案例");
  await expect(btn(p, "导入案例")).toBeEnabled();
  p.once("dialog", (d) => d.accept());
  await p
    .getByLabel("选择案例文件")
    .setInputFiles(
      upload("路线.trpgtests", packCases(items, project.def.manifest.id)),
    );
  await press(p, items[0].name);
  await expect(p.getByRole("dialog")).toContainText("暮港登记");
  await press(p, "带入试跑");
  await expect(p.locator(".callHeading")).toContainText("暮港登记");
  await choose(p, "领航");
  await press(p, "下一步");
  await pay(p, "航行", 3);
  await press(p, yes, "下一步", "完成试跑");
  await expect(p.getByText("试跑完成")).toBeVisible();
  for (const [i, ending] of ["cancel", "keep"].entries()) {
    await press(p, "试跑案例");
    p.once("dialog", (d) => d.accept());
    await press(p, items[i + 1].name, "带入试跑", "测试导出 PDF");
    const path = "output/studio/stations-" + ending + ".pdf";
    await download(p, "下载 PDF", path);
    await checkForm(path, !!i);
  }
});
