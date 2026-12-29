import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { checkDescriptionUpdate } from "./practicePage";
import {
  btn,
  panel,
  studioServer,
  openStarter,
  download,
} from "./studioHelpers";
import { packProject } from "../src/studio/project";
import { starterProject, starters } from "../src/studio/start";

studioServer();
const dialog = (p: Page) => p.getByRole("dialog");
const review = (p: Page) => btn(p, "安装到本机").click();
async function setup(p: Page) {
  await openStarter(p, "联动选择");
  await panel(p, "工程信息");
  await p.getByLabel("许可").fill("Apache-2.0");
  await expect(btn(p, "安装到本机")).toBeEnabled();
  return p.url();
}
async function confirm(p: Page) {
  await btn(p, "确认安装").click();
  await expect(dialog(p)).toHaveAccessibleName("已安装到本机");
}
async function counts(p: Page) {
  return p.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("tcw-m0");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const counts = await Promise.all(
      ["packages", "catalog", "drafts", "versions"].map(
        (name) =>
          new Promise<number>((resolve, reject) => {
            const req = db.transaction(name).objectStore(name).count();
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
          }),
      ),
    );
    db.close();
    return counts;
  });
}

test("A finished trial can open and cancel the install dialog and then start a real draft with no test inputs or fixed dice", async ({
  page: p,
}) => {
  await openStarter(p, "联合购点");
  const click = (name: string) => btn(p, name).click();
  await click("试跑");
  await p.getByLabel("试跑骰点").selectOption("fixed");
  await p.getByLabel("待用骰面").fill("2 5");
  await p.getByLabel("角色名", { exact: true }).fill("仅供试跑");
  await click("一键掷骰");
  await click("下一步");
  await click("给修补分配至上限");
  await click("下一步");
  await click("完成试跑");
  await p.setViewportSize({ width: 320, height: 800 });
  const card = p.locator(".characterCard");
  await expect(card).toContainText("仅供试跑");
  await review(p);
  await click("取消");
  await expect(card).toContainText("仅供试跑");
  await review(p);
  await confirm(p);
  await click("返回试跑");
  await expect(card).toContainText("仅供试跑");
  expect(await counts(p)).toEqual([1, 1, 0, 0]);
  await review(p);
  await click("开始车卡");
  await expect(
    p.getByRole("textbox", { name: "角色名", exact: true }),
  ).toHaveValue("");
  await expect(btn(p, "一键掷骰")).toBeEnabled();
  await expect(p.getByLabel("试跑骰点")).toHaveCount(0);
  expect(await counts(p)).toEqual([1, 1, 1, 0]);
});

test("Install from Studio without downloads, keep old finished cards and let the author launch a separate new draft", async ({
  page: p,
}) => {
  let downloads = 0;
  p.on("download", () => downloads++);
  const click = (name: string) => btn(p, name).click();
  const editor = await setup(p);
  await review(p);
  await expect(dialog(p)).toContainText("15 条可用记录");
  await click("取消");
  expect(await counts(p)).toEqual([0, 0, 0, 0]);
  await review(p);
  await confirm(p);
  expect(await counts(p)).toEqual([1, 1, 0, 0]);
  await click("继续编辑");
  await review(p);
  await expect(dialog(p)).toContainText("已安装相同内容");
  await expect(btn(p, "确认安装")).toHaveCount(0);
  await click("开始车卡");
  await p.getByLabel("角色名", { exact: true }).fill("晴川");
  const select = (item: string) =>
    p
      .locator("button.option")
      .filter({ hasText: new RegExp("^" + item) })
      .click();
  for (const name of ["攀登", "照明"]) await select(name);
  await click("下一步");
  for (const name of ["绳索", "岩钉", "风灯"]) await select(name);
  await click("下一步");
  await click("保存角色");
  const card = p.locator(".characterPage");
  await expect(card).toContainText("规则 v1.0.0");
  await expect(card).toContainText("绳索、岩钉、风灯");
  const original = await card.innerText();
  await p.goto(editor);
  await panel(p, "工程信息");
  await p.getByLabel("规则包简介").fill("本版新增行装说明");
  await click("导出 MOD");
  await expect(p.getByRole("status")).toContainText("本机规则库");
  await review(p);
  await expect(dialog(p).getByRole("alert")).toContainText("本机规则库");
  await expect(dialog(p)).toContainText("已有 1 个角色或草稿");
  await expect(dialog(p).locator(".releaseRows")).toContainText("规则包简介");
  await expect(btn(p, "确认安装")).toHaveCount(0);
  await click("改用 v1.0.1");
  await expect(p.getByLabel("版本号")).toHaveValue("1.0.1");
  await expect(dialog(p)).toHaveCount(0);
  expect(await counts(p)).toEqual([1, 1, 0, 1]);
  await review(p);
  await expect(dialog(p).locator(".releaseTotals")).toContainText("调整 1");
  await confirm(p);
  await click("打开规则库");
  await expect(btn(p, "开始车卡")).toHaveCount(2);
  await click("角色仓库");
  await p.getByRole("button", { name: /晴川.*v1\.0\.0/ }).click();
  await expect(card).toContainText("规则 v1.0.0");
  await checkDescriptionUpdate(p, original);
  await p.goto(editor);
  await review(p);
  const compare = dialog(p).getByLabel("对比本机版本");
  await expect(compare.locator("option:checked")).toContainText("1.0.0");
  await compare.selectOption({ index: 0 });
  await expect(dialog(p)).toContainText("规则包内容完全相同");
  await click("开始车卡");
  await expect(p.getByLabel("角色名", { exact: true })).toHaveValue("");
  await expect(p.locator("body")).toContainText("v1.0.1");
  await p.reload();
  await expect(p.getByLabel("角色名", { exact: true })).toHaveValue("");
  await expect(p.locator("body")).toContainText("v1.0.1");
  expect(await counts(p)).toEqual([2, 2, 1, 1]);
  expect(downloads).toBe(0);
});

test("Installation rechecks both project revisions and occupied versions on confirmation across tabs", async ({
  page: p,
}, info) => {
  const url = await setup(p);
  const other = await p.context().newPage();
  await review(p);
  await other.goto(url);
  await panel(other, "工程信息");
  await other.getByLabel("规则包简介").fill("来自另一窗口的更新");
  await expect(btn(other, "安装到本机")).toBeEnabled();
  await btn(p, "确认安装").click();
  await expect(dialog(p).getByRole("alert")).toContainText(
    "其他窗口已更新工程",
  );
  expect(await counts(p)).toEqual([0, 0, 0, 0]);
  await btn(p, "取消").click();
  await p.reload();
  const file = info.outputPath("copy.trpgproject");
  await download(other, "备份工程", file);
  await btn(other, "返回工程列表").click();
  await other.getByLabel("选择工程或 MOD").setInputFiles(file);
  await panel(other, "工程信息");
  await other.getByLabel("规则包简介").fill("独立修改的副本");
  await review(p);
  await review(other);
  await confirm(other);
  await btn(p, "确认安装").click();
  await expect(dialog(p).getByRole("alert")).toContainText("本机规则库");
  await expect(dialog(p).locator(".releaseRows")).toContainText(
    "独立修改的副本",
  );
  await expect(btn(p, "改用 v1.0.1")).toBeEnabled();
  expect(await counts(p)).toEqual([1, 1, 0, 0]);
  await other.close();
});

test("A failed storage write leaves neither a package nor an export reservation and a missing package can be repaired", async ({
  page: p,
}) => {
  await setup(p);
  await review(p);
  await p.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === "catalog") {
        IDBObjectStore.prototype.put = put;
        throw new DOMException("No room", "QuotaExceededError");
      }
      return put.call(this, value, key);
    };
  });
  await btn(p, "确认安装").click();
  await expect(dialog(p).getByRole("alert")).toContainText("存储空间不足");
  expect(await counts(p)).toEqual([0, 0, 0, 0]);
  await btn(p, "取消").click();
  await p.getByLabel("规则包简介").fill("恢复后仍可修改本版");
  await review(p);
  await confirm(p);
  await p.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open("tcw-m0");
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction("packages", "readwrite");
          tx.objectStore("packages").clear();
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => reject(tx.error);
        };
      }),
  );
  await btn(p, "开始车卡").click();
  await expect(dialog(p)).toContainText("规则包无法读取");
  await expect(dialog(p).getByRole("alert")).toContainText("重新安装");
  expect(await counts(p)).toEqual([0, 1, 0, 0]);
  await btn(p, "重新安装").click();
  await expect(btn(p, "开始车卡")).toBeEnabled();
  expect(await counts(p)).toEqual([1, 1, 0, 0]);
  await btn(p, "开始车卡").click();
  await expect(p.getByLabel("角色名", { exact: true })).toBeVisible();
});

test("File exports reserve patch numbers, installed packages can be downloaded exactly, and an invalid project stays blocked", async ({
  page: p,
}, info) => {
  await setup(p);
  const file = info.outputPath("first.trpgmod");
  await download(p, "导出 MOD", file);
  await review(p);
  await expect(dialog(p)).toContainText("相同内容的 MOD 导出记录");
  await confirm(p);
  await btn(p, "继续编辑").click();
  const same = info.outputPath("same.trpgmod");
  await download(p, "导出 MOD", same);
  expect(readFileSync(same).equals(readFileSync(file))).toBe(true);
  await btn(p, "递增版本").click();
  await download(p, "导出 MOD", info.outputPath("second.trpgmod"));
  await p.getByLabel("规则包名称").fill("");
  await expect(btn(p, "安装到本机")).toBeDisabled();
  await p.getByLabel("规则包名称").fill("修改后的副本");
  await review(p);
  await expect(dialog(p).getByRole("alert")).toContainText("导出记录");
  await expect(btn(p, "改用 v1.0.2")).toBeEnabled();
  await p.keyboard.press("Escape");
  await p.getByLabel("版本号").fill("1.0.0");
  await review(p);
  await expect(dialog(p).getByRole("alert")).toContainText("规则库和导出记录");
  await btn(p, "改用 v1.0.2").click();
  await expect(p.getByLabel("版本号")).toHaveValue("1.0.2");
  await btn(p, "撤销").click();
  await expect(p.getByLabel("版本号")).toHaveValue("1.0.0");
  expect(await counts(p)).toEqual([1, 1, 0, 0]);
});

test("Large changes can be searched and paged without overflowing the Studio header or a phone viewport", async ({
  page: p,
}) => {
  await p.goto("/#/studio");
  const project = starterProject(starters.find((s) => s.name === "联动选择")!);
  project.def.manifest.name = "山行与花草图鉴".repeat(10);
  const add = async () =>
    p.getByLabel("选择工程或 MOD").setInputFiles({
      name: "sample.trpgproject",
      mimeType: "application/octet-stream",
      buffer: Buffer.from(packProject(project)),
    });
  await add();
  await review(p);
  await confirm(p);
  await btn(p, "继续编辑").click();
  await btn(p, "返回工程列表").click();
  project.def.manifest.version = "1.0.1";
  for (let i = 1; i <= 56; i++)
    project.def.tables.collections![2].rows.push({
      id: "herb" + i,
      name: "新植物" + i,
      description: "",
      base: 0,
    });
  await add();
  await expect(btn(p, "安装到本机")).toBeEnabled();
  for (const width of [
    1366, 1121, 986, 900, 780, 721, 720, 540, 456, 375, 320,
  ]) {
    await p.setViewportSize({ width, height: 740 });
    const top = p.locator(".studioTop");
    expect(
      await top.evaluate((n) => n.scrollWidth - n.clientWidth),
      String(width),
    ).toBeLessThanOrEqual(1);
    await expect(btn(p, "安装到本机")).toBeInViewport();
    await expect(btn(p, "导出 MOD")).toBeInViewport();
    if (width > 720) expect((await top.boundingBox())!.height).toBeLessThan(75);
  }
  await review(p);
  const rows = dialog(p).locator(".releaseRows li");
  await expect(dialog(p).locator(".releaseTotals")).toContainText("新增 56");
  await expect(rows).toHaveCount(40);
  await dialog(p)
    .getByRole("button", { name: /显示更多/ })
    .click();
  await expect(rows).toHaveCount(56);
  await dialog(p).getByLabel("筛选版本变化").fill("新植物52");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("旅途能力 · 新植物52");
  for (const node of [dialog(p), dialog(p).locator(".rollSetBody")])
    expect(
      await node.evaluate((n) => n.scrollWidth - n.clientWidth),
    ).toBeLessThanOrEqual(1);
  await expect(btn(p, "确认安装")).toBeInViewport();
  await confirm(p);
  for (const name of ["继续编辑", "打开规则库", "开始车卡"])
    await expect(btn(p, name)).toBeInViewport();
});
