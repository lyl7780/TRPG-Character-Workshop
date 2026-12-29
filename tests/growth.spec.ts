import { test, expect, type Page, type Locator } from "@playwright/test";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { project as projectRole } from "../src/engine";
import { growthExamples } from "../examples/cases/growth";
import { migrationExamples } from "../examples/cases/migration";
import { compile, packProject, unpackProject } from "../src/studio/project";
import { packCharacter, unpackCharacter, verifyBackup } from "../src/backup";
import { btn, download, panel, studioServer } from "./studioHelpers";

const url = studioServer();
const buttons = async (p: Page, ...names: string[]) => {
  for (const name of names) await btn(p, name).click();
};
const file = (name: string, data: Uint8Array) => ({
  name,
  mimeType: "application/zip",
  buffer: Buffer.from(data),
});
const sheet = (p: Page) => p.locator(".characterCard");
const growth = (p: Page) => p.locator(".growthPage");
const fitted = async (locator: Locator) =>
  expect
    .poll(() => locator.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBeLessThanOrEqual(1);
const input = (p: Page, item: string) =>
  growth(p)
    .getByRole("group", { name: item, exact: true })
    .getByRole("spinbutton");
const title = (p: Page) =>
  growth(p).getByRole("textbox", { name: /场次或备注/ });
const confirm = "确认成长为 V2";
const pic = async (p: Page, name: string) => {
  await p.mouse.move(0, 0);
  await p.screenshot({
    path: "output/studio/growth-" + name + ".png",
    animations: "disabled",
    fullPage: true,
  });
};
let kit: Awaited<ReturnType<typeof growthExamples>>;
let base: Uint8Array;
test.beforeAll(async () => {
  kit = await growthExamples();
  base = packProject((await migrationExamples()).ready);
});
async function install(p: Page, data: Uint8Array) {
  await p.goto(url("/#/characters"));
  await expect(btn(p, "导入角色")).toBeEnabled();
  await p.getByLabel("角色档文件").setInputFiles(file("青屿.trpgchar", data));
  await buttons(p, "确认导入副本");
  await expect(p.locator(".openSheet")).toHaveCount(1);
}
async function open(p: Page, key: "crossing" | "journal" = "crossing") {
  const { role, bytes } = kit[key];
  await install(p, packCharacter(role, true, bytes));
  await p.locator(".openSheet").click();
  await expect(btn(p, "角色成长")).toBeEnabled();
}
async function exportSheet(
  p: Page,
  name: string,
  expected: Record<string, string>,
) {
  const path = "output/studio/growth-" + name + ".pdf";
  await download(p, "下载 PDF", path);
  const doc = await PDFDocument.load(readFileSync(path));
  for (const [id, value] of Object.entries(expected))
    expect(doc.getForm().getTextField(id).getText(), id).toBe(value);
  await expect(p.locator(".pdfDialog")).toHaveCount(0);
}
async function archive(
  p: Page,
  path: string,
  which: "full" | "snapshot" = "full",
) {
  await buttons(p, "返回工作区", "角色仓库", "备份角色");
  await download(
    p,
    which === "full" ? "完整备份（含规则包）" : "快照备份（不含规则包）",
    path,
  );
  return unpackCharacter(readFileSync(path));
}
async function cancel(p: Page) {
  p.once("dialog", (d) => d.accept());
  await buttons(p, "取消成长");
  await expect(p.locator(".roleCover")).toContainText("正式版");
}

test("Growth can be cancelled without changing V1, resumes in the right session, commits once and restores V1 as V3", async ({
  page: p,
  browser,
}, info) => {
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await open(p);
  await expect(sheet(p)).toContainText(/传译\s*10/);
  await buttons(p, "角色成长");
  await expect(btn(p, confirm)).toBeDisabled();
  await input(p, "传译").fill("5");
  await expect(growth(p)).toContainText(/传译 · 最终值\s*10\s*15/);
  await expect(growth(p)).toContainText(/向导 · 最终值\s*7\s*8/);
  await expect(btn(p, "增加向导")).toBeDisabled();
  await cancel(p);
  await expect(sheet(p)).toContainText(/传译\s*10/);
  await buttons(p, "版本历史");
  await expect(p.locator(".versionRow")).toHaveCount(1);
  await buttons(p, "角色成长");
  await title(p).fill("第三场 · 护送过河");
  await buttons(p, "给传译分配至上限");
  await expect(btn(p, confirm)).toBeEnabled();
  await p.reload();
  await expect(title(p)).toHaveValue("第三场 · 护送过河");
  await expect(input(p, "传译")).toHaveValue("5");
  await pic(p, "compare");
  await buttons(p, "预览成长后角色卡");
  const after = p.getByRole("dialog", { name: "成长后角色卡" });
  await expect(after).toContainText(/传译\s*15/);
  await expect(after).toContainText(/向导\s*8/);
  await buttons(p, "关闭大图");
  await expect(title(p)).toHaveValue("第三场 · 护送过河");
  await buttons(p, confirm);
  await expect(p.locator(".roleCover")).toContainText("正式版 V2");
  await expect(sheet(p)).toContainText(/传译\s*15/);
  await expect(sheet(p)).toContainText(/向导\s*8/);
  await p.locator(".growthLog summary").click();
  await expect(p.locator(".growthLog")).toContainText("第三场 · 护送过河");
  await buttons(p, "导出可填 PDF");
  await exportSheet(p, "crossing", {
    interpret: "15",
    guide: "8",
    hours_paid: "3",
    study_paid: "3",
  });
  const path = info.outputPath("version2.trpgchar");
  const data = await archive(p, path);
  await verifyBackup(data, kit.crossing.bytes);
  expect(data.history?.ancestors).toHaveLength(1);
  expect(data.history!.ancestors[0].draft.advances).toBeUndefined();
  expect(data.draft.purchases).toEqual(kit.crossing.role.purchases);
  const other = await browser.newPage();
  try {
    await install(other, readFileSync(path));
    await other.locator(".openSheet").click();
    await buttons(other, "版本历史");
    const rows = other.locator(".versionRow");
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText("成长 · 第三场");
    await expect(other.locator(".diff")).toContainText("累计成长");
    other.once("dialog", (d) => d.accept());
    await buttons(other, "恢复为 V3");
    await expect(sheet(other)).toContainText(/传译\s*10/);
    await expect(other.locator(".growthLog")).toHaveCount(0);
    await buttons(other, "版本历史");
    await expect(rows).toHaveCount(3);
    const v3 = await archive(other, info.outputPath("version3.trpgchar"));
    await verifyBackup(v3, kit.crossing.bytes);
    expect(v3.history!.ancestors[1].draft.advances).toEqual(
      data.draft.advances,
    );
  } finally {
    await other.close();
  }
  expect(errors).toEqual([]);
});

test("A funding upgrade keeps already paid history, enables further spending at the new budget and exports current totals", async ({
  page: p,
}, info) => {
  await open(p, "journal");
  await buttons(p, "角色成长");
  const insight = growth(p).locator(".growthItem").filter({ hasText: "灵感" });
  await insight.getByRole("spinbutton").fill("1");
  await expect(growth(p)).toContainText(/研习点 · 预算\s*36\s*40/);
  await expect(growth(p)).toContainText(/研习点 · 剩余\s*0\s*4/);
  await pic(p, "funding");
  await buttons(p, confirm, "导出可填 PDF");
  await exportSheet(p, "journal", {
    insight: "10",
    budget: "40",
    remaining: "4",
    paid: "36",
    investigate: "4",
    note: "35",
  });
  await buttons(p, "编辑角色", "下一步");
  await p.getByLabel(/给.*记录分配点数/).fill("38");
  await buttons(p, "下一步", "保存为 V3");
  await expect(p.locator(".roleCover")).toContainText("正式版 V3");
  const backup = await archive(p, info.outputPath("v3.trpgchar"));
  await verifyBackup(backup, kit.journal.bytes);
  expect(backup.draft.purchases?.slice(0, -1)).toEqual(
    kit.journal.role.purchases,
  );
  expect(backup.draft.purchases?.at(-1)?.budgetAtPurchase).toBe(40);
  expect(backup.draft.rolls).toEqual(kit.journal.role.rolls);
  expect(backup.draft.advances).toHaveLength(1);
});

test("A mandatory budget can be filled during growth, reverted, reloaded and saved as a single version", async ({
  page: p,
  browser,
}, info) => {
  const custom = structuredClone(kit.journal.project);
  custom.def.rules.validation.spendAll = true;
  const { mod, bytes } = await compile(custom);
  const d = { ...kit.journal.role, lock: mod.lock };
  await install(p, packCharacter(d, true, bytes));
  await p.locator(".openSheet").click();
  const extra = p.locator(".growthExtras");
  const record = extra.getByLabel("给研习项目 · 记录分配点数");
  const add = async () => {
    await buttons(p, "角色成长", "给旅人素质 · 灵感分配至上限");
    await expect(btn(p, confirm)).toBeDisabled();
    await expect(growth(p)).toContainText("请分配剩余的 4 点研习点");
    await expect(btn(p, "减少研习项目 · 记录")).toBeDisabled();
    await expect(record).toHaveAttribute("min", "34");
    await record.fill("33");
    await expect(extra.getByRole("alert")).toContainText("请填 34 至 38");
    await record.fill("38");
    await expect(btn(p, confirm)).toBeEnabled();
    await expect(input(p, "旅人素质 · 灵感")).toBeDisabled();
    await expect(growth(p)).toContainText("补分 +4");
  };
  await add();
  await buttons(p, "撤回研习项目 · 记录的补分");
  await expect(record).toHaveValue("34");
  await expect(btn(p, confirm)).toBeDisabled();
  await buttons(p, "给研习项目 · 记录分配至上限");
  await cancel(p);
  await expect(sheet(p)).toContainText(/灵感\s*9/);
  await add();
  await pic(p, "supplement");
  await p.reload();
  await expect(record).toHaveValue("38");
  await p.setViewportSize({ width: 320, height: 820 });
  for (const area of [p.locator("html"), growth(p), extra]) await fitted(area);
  await pic(p, "supplement-phone");
  const path = info.outputPath("supplement.trpgchar");
  const data = await archive(p, path);
  await verifyBackup(data, bytes);
  expect(data.draft.growthDraft?.topUps).toHaveLength(1);
  const restored = await browser.newPage();
  try {
    await install(restored, readFileSync(path));
    await restored.locator(".openSheet").click();
    await buttons(restored, confirm);
    await expect(restored.locator(".roleCover")).toContainText("正式版 V2");
    const final = await archive(
      restored,
      info.outputPath("v2mandatory.trpgchar"),
    );
    await verifyBackup(final, bytes);
    expect(final.history!.ancestors).toHaveLength(1);
    expect(final.history!.ancestors[0].draft.snapshot).toEqual(d.snapshot);
    expect(final.draft.snapshot.values).toMatchObject({
      insight: 10,
      note: 39,
    });
    expect(final.draft.rolls).toEqual(d.rolls);
    expect(final.draft.purchases?.slice(0, -1)).toEqual(d.purchases);
    expect(final.draft.snapshot.remaining).toBe(0);
  } finally {
    await restored.close();
  }
});

test("A 320px player can restore a full growth draft, respect the next session cap and make an independent cancellation", async ({
  page: p,
  browser,
}, info) => {
  await p.setViewportSize({ width: 320, height: 820 });
  await open(p);
  await fitted(p.locator("html"));
  await buttons(p, "角色成长");
  await title(p).fill("第一场 · 旧港");
  await input(p, "向导").fill("2");
  await input(p, "传译").fill("1");
  await expect(growth(p)).toContainText("已用 5 点");
  for (const area of [p.locator("html"), growth(p), p.locator(".growthReview")])
    await fitted(area);
  await pic(p, "phone");
  const path = info.outputPath("waiting.trpgchar");
  const data = await archive(p, path);
  expect(data.final).toBe(false);
  await verifyBackup(data, kit.crossing.bytes);
  expect(data.draft.growthDraft?.amounts).toEqual({ guide: 2, interpret: 1 });
  expect(data.history?.ancestors).toHaveLength(1);
  await expect(p.locator(".openSheet")).toContainText("成长中");
  const fresh = await browser.newPage({
    viewport: { width: 320, height: 820 },
  });
  try {
    await install(fresh, readFileSync(path));
    await fresh.locator(".openSheet").click();
    await expect(title(fresh)).toHaveValue("第一场 · 旧港");
    await buttons(fresh, confirm);
    await expect(sheet(fresh)).toContainText(/向导\s*9/);
    await buttons(fresh, "角色成长", "给向导分配至上限");
    await expect(input(fresh, "向导")).toHaveValue("1");
    await expect(btn(fresh, "增加向导")).toBeDisabled();
    await expect(growth(fresh)).toContainText("已达累计上限");
    await buttons(fresh, "确认成长为 V3");
    await expect(sheet(fresh)).toContainText(/向导\s*10/);
    await expect(fresh.locator(".growthLog")).toContainText("成长记录 · 2 次");
    await fitted(fresh.locator("html"));
  } finally {
    await fresh.close();
  }
  await p.locator(".openSheet").click();
  await cancel(p);
  await expect(sheet(p)).toContainText(/向导\s*7/);
});

test("A copy and a snapshot keep an independent cancellable base even with growth already recorded", async ({
  page: p,
}, info) => {
  await open(p);
  await buttons(p, "角色成长", "给传译分配至上限", confirm);
  await buttons(p, "角色成长", "给向导分配至上限");
  await title(p).fill("保留第二场草稿");
  const path = info.outputPath("snapshot.trpgchar");
  const data = await archive(p, path, "snapshot");
  expect(data.bytes).toBeUndefined();
  expect(data.history).toBeUndefined();
  await verifyBackup(data, kit.crossing.bytes);
  const all = p.locator(".openSheet");
  await expect(all).toContainText("成长中 · V2");
  await buttons(p, "复制角色");
  await expect(all).toHaveCount(2);
  const copied = all.filter({ hasText: "副本 1" });
  await expect(copied).toContainText("成长中 · V1");
  await copied.click();
  await expect(title(p)).toHaveValue("保留第二场草稿");
  await cancel(p);
  await expect(sheet(p)).toContainText(/向导\s*8/);
  await expect(p.locator(".growthLog")).toContainText("成长记录 · 1 次");
  await buttons(p, "返回工作区", "角色仓库");
  await p.getByLabel("角色档文件").setInputFiles(path);
  await expect(p.getByRole("dialog")).toContainText(
    "快照导入后以独立 V1 为起点",
  );
  await buttons(p, "确认导入副本");
  await expect(all).toHaveCount(3);
  await all.filter({ hasText: "成长中 · V1" }).click();
  await expect(title(p)).toHaveValue("保留第二场草稿");
  await buttons(p, confirm);
  await expect(sheet(p)).toContainText(/向导\s*10/);
  await expect(p.locator(".growthLog")).toContainText("成长记录 · 2 次");
  await buttons(p, "返回工作区", "角色仓库");
  await all.filter({ hasText: "成长中 · V2" }).click();
  await expect(title(p)).toHaveValue("保留第二场草稿");
  await cancel(p);
  await expect(sheet(p)).toContainText(/向导\s*8/);
  await expect(p.locator(".roleCover")).toContainText("正式版 V2");
});

test("An author can filter and add a whole numerical table, and the player can find late rows and review only selected gains", async ({
  page: p,
}, info) => {
  const project = structuredClone(kit.crossing.project);
  const extra = Array.from({ length: 31 }, (_, i) => ({
    id: "row" + i,
    name: "技艺" + (i + 1),
    description: "练习项目",
    base: i,
  }));
  project.def.tables.collections!.push({
    id: "extra",
    name: "手艺",
    kind: "numbers",
    columns: [],
    noAllocation: true,
    rows: extra,
  });
  await p.goto(url("/#/studio"));
  await p
    .getByLabel("选择工程或 MOD")
    .setInputFiles(file("成长项目.trpgproject", packProject(project)));
  await panel(p, "计算与条件");
  const controls = p.locator(".growthSettings");
  await controls.getByLabel("筛选可成长项目").fill("手艺");
  await expect(controls.locator(".growthTarget")).toHaveCount(20);
  await buttons(p, "选中筛选结果", "再显示 11 项");
  await expect(controls.locator(".growthTarget")).toHaveCount(31);
  await expect(controls.getByRole("checkbox", { checked: true })).toHaveCount(
    31,
  );
  const path = info.outputPath("all.trpgproject");
  await download(p, "备份工程", path);
  const edited = unpackProject(readFileSync(path));
  expect(edited.def.rules.growth!.targets).toHaveLength(33);
  const { mod, bytes } = await compile(edited);
  const d = { ...kit.crossing.role, lock: mod.lock };
  d.snapshot = projectRole(mod, d);
  await install(p, packCharacter(d, true, bytes));
  await p.locator(".openSheet").click();
  await buttons(p, "角色成长");
  const rows = growth(p).locator(".growthItem");
  await expect(rows).toHaveCount(24);
  await buttons(p, "再显示 9 项");
  await expect(rows).toHaveCount(33);
  const search = p.getByLabel("查找成长项目");
  await search.fill("技艺31");
  await expect(rows).toHaveCount(1);
  await input(p, "手艺 · 技艺31").fill("3");
  await expect(growth(p)).toContainText(/技艺31 · 最终值\s*30\s*33/);
  await search.fill("");
  await buttons(p, "只看已选");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("技艺31");
  await buttons(p, confirm);
  await p.locator(".growthLog summary").click();
  await expect(p.locator(".growthLog")).toContainText("手艺 · 技艺31 +3");
});

test("A competing tab sees only the formal head, and an IndexedDB failure leaves one pending session until retry", async ({
  page: p,
  context,
}) => {
  await open(p);
  await buttons(p, "角色成长", "增加传译");
  await expect(btn(p, confirm)).toBeEnabled();
  const other = await context.newPage();
  await other.goto(url("/#/characters"));
  await other.locator(".openSheet").click();
  await expect(other.getByRole("status")).toContainText("另一窗口");
  await expect(btn(other, "角色成长")).toHaveCount(0);
  await expect(sheet(other)).toContainText(/传译\s*10/);
  await other.close();
  await p.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
      if (this.name === "versions") {
        IDBObjectStore.prototype.put = put;
        throw new DOMException("Not enough room", "QuotaExceededError");
      }
      return put.apply(this, args);
    };
  });
  await buttons(p, confirm);
  await expect(p.getByRole("alert")).toContainText("未能保存");
  await expect(input(p, "传译")).toHaveValue("1");
  await expect(p.locator(".roleCover")).toHaveCount(0);
  await buttons(p, "重试保存");
  await expect(p.locator(".roleCover")).toContainText("正式版 V2");
  await expect(sheet(p)).toContainText(/传译\s*11/);
  await buttons(p, "版本历史");
  await expect(p.locator(".versionRow")).toHaveCount(2);
});

test("Studio adds growth to a real earlier project, saves and reopens it, simulates a session then resets without changing the trial", async ({
  page: p,
}, info) => {
  await p.goto(url("/#/studio"));
  await p
    .getByLabel("选择工程或 MOD")
    .setInputFiles(file("渡口行记.trpgproject", base));
  await panel(p, "计算与条件");
  await buttons(p, "启用成长");
  const settings = p.locator(".growthSettings");
  await settings.getByLabel("成长点数名称").fill("阅历");
  await settings.getByLabel("每次可用点数").fill("5");
  await settings.getByLabel("传译的累计成长上限").fill("6");
  await settings.getByRole("checkbox", { name: "向导" }).check();
  await settings.getByLabel("向导的成长单价").fill("6");
  await expect(settings.getByRole("alert")).toContainText("单价");
  await settings.getByLabel("向导的成长单价").fill("2");
  await settings.getByLabel("向导的累计成长上限").fill("3");
  await expect(settings.getByRole("alert")).toHaveCount(0);
  await settings.scrollIntoViewIfNeeded();
  await p.screenshot({
    path: "output/studio/growth-settings.png",
    animations: "disabled",
  });
  const saved = info.outputPath("growth.trpgproject");
  await download(p, "备份工程", saved);
  const project = unpackProject(readFileSync(saved));
  expect(project.def.manifest.specVersion).toBe("0.2.24");
  expect(project.def.rules.growth).toEqual(kit.crossing.mod.rules.growth);
  await p.reload();
  await panel(p, "计算与条件");
  await expect(settings.getByLabel("向导的累计成长上限")).toHaveValue("3");
  await buttons(p, "试跑");
  await p.getByRole("textbox", { name: "姓名" }).fill("青屿");
  await buttons(p, "打开子流程 · 行前准备");
  await p.getByRole("textbox", { name: /旅途代号/ }).fill("青鹭");
  await buttons(p, "下一步", "打开子流程 · 沿途交流");
  for (const name of ["海湾语", "河谷语", "沙原语"])
    await p.getByRole("button", { name: new RegExp("^" + name) }).click();
  await buttons(p, "确认并返回", "下一步");
  await p.getByLabel("给传译分配点数").fill("2");
  await p.getByLabel("给向导分配点数").fill("1");
  await buttons(p, "确认并返回", "下一步", "完成试跑", "试算成长");
  await title(p).fill("临时记录");
  await buttons(p, "给传译分配至上限");
  await expect(growth(p)).toContainText(/传译 · 最终值\s*10\s*15/);
  await pic(p, "trial");
  await buttons(p, "试算后导出 PDF");
  await exportSheet(p, "trial", { interpret: "15", guide: "8" });
  await buttons(p, "重置试算");
  await expect(title(p)).toHaveValue("");
  await expect(input(p, "传译")).toHaveValue("0");
  await buttons(p, "结束试算");
  await expect(sheet(p)).toContainText(/传译\s*10/);
  await expect(sheet(p)).toContainText(/向导\s*7/);
});
