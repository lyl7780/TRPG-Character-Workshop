import { test, expect, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { migrationExamples } from "../examples/cases/migration";
import { compile } from "../src/studio/project";
import { packCharacter, unpackCharacter, verifyBackup } from "../src/backup";
import { btn, download, studioServer } from "./studioHelpers";

const url = studioServer();
const open = "预览新版规则";
const make = "创建新版副本";
const press = async (p: Page, ...names: string[]) => {
  for (const name of names) await btn(p, name).click();
};
const file = (name: string, data: Uint8Array) => ({
  name,
  mimeType: "application/zip",
  buffer: Buffer.from(data),
});
const source = (p: Page) =>
  p
    .locator(".openSheet")
    .filter({ hasText: /渡口行记 · v1\.0\.0/ })
    .first();
const copied = (p: Page) =>
  p.locator(".openSheet").filter({ hasText: "新版副本" });
const fits = async (locator: Locator) =>
  expect
    .poll(() => locator.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBeLessThanOrEqual(1);
const shot = async (p: Page, id: string) => {
  await p.mouse.move(1, 1);
  await p.screenshot({
    path: "output/studio/migration-" + id + ".png",
    animations: "disabled",
  });
};
const dialog = (p: Page) => p.getByRole("dialog", { name: open });
const menu = (p: Page) => dialog(p).getByRole("combobox");
const ready = (p: Page) =>
  expect(dialog(p).locator(".migrationStatus")).toContainText("可创建正式副本");
const catalog: Record<string, Uint8Array> = {};
let original: Uint8Array;
test.beforeAll(async () => {
  const kit = await migrationExamples();
  for (const name of ["original", "repair", "blocked", "ready"] as const)
    catalog[name] = (await compile(kit[name])).bytes;
  original = packCharacter(kit.character, true, catalog.original);
});
async function importRole(p: Page, role = original) {
  await p.goto(url("/#/characters"));
  await expect(btn(p, "导入角色")).toBeEnabled();
  await p.getByLabel("角色档文件").setInputFiles(file("青屿.trpgchar", role));
  await press(p, "确认导入副本");
  await expect(p.locator(".openSheet")).toHaveCount(1);
}
async function install(p: Page, which: string) {
  await expect(btn(p, "导入规则包")).toBeEnabled();
  await p
    .getByLabel("规则包文件")
    .setInputFiles(file(which + ".trpgmod", catalog[which]));
  await press(p, "确认安装");
  await expect(p.getByRole("dialog")).toHaveCount(0);
}
async function loaded(p: Page, ...versions: string[]) {
  await importRole(p);
  await press(p, "规则库");
  for (const v of versions) await install(p, v);
  await press(p, "角色仓库");
  await source(p).click();
  await expect(btn(p, open)).toBeVisible();
}
async function dbContents(p: Page) {
  return p.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok, no) => {
      const r = indexedDB.open("tcw-m0");
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
    const names = [
      "drafts",
      "versions",
      "journals",
      "organizer",
      "active",
      "recent",
    ];
    try {
      const tx = db.transaction(names);
      return Object.fromEntries(
        await Promise.all(
          names.map(
            (name) =>
              new Promise<[string, unknown[]]>((ok, no) => {
                const q = tx.objectStore(name).getAll();
                q.onsuccess = () => ok([name, q.result]);
                q.onerror = () => no(q.error);
              }),
          ),
        ),
      );
    } finally {
      db.close();
    }
  });
}

test("A09 compares three installed versions, cancels without writes, then locks an independent V1 with its own PDF and backup", async ({
  page: p,
  browser,
}, info) => {
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await loaded(p, "blocked", "ready", "repair");
  const first = await dbContents(p);
  const card = p.locator(".characterCard");
  await expect(card).toContainText(/传译\s*8/);
  await expect(card).toContainText(/向导\s*5/);
  await press(p, open);
  await ready(p);
  await expect(menu(p).locator("option")).toHaveText([
    /v1.3.0/,
    /v1.2.0/,
    /v1.1.0/,
  ]);
  const changes = dialog(p).locator(".migrationChanges");
  for (const text of [
    /传译 · 基础值\s*6\s*8/,
    /传译 · 最终值\s*8\s*10/,
    /向导 · 最终值\s*5\s*7/,
    /工时 · 剩余\s*0\s*3/,
  ])
    await expect(changes).toContainText(text);
  await expect(dialog(p)).toContainText("重新计算了 2 笔");
  await fits(dialog(p));
  await shot(p, "compare");
  const detail = dialog(p).locator(".migrationQuotes");
  await detail.locator("summary").click();
  await expect(detail).toContainText(
    /第 1 笔.*传译（0 → 2）.*工时 · 扣款\s*4\s*2/,
  );
  await expect(detail).toContainText(
    /第 2 笔.*向导（0 → 1）.*工时 · 扣款\s*2\s*1/,
  );
  await shot(p, "charges");
  await detail.locator("summary").click();
  await p.getByText(/^规则包变化 ·/).click();
  await expect(dialog(p)).toContainText("沿途问路");
  const before = info.outputPath("before.trpgchar");
  await download(p, "备份原角色", before);
  const backup = unpackCharacter(readFileSync(before));
  await verifyBackup(backup, catalog.original);
  expect(backup.draft.snapshot.values.interpret).toBe(8);
  const report = info.outputPath("compare.json");
  await download(p, "下载对照报告", report);
  const receipt = JSON.parse(readFileSync(report, "utf8"));
  expect(receipt).toMatchObject({
    source: { version: "1.0.0" },
    target: { version: "1.3.0" },
    requoted: 2,
    status: "ready",
  });
  expect(receipt.changes).toContainEqual({
    group: "点数池",
    label: "工时 · 剩余",
    before: 0,
    after: 3,
  });
  expect(receipt.quotes[0]).toMatchObject({
    target: "interpret",
    amounts: [{ pool: "hours", kind: "payment", before: 4, after: 2 }],
  });
  expect(receipt).not.toHaveProperty("draft");
  await press(p, "取消");
  await expect(dialog(p)).toHaveCount(0);
  expect(await dbContents(p)).toEqual(first);
  await press(p, open);
  await ready(p);
  await menu(p).selectOption({ index: 1 });
  await expect(dialog(p)).toContainText("原选 3 项");
  await expect(btn(p, make)).toBeDisabled();
  await shot(p, "blocked");
  await menu(p).selectOption({ index: 0 });
  await ready(p);
  await press(p, make);
  await expect(dialog(p)).toHaveCount(0);
  await expect(p.locator(".roleCover")).toContainText("v1.3.0");
  await expect(card).toContainText(/传译\s*10/);
  await expect(card).toContainText(/向导\s*7/);
  await expect(card).toContainText("剩余 3 / 6");
  await expect(btn(p, open)).toHaveCount(0);
  const now = await dbContents(p);
  expect(now.versions).toHaveLength(2);
  expect(now.versions).toContainEqual(first.versions[0]);
  expect(now.journals).toContainEqual(first.journals[0]);
  await p.reload();
  await expect(p.locator(".roleCover")).toContainText("v1.3.0");
  await press(p, "导出可填 PDF");
  const pdf = "output/studio/crossing-migration.pdf";
  const pdfFile = p.waitForEvent("download");
  await download(p, "下载 PDF", pdf);
  expect((await pdfFile).suggestedFilename()).toBe(
    "青屿-渡口行记-v1.3.0-V1.pdf",
  );
  const form = (await PDFDocument.load(readFileSync(pdf))).getForm();
  for (const [id, value] of Object.entries({
    interpret: "10",
    guide: "7",
    hours_paid: "3",
    hours_remaining: "3",
    languages: "海湾语、河谷语、沙原语",
  }))
    expect(form.getTextField(id).getText()).toBe(value);
  await p.keyboard.press("Escape");
  await press(p, "返回工作区", "角色仓库");
  await expect(copied(p)).toContainText("来自规则 v1.0.0 · V1");
  await expect(p.locator(".openSheet")).toHaveCount(2);
  await copied(p)
    .locator("..")
    .getByRole("button", { name: "备份角色" })
    .click();
  const copy = info.outputPath("migrated.trpgchar");
  const copyFile = p.waitForEvent("download");
  await download(p, "完整备份（含规则包）", copy);
  expect((await copyFile).suggestedFilename()).toBe("青屿-v1.3.0-V1.trpgchar");
  const restored = unpackCharacter(readFileSync(copy));
  await verifyBackup(restored, catalog.ready);
  expect(restored.draft.draftId).not.toBe(backup.draft.draftId);
  expect(restored.draft.purchases?.map((p) => p.charges![0].delta)).toEqual([
    2, 1,
  ]);
  expect(restored.history).toBeUndefined();
  await source(p).click();
  await expect(card).toContainText(/传译\s*8/);
  await expect(card).toContainText("剩余 0 / 6");
  const other = await browser.newPage();
  try {
    await importRole(other, readFileSync(copy));
    await other.locator(".openSheet").click();
    await expect(other.locator(".characterCard")).toContainText(/向导\s*7/);
    await expect(other.locator(".roleCover")).toContainText("v1.3.0");
  } finally {
    await other.close();
  }
  expect(errors).toEqual([]);
});

test("At 320px a missing required port starts a separate draft and preserves the original V2 and its history", async ({
  page: p,
}, info) => {
  await loaded(p, "ready", "repair");
  await press(p, "编辑角色", "下一步", "保存为 V2");
  await expect(p.locator(".roleCover")).toContainText("正式版 V2");
  await p.setViewportSize({ width: 320, height: 760 });
  await press(p, open);
  await ready(p);
  const choice = menu(p);
  await choice.selectOption({ index: 1 });
  await expect(dialog(p).locator(".migrationStatus")).toContainText(
    "请完成「目的港」",
  );
  for (const area of [
    p.locator("html"),
    dialog(p),
    dialog(p).locator(".migrationBody"),
  ])
    await fits(area);
  await shot(p, "phone");
  const before = info.outputPath("before-v2.trpgchar");
  await download(p, "备份原角色", before);
  const prior = unpackCharacter(readFileSync(before));
  await verifyBackup(prior, catalog.original);
  expect(prior.history?.ancestors).toHaveLength(1);
  await press(p, "创建待补全副本");
  await expect(p.getByRole("textbox", { name: "姓名" })).toHaveValue("青屿");
  await expect(p.locator(".callEntry")).toContainText(/海湾语.*河谷语.*沙原语/);
  await p.reload();
  await p.getByRole("textbox", { name: "目的港" }).fill("星湾");
  await press(p, "下一步", "保存角色");
  await expect(p.locator(".roleCover")).toContainText("正式版 V1");
  await expect(p.locator(".characterCard")).toContainText("星湾");
  await press(p, "导出可填 PDF");
  const repaired = "output/studio/crossing-repair.pdf";
  await download(p, "下载 PDF", repaired);
  const form = (await PDFDocument.load(readFileSync(repaired))).getForm();
  expect(form.getTextField("port").getText()).toBe("星湾");
  await p.keyboard.press("Escape");
  await press(p, "返回工作区", "角色仓库");
  await expect(copied(p)).toContainText("来自规则 v1.0.0 · V2");
  await source(p).click();
  await expect(p.locator(".roleCover")).toContainText("正式版 V2");
  await press(p, "版本历史");
  await expect(p.locator(".versionRow")).toHaveCount(2);
});

test("A second tab can install or remove a target while the original role stays independent", async ({
  page: p,
  context,
}) => {
  await importRole(p);
  await source(p).click();
  await expect(p.locator(".roleCover")).toContainText("v1.0.0");
  await expect(btn(p, open)).toHaveCount(0);
  const other = await context.newPage();
  await other.goto(url("/#/rules"));
  await install(other, "ready");
  await press(p, open);
  await ready(p);
  await other.getByLabel("搜索规则").fill("1.3.0");
  await press(other, "版本详情", "卸载", "确认卸载");
  await expect(other.getByRole("status")).toContainText("已卸载");
  await press(p, make);
  await expect(dialog(p).getByRole("alert")).toContainText("目标规则包已移除");
  await press(p, "取消");
  await expect(btn(p, open)).toHaveCount(0);
  expect((await dbContents(p)).versions).toHaveLength(1);
  await other.close();
});

test("A competing edit makes the old preview stale for both a source backup and a migration", async ({
  page: p,
  context,
}) => {
  await loaded(p, "ready");
  await press(p, open);
  await ready(p);
  const other = await context.newPage();
  await other.goto(url("/#/characters"));
  await source(other).click();
  await press(other, "编辑角色");
  await expect(other.locator(".draftTitle")).toContainText("编辑 V1");
  const state = await dbContents(p);
  for (const name of ["备份原角色", make]) {
    await press(p, name);
    await expect(dialog(p).getByRole("alert")).toContainText("正在编辑");
    expect(await dbContents(p)).toEqual(state);
  }
  await press(p, "取消");
  await other.close();
});

test("Trash prevents stale copies. Restoring the original permits two distinct user-confirmed copies", async ({
  page: p,
  context,
}) => {
  await loaded(p, "ready");
  await press(p, open);
  await ready(p);
  const other = await context.newPage();
  await other.goto(url("/#/characters"));
  other.once("dialog", (d) => d.accept());
  await press(other, "移入回收站");
  await expect(other.getByRole("status")).toContainText("已移入回收站");
  const trashed = await dbContents(p);
  await press(p, make);
  await expect(dialog(p).getByRole("alert")).toContainText("已移入回收站");
  expect(await dbContents(p)).toEqual(trashed);
  await other.getByRole("button", { name: /^回收站/ }).click();
  await press(other, "还原角色");
  await expect(other.getByRole("status")).toContainText("已还原");
  await other.close();
  await press(p, make);
  await expect(p.locator(".roleCover")).toContainText("v1.3.0");
  await press(p, "编辑角色", "下一步", "保存为 V2");
  await expect(p.locator(".roleCover")).toContainText("正式版 V2");
  await press(p, "返回工作区", "角色仓库");
  await source(p).click();
  await press(p, open, make);
  await expect(p.locator(".roleCover")).toContainText("正式版 V1");
  await press(p, "返回工作区", "角色仓库");
  await expect(copied(p)).toHaveCount(2);
  await expect(copied(p).filter({ hasText: "新版副本 2" })).toHaveCount(1);
  await source(p).click();
  await expect(p.locator(".roleCover")).toContainText("正式版 V1");
  await expect(p.locator(".characterCard")).toContainText(/传译\s*8/);
});

test("An injected organizer quota failure rolls back the entire new identity, then succeeds once on retry", async ({
  page: p,
}) => {
  await loaded(p, "ready");
  await press(p, open);
  await ready(p);
  const first = await dbContents(p);
  await p.evaluate(() => {
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (...args: Parameters<typeof add>) {
      if (this.name === "organizer") {
        IDBObjectStore.prototype.add = add;
        throw new DOMException("Not enough room", "QuotaExceededError");
      }
      return add.apply(this, args);
    };
  });
  await press(p, make);
  await expect(dialog(p).getByRole("alert")).toContainText("无法保存");
  expect(await dbContents(p)).toEqual(first);
  await press(p, make);
  await expect(p.locator(".roleCover")).toContainText("v1.3.0");
  expect((await dbContents(p)).versions).toHaveLength(2);
});
