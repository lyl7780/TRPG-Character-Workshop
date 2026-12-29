import {
  test,
  expect,
  chromium,
  type Page,
  type Locator,
} from "@playwright/test";
import { readFileSync } from "node:fs";
import templates from "../templates/studio.json" with { type: "json" };
import { starterProject } from "../src/studio/start";
import { compile, unpackProject, packProject } from "../src/studio/project";
import { crossing, makeExercise } from "../examples/cases/mechanisms";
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
    path: "output/studio/call-" + label + ".png",
    animations: "disabled",
  });
};
const open = "打开子流程 · 行前准备",
  inner = "打开子流程 · 沿途交流",
  yes = "确认并返回";
async function install(p: Page) {
  const { bytes } = await compile(starterProject(templates.subflows));
  await p.goto("/#/rules");
  const chooser = p.waitForEvent("filechooser");
  await press(p, "导入规则包");
  await (
    await chooser
  ).setFiles({
    name: "行前准备.trpgmod",
    buffer: Buffer.from(bytes),
    mimeType: "application/zip",
  });
  await press(p, "确认安装", "开始车卡");
  return bytes;
}
async function part(p: Page) {
  await p.getByRole("textbox", { name: "姓名" }).fill("潮生");
  await press(p, open);
  await p.getByRole("textbox", { name: /旅途代号/ }).fill("青鹭");
  await press(p, "下一步", inner);
  await choose(p, "海湾语");
  await choose(p, "河谷语");
  await expect(p.locator(".callPending")).toContainText("3 项");
  await expect(btn(p, yes)).toBeDisabled();
}
async function cancel(p: Page, which = "行前准备", accept = true) {
  const done = new Promise<string>((resolve) => {
    p.once("dialog", async (dialog) => {
      const text = dialog.message();
      if (accept) await dialog.accept();
      else await dialog.dismiss();
      resolve(text);
    });
  });
  await press(p, "取消子流程 · " + which);
  expect(await done).toContain(which);
}
test("An author extracts existing components, orders a nested call, shares it on a second page and can unlink or undo", async ({
  page: p,
}, info) => {
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await openStarter(p, "共用选项与多选");
  await panel(p, "页面布局");
  await press(p, "新建子流程");
  const dialog = p.getByRole("dialog"),
    title = dialog.getByLabel("子流程名称");
  await title.fill("沿途备选");
  await press(p, "添加步骤 · 备选路线", "创建子流程");
  await expect(btn(p, "移除备选路线")).toBeDisabled();
  await press(p, "新建子流程");
  await title.fill("路线计划");
  await press(
    p,
    "添加步骤 · 沿途备选",
    "添加步骤 · 首选路线",
    "提前步骤 · 首选路线",
  );
  await expect(dialog.locator(".sfStep").first()).toContainText("首选路线");
  await expect(dialog).toContainText("入口「沿途备选」移到子流程内");
  await press(p, "创建子流程");
  await expect(p.locator(".sfLink")).toHaveCount(1);
  await press(p, "核对资料", "复用与管理");
  await dialog.getByLabel("选择子流程").selectOption({ label: "路线计划" });
  await expect(dialog).toContainText("补齐 2 个组件");
  await press(p, "复用到当前页");
  await press(p, "编辑子流程 · 路线计划");
  await title.fill("选择行程");
  const free = dialog.getByLabel("允许玩家自由跳转步骤");
  await expect(free).not.toBeChecked();
  await free.check();
  await expect(dialog).toContainText("涉及 2 个页面");
  await fits(dialog);
  await shot(p, "author");
  await press(p, "同步更新 2 页");
  await expect(p.locator(".sfLink")).toContainText("选择行程");
  await p.getByText(/流程按钮与布局预览/).click();
  await expect(p.locator(".demoFields")).toContainText("子流程 · 选择行程");
  await expect(p.locator(".demoFields span")).toHaveCount(2);
  await press(p, "解除调用 · 选择行程");
  await expect(p.locator(".sfLink")).toHaveCount(0);
  await expect(p.locator(".demoFields span")).toHaveCount(3);
  await expect(btn(p, "移除备选路线")).toBeEnabled();
  await press(p, "撤销");
  await expect(p.locator(".sfLink")).toContainText("选择行程");
  const file = info.outputPath("routes.trpgproject");
  await download(p, "备份工程", file);
  const project = unpackProject(readFileSync(file));
  expect(project.def.pages[0].subflows).toEqual(project.def.pages[1].subflows);
  expect(project.def.flows.subflows).toHaveLength(2);
  expect(
    project.def.flows.subflows?.find((x) => x.title === "选择行程")?.free,
  ).toBe(true);
  await press(p, "试跑");
  await p.getByRole("textbox", { name: "称呼" }).fill("初阳");
  await press(p, "打开子流程 · 选择行程");
  await expect(btn(p, "跳到子流程步骤 · 沿途备选")).toBeEnabled();
  await choose(p, "沿河");
  await press(p, "下一步", "打开子流程 · 沿途备选");
  await choose(p, "越岭");
  await press(p, yes, yes, "下一步", "打开子流程 · 选择行程");
  await expect(p.locator(".callTrail")).toContainText("核对资料");
  await choose(p, "穿林");
  await cancel(p, "选择行程");
  await expect(p.locator(".callEntry")).toContainText("沿河");
  await press(p, "完成试跑");
  await expect(p.getByText("试跑完成")).toBeVisible();
  expect(errors).toEqual([]);
});

test("Free navigation lets the player fill later prerequisites first but never skip a required control", async ({
  page: p,
}) => {
  await openStarter(p, "联动选择");
  await panel(p, "页面布局");
  await press(p, "新建子流程");
  const dialog = p.getByRole("dialog");
  await dialog.getByLabel("子流程名称").fill("整装");
  await press(p, "添加步骤 · 随身装备", "添加步骤 · 行程需要");
  await expect(dialog.locator(".sfAdvice")).toContainText(
    "第 1 步的「随身装备」用到第 2 步的「行程需要」",
  );
  await press(p, "将来源移至第 1 步");
  await expect(dialog.locator(".sfStep").first()).toContainText("行程需要");
  await expect(dialog.locator(".sfAdvice")).toHaveCount(0);
  await press(p, "提前步骤 · 随身装备");
  await dialog.getByLabel("允许玩家自由跳转步骤").check();
  for (const width of [320, 390, 1024]) {
    await p.setViewportSize({ width, height: 780 });
    await fits(dialog);
    await fits(dialog.locator(".sfScroll"));
  }
  await press(p, "创建子流程", "试跑", "打开子流程 · 整装");
  await press(p, "下一步");
  await choose(p, "攀登");
  await choose(p, "照明");
  await expect(btn(p, yes)).toBeDisabled();
  await expect(p.locator(".callReminder")).toContainText("第 1 步 · 随身装备");
  await press(p, "返回第 1 步");
  for (const gear of ["绳索", "岩钉", "风灯"]) await choose(p, gear);
  await press(p, "跳到子流程步骤 · 行程需要", yes);
  await expect(p.locator(".callEntry")).toContainText(/绳索.*岩钉.*风灯/);
});
test("Local saves survive a full browser shutdown mid-choice, and an unfinished edit travels with its V1", async ({
  baseURL,
  channel,
  browser,
}, info) => {
  const start = () =>
    chromium.launchPersistentContext(info.outputPath("profile"), {
      channel,
      baseURL,
      headless: true,
    });
  const errors: string[] = [];
  const profile = await start();
  let mod: Uint8Array;
  try {
    const p = profile.pages()[0];
    p.on("pageerror", (e) => errors.push(e.message));
    mod = await install(p);
    await part(p);
    await expect(p.locator("aside")).toContainText(/海湾语.*河谷语/);
    await expect(p.getByText("已保存到本机", { exact: true })).toBeVisible();
  } finally {
    await profile.close();
  }
  const file = info.outputPath("edit.trpgchar");
  const resumed = await start();
  try {
    const p = resumed.pages()[0];
    p.on("pageerror", (e) => errors.push(e.message));
    // Closing the browser leaves the active draft selected. Startup resumes it directly.
    await p.goto("/");
    await expect(p.locator(".callTrail")).toContainText("出发登记 / 行前准备");
    await expect(p.locator("aside")).toContainText(/海湾语.*河谷语/);
    await expect(btn(p, yes)).toBeDisabled();
    await choose(p, "沙原语");
    await press(p, yes, "下一步");
    await expect(p.locator(".callReminder")).toContainText("剩余的 3 点研习点");
    await expect(btn(p, yes)).toBeEnabled();
    await p.getByLabel("给传译分配点数").fill("3");
    await press(
      p,
      yes,
      "下一步",
      "保存角色",
      "编辑角色",
      open,
      "下一步",
      inner,
    );
    await choose(p, "河谷语");
    await expect(btn(p, yes)).toBeDisabled();
    await press(p, "返回工作区", "角色仓库", "备份角色");
    p.once("dialog", (d) => d.accept());
    await download(p, "完整备份（含规则包）", file);
    const backup = unpackCharacter(readFileSync(file));
    await verifyBackup(backup, mod);
    expect(backup.draft.subflow?.frames).toHaveLength(2);
    expect(backup.draft.picks?.languages).toEqual(["coast", "sand"]);
    expect(backup.history?.ancestors[0].draft.picks?.languages).toEqual([
      "coast",
      "river",
      "sand",
    ]);
    expect(backup.history?.ancestors[0].draft.subflow).toBeUndefined();
  } finally {
    await resumed.close();
  }
  const fresh = await browser.newPage();
  try {
    fresh.on("pageerror", (e) => errors.push(e.message));
    await fresh.goto(previewURL());
    await expect(btn(fresh, "导入角色")).toBeEnabled();
    await fresh.getByLabel("角色档文件").setInputFiles(file);
    await press(fresh, "确认导入副本");
    await fresh.getByRole("button", { name: /潮生/ }).first().click();
    await expect(fresh.locator(".draftTitle")).toContainText("编辑 V1");
    await expect(fresh.locator(".callHeading")).toContainText("沿途交流");
    await cancel(fresh, "沿途交流");
    await expect(fresh.locator(".callEntry")).toContainText(
      /海湾语.*河谷语.*沙原语/,
    );
    await cancel(fresh);
    fresh.once("dialog", (d) => d.accept());
    await press(fresh, "取消编辑");
    await expect(fresh.getByText("正式版 V1")).toBeVisible();
    await expect(fresh.locator(".characterCard")).toContainText(/传译\s*9/);
  } finally {
    await fresh.close();
  }
  expect(errors).toEqual([]);
});
test("Resume 2 of 3 at the nested wait in a different browser profile, commit deposits once, then cancel an edit at the second caller", async ({
  page: p,
  browser,
}, info) => {
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const bytes = await install(p);
  await part(p);
  await expect(btn(p, "返回工作区")).toBeEnabled();
  await p.reload();
  await expect(p.locator(".callHeading")).toContainText("沿途交流");
  await expect(p.locator(".callTrail")).toContainText("出发登记 / 行前准备");
  await expect(p.locator("aside")).toContainText(/海湾语.*河谷语/);
  await shot(p, "nested");
  await press(p, "返回工作区");
  await expect(p.locator(".hero")).toContainText(
    "出发登记 / 沿途交流 · 第 1 / 1 步",
  );
  await press(p, "角色仓库");
  await expect(p.locator(".sheetTitle")).toContainText(
    "沿途交流 · 第 1 / 1 步",
  );
  await press(p, "备份角色");
  const file = info.outputPath("waiting.trpgchar");
  const full = p.getByRole("button", { name: /^完整备份/ });
  p.once("dialog", async (d) => {
    expect(d.message()).toContain("许可");
    await d.accept();
  });
  const down = p.waitForEvent("download");
  await full.click();
  await (await down).saveAs(file);
  const backup = unpackCharacter(readFileSync(file));
  await verifyBackup(backup, bytes);
  expect(backup.draft.subflow?.frames).toHaveLength(2);
  const fresh = await browser.newPage({
    viewport: { width: 320, height: 836 },
  });
  try {
    fresh.on("pageerror", (e) => errors.push(e.message));
    await fresh.goto(previewURL());
    await expect(btn(fresh, "导入角色")).toBeEnabled();
    await fresh.getByLabel("角色档文件").setInputFiles(file);
    await press(fresh, "确认导入副本");
    await fresh.getByRole("button", { name: /潮生/ }).first().click();
    await expect(fresh.locator(".callHeading")).toContainText("沿途交流");
    await expect(btn(fresh, yes)).toBeDisabled();
    await fits(fresh.locator("html"));
    await choose(fresh, "山岭语");
    await press(fresh, yes);
    await expect(fresh.locator(".callEntry")).toContainText(
      /海湾语.*河谷语.*山岭语/,
    );
    await fits(fresh.locator("html"));
    await press(fresh, "下一步");
    const input = (name: string) => fresh.getByLabel("给" + name + "分配点数");
    await input("传译").fill("2");
    await input("向导").fill("1");
    await expect(fresh.locator(".allocation")).toContainText("0 / 3");
    await expect(btn(fresh, yes)).toBeEnabled();
    await fits(fresh.locator("html"));
    await shot(fresh, "phone");
    await press(fresh, yes, "下一步");
    await expect(fresh.locator(".allocation")).toContainText("0 / 6");
    await press(fresh, open);
    await expect(fresh.locator(".callTrail")).toContainText("核对行程");
    await expect(fresh.getByRole("textbox", { name: /旅途代号/ })).toHaveValue(
      "青鹭",
    );
    await fresh.getByRole("textbox", { name: /旅途代号/ }).fill("新代号");
    await press(fresh, "下一步", "下一步");
    await input("向导").fill("0");
    await input("传译").fill("3");
    await expect(btn(fresh, "取消子流程 · 行前准备")).toBeEnabled();
    await fresh.reload();
    await expect(input("传译")).toHaveValue("3");
    await cancel(fresh, "行前准备", false);
    await expect(input("传译")).toHaveValue("3");
    await cancel(fresh);
    await expect(fresh.locator(".grid section h2")).toHaveText("核对行程");
    await expect(fresh.locator(".callEntry")).toContainText("青鹭");
    await expect(fresh.locator(".allocation")).toContainText("0 / 6");
    await press(fresh, "保存角色");
    await expect(fresh.locator(".characterCard")).toContainText(/传译\s*8/);
    await expect(fresh.locator(".characterCard")).toContainText(/向导\s*5/);
    await press(fresh, "编辑角色");
    await fresh
      .getByRole("navigation", { name: "跳转到编辑步骤" })
      .getByRole("button", { name: /核对行程/ })
      .click();
    await press(fresh, open);
    await expect(
      fresh
        .getByRole("navigation", { name: "跳转到编辑步骤" })
        .getByRole("button", { name: /出发登记/ }),
    ).toBeDisabled();
    await press(fresh, "跳到子流程步骤 · 研习点");
    await input("向导").fill("0");
    await input("传译").fill("3");
    await press(fresh, yes, "保存为 V2");
    await expect(fresh.locator(".characterCard")).toContainText(/传译\s*9/);
    await press(fresh, "返回工作区", "角色仓库", "备份角色");
    const saved = info.outputPath("final.trpgchar");
    fresh.once("dialog", async (d) => {
      expect(d.message()).toContain("许可");
      await d.accept();
    });
    await download(fresh, "完整备份（含规则包）", saved);
    const v2 = unpackCharacter(readFileSync(saved));
    await verifyBackup(v2, bytes);
    expect(v2.draft.subflow).toBeUndefined();
    expect(v2.draft.purchases?.map((x) => x.delta)).toEqual([2, 1, -1, 1]);
    expect(v2.history?.ancestors[0].draft.purchases).toHaveLength(2);
  } finally {
    await fresh.close();
  }
  expect(errors).toEqual([]);
});
test("Inner cancellation preserves the outer text, outer cancellation restores the page and the original pool", async ({
  page: p,
}) => {
  await openStarter(p, "可复用子流程");
  await press(p, "试跑");
  await part(p);
  await cancel(p, "沿途交流");
  await expect(p.locator(".callEntry")).not.toContainText("海湾语");
  await press(p, "上一步");
  await expect(p.getByRole("textbox", { name: /旅途代号/ })).toHaveValue(
    "青鹭",
  );
  await cancel(p);
  await expect(p.getByRole("textbox", { name: "姓名" })).toHaveValue("潮生");
  await expect(p.locator(".allocation")).toContainText("6 / 6");
  await expect(p.locator(".callEntry")).not.toContainText("青鹭");
  await expect(p.locator(".callEntry")).toContainText("3 项");
});

test("Exercise 10 continues a transported nested wait and exports the two distinct outcomes including all checkbox states", async ({
  page: p,
}) => {
  const { project, items } = await makeExercise(crossing);
  const upload = (name: string, bytes: Uint8Array) => ({
    name,
    mimeType: "application/zip",
    buffer: Buffer.from(bytes),
  });
  await p.goto("/#/studio");
  await p
    .getByLabel("选择工程或 MOD")
    .setInputFiles(upload("行记.trpgproject", packProject(project)));
  await press(p, "试跑", "试跑案例");
  await expect(btn(p, "导入案例")).toBeEnabled();
  p.once("dialog", (d) => d.accept());
  await p
    .getByLabel("选择案例文件")
    .setInputFiles(
      upload("行记.trpgtests", packCases(items, project.def.manifest.id)),
    );
  await press(p, items[0].name);
  await expect(p.getByRole("dialog")).toContainText("沿途交流");
  await press(p, "带入试跑");
  await expect(btn(p, yes)).toBeDisabled();
  await choose(p, "泽地语");
  await press(p, yes, "下一步");
  await p.getByLabel("给传译分配点数").fill("3");
  await press(p, yes, "下一步", "完成试跑");
  await expect(p.getByText("试跑完成")).toBeVisible();
  for (const [i, ending] of ["cancel", "keep"].entries()) {
    await press(p, "试跑案例");
    p.once("dialog", (d) => d.accept());
    await press(p, items[i + 1].name, "带入试跑", "测试导出 PDF");
    const output = "output/studio/crossing-" + ending + ".pdf";
    await download(p, "下载 PDF", output);
    const form = (await PDFDocument.load(readFileSync(output))).getForm();
    expect(form.getFields()).toHaveLength(16);
    for (const id of ["coast", "river", "sand", "ridge", "reed"])
      expect(form.getCheckBox(id).isChecked()).toBe(
        ["coast", "river", i ? "ridge" : "sand"].includes(id),
      );
    const text = (id: string) => form.getTextField(id).getText();
    expect(text("note")).toBe(i ? "北风" : "青鹭");
    expect(text("languages")).toBe(
      i ? "海湾语、河谷语、山岭语" : "海湾语、河谷语、沙原语",
    );
    expect(text("interpret")).toBe(i ? "9" : "8");
    expect(text("guide")).toBe(i ? "4" : "5");
    expect(text("hours_paid")).toBe("6");
    expect(text("study_remaining")).toBe("0");
  }
});
