import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import {
  btn,
  panel,
  download,
  studioServer,
  openStarter,
} from "./studioHelpers";
import { packProject, unpackProject } from "../src/studio/project";
import { starterProject, starters } from "../src/studio/start";
import { selection, sourceTable } from "../src/data";
import { unpackCharacter, verifyBackup } from "../src/backup";
import { loadMod } from "../src/loader";

studioServer();
const editor = (p: Page) => p.getByRole("dialog", { name: "多选互斥组" });
const option = (p: Page, name: string) =>
  p.locator("button.option").filter({ hasText: new RegExp("^" + name) });
const member = (p: Page, name: string) =>
  editor(p).getByLabel("互斥项" + name, { exact: true });
const sample = () =>
  starterProject(starters.find((s) => s.name === "互斥选择")!);

test("Studio adds two groups on an older linked list, keeps member ownership, supports undo, import and protected table edits", async ({
  page: p,
}, info) => {
  const click = (name: string) => btn(p, name).click();
  await openStarter(p, "联动选择");
  await panel(p, "页面布局");
  await click("整理背包");
  await click("互斥组");
  const dialog = editor(p);
  await dialog.getByLabel("互斥组名称").fill("背挂位");
  await member(p, "绳索").check();
  await expect(dialog.getByRole("alert")).toContainText("至少需要 2 项");
  await expect(btn(p, "应用互斥设置")).toBeDisabled();
  await dialog.getByLabel("筛选互斥项").fill("绷带");
  await dialog.getByLabel("全选当前 1 项").check();
  await dialog.getByLabel("筛选互斥项").clear();
  await click("只看本组");
  await expect(dialog.locator(".exclusiveChoice")).toHaveCount(2);
  await click("新增互斥组");
  await expect(member(p, "绳索")).toBeDisabled();
  await expect(member(p, "绷带")).toBeDisabled();
  await dialog.getByLabel("互斥组名称").fill("背挂位");
  await expect(dialog.getByRole("alert")).toContainText("重复");
  await dialog.getByLabel("互斥组名称").fill("照明工具");
  await member(p, "风灯").check();
  await member(p, "灯油").check();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await click("应用互斥设置");
  await expect(p.locator(".exclusiveSummary")).toContainText(
    "背挂位、照明工具",
  );
  await click("撤销");
  await expect(btn(p, "互斥组")).toBeVisible();
  await click("重做");
  await click("编辑互斥组");
  await click("移除此组");
  await click("取消");
  await expect(p.locator(".exclusiveSummary")).toContainText("2 个互斥组");
  await panel(p, "规则数据");
  await p
    .locator(".tableRail")
    .getByRole("button", { name: /装备清单/ })
    .click();
  await expect(
    p.getByText(/先解除.*互斥组 · 随身装备 \/ 背挂位/),
  ).toBeVisible();
  await expect(btn(p, "归档记录")).toBeDisabled();
  await expect(btn(p, "删除记录")).toBeDisabled();
  const project = info.outputPath("linked.trpgproject");
  await download(p, "备份工程", project);
  const d = unpackProject(readFileSync(project)).def;
  expect(d.manifest.specVersion).toBe("0.2.12");
  expect(selection(d, "gear")?.exclusive).toEqual([
    { label: "背挂位", rows: ["rope", "wrap"] },
    { label: "照明工具", rows: ["lamp", "oil"] },
  ]);
  await click("返回工程列表");
  await p.getByLabel("选择工程或 MOD").setInputFiles(project);
  await click("试跑");
  await p.getByLabel("角色名", { exact: true }).fill("南星");
  const pick = (name: string) => option(p, name).click();
  await pick("攀登");
  await pick("照明");
  await click("下一步");
  await pick("绳索");
  await pick("风灯");
  await expect(option(p, "灯油")).toBeDisabled();
  await click("上一步");
  await pick("攀登");
  await pick("救护");
  await click("下一步");
  await expect(p.locator(".pausedPicks")).toContainText("绳索");
  await expect(option(p, "绷带")).toContainText("请先移除已暂停的「绳索」");
  await expect(option(p, "绷带")).toBeDisabled();
  await click("移除暂停项绳索");
  await pick("绷带");
  await pick("夹板");
  await click("下一步");
  await click("完成试跑");
  await expect(p.locator(".characterCard")).toContainText("风灯、绷带、夹板");
});
test("A narrow exclusion editor blocks impossible minima, allows cancelling a switch to single and clears rules only on apply", async ({
  page: p,
}) => {
  const click = (name: string) => btn(p, name).click();
  await openStarter(p, "互斥选择");
  await panel(p, "页面布局");
  await click("编辑互斥组");
  const dialog = editor(p);
  await member(p, "头灯").check();
  await expect(dialog.getByRole("alert")).toContainText("最多可选 2 项");
  await expect(btn(p, "应用互斥设置")).toBeDisabled();
  await member(p, "头灯").uncheck();
  const query = dialog.getByLabel("筛选互斥项");
  await query.fill("手持位");
  await expect(dialog.locator(".exclusiveChoice")).toHaveCount(2);
  await query.fill("照明");
  await expect(dialog.locator(".exclusiveChoice")).toHaveCount(2);
  await expect(member(p, "火把")).toBeChecked();
  await query.clear();
  await dialog.getByLabel("互斥组名称").fill("单手持物".repeat(23));
  for (const width of [320, 375, 520, 580, 768, 1152]) {
    await p.setViewportSize({ width, height: 740 });
    for (const element of [
      dialog,
      dialog.locator(".rollSetBody"),
      dialog.locator("footer"),
    ])
      expect(
        await element.evaluate((n) => n.scrollWidth - n.clientWidth),
        String(width),
      ).toBeLessThanOrEqual(1);
    const buttons = await dialog
      .locator("footer button")
      .evaluateAll((xs) => xs.map((x) => x.getBoundingClientRect().top));
    expect(buttons[0]).toEqual(buttons[1]);
    await expect(btn(p, "应用互斥设置")).toBeInViewport();
  }
  await p.keyboard.press("Escape");
  const mode = p.getByLabel("选择方式");
  p.once("dialog", (d) => d.dismiss());
  await mode.selectOption("one");
  await expect(mode).toHaveValue("many");
  await expect(btn(p, "编辑互斥组")).toBeVisible();
  p.once("dialog", (d) => d.accept());
  await mode.selectOption("one");
  await expect(mode).toHaveValue("one");
  await expect(btn(p, "编辑互斥组")).toHaveCount(0);
  await click("撤销");
  await click("编辑互斥组");
  await click("移除此组");
  await click("移除此组");
  await expect(dialog).toContainText("全部互斥限制");
  await click("应用互斥设置");
  await expect(btn(p, "互斥组")).toBeVisible();
  await click("试跑");
  await option(p, "长杖").click();
  await expect(option(p, "火把")).toBeEnabled();
});
const pickGear = async (p: Page) => {
  await p.getByLabel("角色名", { exact: true }).fill("南星");
  await option(p, "长杖").click();
  await expect(option(p, "火把")).toBeDisabled();
  await expect(option(p, "火把")).toContainText("已选「长杖」");
  await option(p, "绳梯").click();
  await expect(option(p, "钩索")).toBeDisabled();
  await option(p, "头灯").click();
};
async function checkCard(p: Page, changed = false) {
  const card = p.locator(".characterCard");
  await expect(card).toContainText(
    changed ? "绳梯、头灯、火把" : "长杖、绳梯、头灯",
  );
  await expect(card).toContainText(changed ? /行进\s*3/ : /行进\s*4/);
  await expect(card).toContainText(changed ? /探查\s*4/ : /探查\s*2/);
}
test("Cross-category switches affect only the current card, PDF, embedded backup and restored history", async ({
  page: p,
  browser,
}, info) => {
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const click = (name: string) => btn(p, name).click();
  await openStarter(p, "互斥选择");
  await panel(p, "工程信息");
  await p.getByLabel("许可").fill("Apache-2.0");
  await panel(p, "PDF 映射");
  await p
    .getByLabel("添加 PDF 模板")
    .setInputFiles("examples/journey/record.pdf");
  for (const [key, value] of Object.entries({
    "Hero.Name": "name",
    "Hero.Inspiration": "travel",
    "Hero.Story": "gear",
    "Skill.Observe": "scout",
    "Skill.Note": "travel",
    "Hero.Observer": "gear:staff",
  }))
    await p.getByLabel("绑定 " + key).selectOption(value);
  await click("试跑");
  await pickGear(p);
  await click("下一步");
  await click("完成试跑");
  await checkCard(p);
  await click("测试导出 PDF");
  const pdf = "output/studio/exclusions.pdf";
  await download(p, "下载 PDF", pdf);
  const form = (await PDFDocument.load(readFileSync(pdf))).getForm();
  for (const [k, v] of Object.entries({
    "Hero.Name": "南星",
    "Hero.Story": "长杖、绳梯、头灯",
    "Hero.Inspiration": "4",
    "Skill.Observe": "2",
    "Skill.Note": "4",
  }))
    expect(form.getTextField(k).getText()).toBe(v);
  expect(form.getCheckBox("Hero.Observer").isChecked()).toBe(true);
  await p.keyboard.press("Escape");
  await click("返回编辑器");
  const mod = info.outputPath("gear.trpgmod");
  await download(p, "导出 MOD", mod);
  expect((await loadMod(readFileSync(mod))).manifest.specVersion).toBe(
    "0.2.12",
  );
  await click("安装到本机");
  await click("确认安装");
  await click("开始车卡");
  await pickGear(p);
  await p.reload();
  await expect(option(p, "火把")).toBeDisabled();
  await expect(option(p, "火把")).toContainText("已选「长杖」");
  await click("下一步");
  await click("保存角色");
  await checkCard(p);
  await click("编辑角色");
  const steps = p.getByRole("navigation", { name: "跳转到编辑步骤" });
  await steps.getByRole("button", { name: /核对装备/ }).click();
  await steps.getByRole("button", { name: /准备出发/ }).click();
  await option(p, "长杖").click();
  await option(p, "火把").click();
  await expect(option(p, "长杖")).toContainText("已选「火把」");
  await click("下一步");
  await click("保存为 V2");
  await checkCard(p, true);
  await click("返回工作区");
  await click("角色仓库");
  await click("备份角色");
  const backup = info.outputPath("gear.trpgchar");
  await download(p, "完整备份（含规则包）", backup);
  const saved = unpackCharacter(readFileSync(backup));
  await verifyBackup(saved, readFileSync(mod));
  expect(saved.draft.picks?.gear).toEqual(["ladder", "lamp", "torch"]);
  expect(saved.history?.ancestors).toHaveLength(1);
  const fresh = await browser.newPage({
    viewport: { width: 360, height: 820 },
  });
  fresh.on("pageerror", (e) => errors.push(e.message));
  await fresh.goto(new URL("/", p.url()).href);
  await expect(btn(fresh, "导入角色")).toBeEnabled();
  await fresh.getByLabel("角色档文件").setInputFiles(backup);
  await btn(fresh, "确认导入副本").click();
  await fresh.getByRole("button", { name: /南星/ }).first().click();
  await checkCard(fresh, true);
  await btn(fresh, "版本历史").click();
  await fresh.locator(".versionRow").filter({ hasText: "初始版本" }).click();
  fresh.once("dialog", (d) => d.accept());
  await btn(fresh, "恢复为 V3").click();
  await checkCard(fresh);
  await fresh.close();
  expect(errors).toEqual([]);
});
async function fromProject(p: Page, project: ReturnType<typeof sample>) {
  await p.goto("/#/studio");
  await p.getByLabel("选择工程或 MOD").setInputFiles({
    name: "test.trpgproject",
    mimeType: "application/octet-stream",
    buffer: Buffer.from(packProject(project)),
  });
  await btn(p, "试跑").click();
  await p.getByLabel("角色名", { exact: true }).fill("南星");
}
test("Search and review still work with 500 rows, duplicate display names and 250 independent groups without categories", async ({
  page: p,
}) => {
  const project = sample();
  const field = selection(project.def, "gear")!;
  delete field.groupBy;
  const table = sourceTable(project.def, "gear")!;
  for (let i = 0; i < 495; i++)
    table.rows.push({
      id: "extra_" + i,
      name: i === 0 ? "头灯" : "工具 " + i,
      description: "备用",
    });
  for (let i = 4; i < 500; i += 2)
    field.exclusive!.push({
      label: "工具组 " + (i / 2 + 1),
      rows: [table.rows[i].id, table.rows[i + 1].id],
    });
  await p.goto("/#/studio");
  await p.getByLabel("选择工程或 MOD").setInputFiles({
    name: "tools.trpgproject",
    mimeType: "application/octet-stream",
    buffer: Buffer.from(packProject(project)),
  });
  await panel(p, "页面布局");
  await btn(p, "编辑互斥组").click();
  const dialog = editor(p),
    query = dialog.getByLabel("筛选互斥项");
  await expect(dialog.locator(".exclusiveChoice")).toHaveCount(500);
  await query.fill("头灯");
  await expect(member(p, "头灯 · lamp")).toBeDisabled();
  await expect(member(p, "头灯 · extra_0")).toBeDisabled();
  await query.fill("工具组 250");
  await expect(dialog.locator(".exclusiveChoice")).toHaveCount(2);
  await btn(p, "取消").click();
  await btn(p, "试跑").click();
  await p.getByLabel("角色名", { exact: true }).fill("青岚");
  const filter = p.getByLabel("筛选出行装备");
  await filter.fill("工具组 250");
  await expect(p.locator("button.option")).toHaveCount(2);
  await option(p, "工具 493").click();
  await expect(option(p, "工具 494")).toContainText("已选「工具 493」");
  await expect(option(p, "工具 494")).toBeDisabled();
  await filter.fill("手持位");
  await option(p, "火把").click();
  await filter.fill("背挂位");
  await option(p, "钩索").click();
  await btn(p, "只看已选").click();
  await expect(p.locator("button.option")).toHaveCount(3);
  await btn(p, "下一步").click();
  await btn(p, "完成试跑").click();
  await expect(p.locator(".characterCard")).toContainText(
    "工具 493、火把、钩索",
  );
});
test("A mobile player is warned before spending a shared slot required for another category", async ({
  page: p,
}) => {
  const project = sample();
  selection(project.def, "gear")!.groupBy!.limits = [
    { category: "light", min: 2, max: 2 },
  ];
  await p.setViewportSize({ width: 320, height: 810 });
  await fromProject(p, project);
  await expect(option(p, "长杖")).toBeDisabled();
  await expect(option(p, "长杖")).toContainText(
    "选择此项后无法同时满足互斥组和最低名额",
  );
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1);
  for (const item of ["绳梯", "火把", "头灯"]) await option(p, item).click();
  await btn(p, "下一步").click();
  await btn(p, "完成试跑").click();
  await expect(p.locator(".characterCard")).toContainText("绳梯、火把、头灯");
});
test("A linked source shows an impossible set of categories before advancing and recovers when the selection changes", async ({
  page: p,
}) => {
  const project = starterProject(starters.find((s) => s.name === "联动选择")!);
  project.def.manifest.specVersion = "0.2.12";
  selection(project.def, "gear")!.exclusive = [
    { label: "大件", rows: ["rope", "piton", "pulley", "lamp"] },
    { label: "小件", rows: ["oil", "tinder"] },
  ];
  await fromProject(p, project);
  await option(p, "攀登").click();
  await option(p, "照明").click();
  await expect(p.locator(".quotaPending")).toContainText(
    "互斥组与当前分类名额无法同时满足",
  );
  await btn(p, "下一步").click();
  await expect(option(p, "攀登")).toBeVisible();
  await option(p, "照明").click();
  await option(p, "救护").click();
  await expect(p.locator(".quotaPending")).toHaveCount(0);
  await btn(p, "下一步").click();
  for (const name of ["绳索", "绷带", "夹板"]) await option(p, name).click();
  await btn(p, "下一步").click();
  await btn(p, "完成试跑").click();
  await expect(p.locator(".characterCard")).toContainText("绳索、绷带、夹板");
});
