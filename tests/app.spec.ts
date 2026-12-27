import { test, expect, type Page } from "@playwright/test";
import { studioServer } from "./studioHelpers";
import { mkdirSync, readFileSync } from "node:fs";
import { loadMod } from "../src/loader";
import { packCharacter, unpackCharacter } from "../src/backup";
import { project } from "../src/engine";
import { PDFDocument } from "pdf-lib";
import { complete } from "./scenario";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
const previewURL = studioServer();
test.beforeAll(() => {
  mkdirSync("output/pdf", { recursive: true });
});
function button(p: Page, name: string) {
  return p.getByRole("button", { name });
}
async function start(p: Page) {
  await p.goto("/");
  await button(p, "查看可用规则").click();
  await button(p, "查看并安装").click();
  await button(p, "确认安装").click();
  await button(p, "开始车卡").click();
  await p.getByLabel("姓名").fill("林澈");
  await button(p, "掷骰").click();
}
test("closed tab, branch repair, change identity, commit V1, reload & download", async ({
  page,
  context,
  browser,
}) => {
  console.log("Browser", browser.version());
  await context.addInitScript(() => {
    const random = crypto.getRandomValues.bind(crypto);
    let i = 0;
    Object.defineProperty(crypto, "getRandomValues", {
      value: (a: Uint32Array) => {
        if (a instanceof Uint32Array && a.length === 1) {
          a[0] = [3, 2, 4][i++];
          return a;
        }
        return random(a);
      },
    });
  });
  await page.goto("/");
  await page.getByText("还没有角色。", { exact: false }).waitFor();
  await page
    .locator("img")
    .evaluateAll((imgs) =>
      Promise.all(imgs.map((i) => (i as HTMLImageElement).decode())),
    );
  await page.screenshot({ path: "output/m1-home.png", fullPage: true });
  await start(page);
  await expect(page.getByText("4 + 3 + 5 = 12")).toBeVisible();
  await page.close();
  const p = await context.newPage();
  await p.goto("/");
  await expect(p.getByLabel("姓名")).toHaveValue("林澈");
  await expect(p.getByText("4 + 3 + 5 = 12")).toBeVisible();
  const next = () => button(p, "下一步").click();
  await next();
  await button(p, "观星员").click();
  await next();
  await next();
  await button(p, "返回调整").click();
  for (let i = 0; i < 4; i++) await button(p, "增加观测").click();
  for (let i = 0; i < 2; i++) await button(p, "增加记录").click();
  await expect(button(p, "增加记录")).toBeDisabled();
  await expect(p.getByText("＝ 7", { exact: false })).toBeVisible();
  await p.screenshot({ path: "output/study.png", fullPage: true });
  await button(p, "上一步").click();
  await button(p, "旅人").click();
  await next();
  await expect(p.getByText("＝ 6", { exact: false })).toBeVisible();
  await button(p, "上一步").click();
  await button(p, "观星员").click();
  await next();
  await p.setViewportSize({ width: 390, height: 844 });
  await p.screenshot({ path: "output/narrow.png", fullPage: true });
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await next();
  await button(p, "保存角色").click();
  await expect(button(p, "导出可填 PDF")).toBeVisible();
  await p.reload();
  const download = p.waitForEvent("download");
  await button(p, "导出可填 PDF").click();
  await button(p, "下载 PDF").click();
  await (await download).saveAs("output/pdf/browser.pdf");
  const saved = await p.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const r = indexedDB.open("tcw-m0");
      r.onsuccess = () => resolve(r.result);
    });
    const all = (table: string) =>
      new Promise<unknown[]>((resolve) => {
        const q = db.transaction(table).objectStore(table).getAll();
        q.onsuccess = () => resolve(q.result);
      });
    return { versions: await all("versions"), drafts: await all("drafts") };
  });
  const expected = complete(
    await loadMod(readFileSync("public/starlight.trpgmod")),
  );
  expect(saved.drafts).toHaveLength(0);
  expect(saved.versions).toHaveLength(1);
  expect(saved.versions[0]).toMatchObject({
    rolls: expected.rolls,
    snapshot: expected.snapshot,
    ledger: expected.ledger,
    lock: expected.lock,
  });
  await button(p, "返回工作区").click();
  await expect(button(p, "导入角色")).toBeEnabled();
  await p.getByLabel("规则包文件").setInputFiles({
    name: "bad.trpgmod",
    buffer: Buffer.from("bad"),
    mimeType: "application/zip",
  });
  await expect(p.getByRole("alert")).toBeVisible();
  await button(p, "林澈").click();
  await expect(button(p, "导出可填 PDF")).toBeVisible();
});
test("stale tab cannot overwrite another revision", async ({
  page,
  context,
}) => {
  await start(page);
  await page.getByText("掷骰记录 · 1 次").waitFor();
  const other = await context.newPage();
  await other.goto("/");
  await other.getByLabel("姓名").waitFor();
  await button(page, "下一步").click();
  await button(page, "观星员").waitFor();
  await button(other, "下一步").click();
  await expect(other.getByRole("alert")).toContainText("另一窗口");
});
test("a failed write never displays a new roll or changes the stored revision", async ({
  page,
}) => {
  await page.goto("/");
  await expect(button(page, "导入角色")).toBeEnabled();
  await page.getByLabel("规则包文件").setInputFiles("public/starlight.trpgmod");
  await button(page, "确认安装").click();
  await button(page, "开始车卡").click();
  await page.getByLabel("姓名").waitFor();
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function () {
      IDBObjectStore.prototype.put = put;
      throw new DOMException("Test quota", "QuotaExceededError");
    };
  });
  await button(page, "掷骰").click();
  await expect(page.getByRole("alert")).toContainText("未能保存");
  await expect(page.getByText("掷骰记录 · 0 次")).toBeVisible();
  await expect(page.getByText("草稿 · 0")).toBeVisible();
  const rescue = page.waitForEvent("download");
  await button(page, "导出应急草稿").click();
  const path = await (await rescue).path();
  const files = unzipSync(readFileSync(path));
  expect(JSON.parse(strFromU8(files["character.json"])).rolls).toHaveLength(0);
  await button(page, "重试保存").click();
  await expect(page.getByText("草稿 · 1")).toBeVisible();
  await page.reload();
  await expect(page.getByText("掷骰记录 · 1 次")).toBeVisible();
});
test("Browser Back from a player with unsaved text preserves the emergency draft until a successful retry", async ({
  page,
}) => {
  await page.goto("/#/studio");
  await button(page, "返回工坊").click();
  await expect(button(page, "导入角色")).toBeEnabled();
  await page.getByLabel("规则包文件").setInputFiles("public/starlight.trpgmod");
  await button(page, "确认安装").click();
  await button(page, "开始车卡").click();
  await page.getByLabel("姓名").waitFor();
  const current = page.url();
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function () {
      IDBObjectStore.prototype.put = original;
      throw new DOMException("Test quota", "QuotaExceededError");
    };
  });
  await page.getByLabel("姓名").fill("应急名字");
  await expect(page.getByRole("alert")).toContainText("未能保存");
  const prompts: string[] = [];
  page.on("dialog", (d) => {
    prompts.push(d.message());
    return d.dismiss();
  });
  await page.goBack();
  await expect
    .poll(() => prompts)
    .toEqual([expect.stringContaining("导出应急草稿")]);
  await expect(page).toHaveURL(current);
  await expect(page.getByLabel("姓名")).toHaveValue("应急名字");
  const rescue = page.waitForEvent("download");
  await button(page, "导出应急草稿").click();
  const files = unzipSync(readFileSync(await (await rescue).path()));
  expect(strFromU8(files["character.json"])).toContain("应急名字");
  await button(page, "重试保存").click();
  await expect(page.getByText("草稿 · 1")).toBeVisible();
  await page.goBack();
  await expect(button(page, "新建空白工程")).toBeVisible();
  expect(prompts).toHaveLength(1);
  await page.goto("/");
  await expect(page.getByLabel("姓名")).toHaveValue("应急名字");
});
test("empty library, dice history and phone navigation", async ({ page }) => {
  await page.route("**/catalog.json", (route) => route.fulfill({ json: [] }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await button(page, "工具箱").click();
  const input = page.getByLabel("骰点表达式");
  await input.fill("4d6kh3");
  await button(page, "掷骰").click();
  await expect(page.locator(".faces .drop")).toHaveCount(1);
  const last = await page.locator("output").innerText();
  await input.fill("d6kh4");
  await button(page, "掷骰").click();
  await expect(page.getByRole("alert")).toContainText("保留数量");
  await page.reload();
  await button(page, "工具箱").click();
  await expect(page.locator("output")).toHaveText(last);
  await expect(page.locator(".diceGrid details")).toHaveCount(1);
  await page.screenshot({ path: "output/m1-dice.png" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await button(page, "首页").click();
  await expect(page.getByText("还没有角色。", { exact: false })).toBeVisible();
});
test("a real v1 IndexedDB layout retains the old package and formal character", async ({
  page,
}) => {
  const bytes = readFileSync("public/starlight.trpgmod");
  const old = complete(await loadMod(bytes));
  await page.goto("/catalog.json");
  await page.evaluate(
    async ({ old, base64 }) => {
      await new Promise<void>((resolve, reject) => {
        // Dexie multiplies the declared version by ten in native IndexedDB.
        const req = indexedDB.open("tcw-m0", 10);
        req.onupgradeneeded = () => {
          const db = req.result;
          db.createObjectStore("packages").add(
            Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)),
            old.lock.digest,
          );
          db.createObjectStore("drafts", { keyPath: "draftId" });
          db.createObjectStore("versions", { keyPath: "draftId" }).add(old);
          db.createObjectStore("active").add(old.draftId, "last");
        };
        req.onsuccess = () => {
          req.result.close();
          resolve();
        };
        req.onerror = () => reject(req.error);
      });
    },
    { old, base64: bytes.toString("base64") },
  );
  await page.goto("/");
  await expect(button(page, "导出可填 PDF")).toBeVisible();
  await button(page, "返回工作区").click();
  await expect(button(page, "林澈")).toBeVisible();
  await button(page, "规则库").click();
  await button(page, "版本详情").click();
  await expect(button(page, "卸载")).toBeDisabled();
});
test("install is separate, duplicate conflicts are rejected and new rules never change old roles", async ({
  page,
}) => {
  await start(page);
  await button(page, "下一步").click();
  await button(page, "观星员").click();
  await button(page, "下一步").click();
  await button(page, "增加观测").click();
  await button(page, "返回工作区").click();
  await expect(button(page, "继续车卡")).toBeEnabled();
  await page.screenshot({ path: "output/m1-resume.png", fullPage: true });
  await button(page, "规则库").click();
  const installVersion = async (version: string) => {
    const files = unzipSync(readFileSync("public/starlight.trpgmod"));
    const manifest = JSON.parse(strFromU8(files["manifest.json"]));
    manifest.version = version;
    files["manifest.json"] = strToU8(JSON.stringify(manifest));
    const table = JSON.parse(strFromU8(files["data/index.json"]));
    table.skills[0].base = 10;
    files["data/index.json"] = strToU8(JSON.stringify(table));
    await page.getByLabel("规则包文件").setInputFiles({
      name: "update.trpgmod",
      mimeType: "application/zip",
      buffer: Buffer.from(zipSync(files)),
    });
  };
  await installVersion("1.0.0");
  await expect(page.getByRole("alert")).toContainText("不同内容");
  await button(page, "关闭").click();
  await installVersion("1.1.0");
  await button(page, "确认安装").click();
  await expect(button(page, "开始车卡")).toHaveCount(2);
  await page.screenshot({ path: "output/m1-catalog.png", fullPage: true });
  await button(page, "首页").click();
  await button(page, "继续车卡").click();
  await expect(page.getByText("v1.0.0", { exact: true })).toBeVisible();
  await expect(page.getByText("＝ 4", { exact: false })).toBeVisible();
  await button(page, "返回工作区").click();
  await button(page, "规则库").click();
  await page.getByLabel("搜索规则").fill("1.1.0");
  await button(page, "版本详情").click();
  await button(page, "卸载").click();
  await button(page, "确认卸载").click();
  await expect(page.getByRole("status")).toContainText("已卸载");
  await button(page, "角色仓库").click();
  await expect(page.locator(".person")).toHaveCount(1);
});
test("backup restores into clean profiles and preserves rolls with or without bundled rules", async ({
  page,
  browser,
}, info) => {
  await start(page);
  await page.getByText("掷骰记录 · 1 次").waitFor();
  const original = await page.locator(".roll strong").last().innerText();
  await button(page, "返回工作区").click();
  await button(page, "角色仓库").click();
  for (const full of [true, false]) {
    await button(page, "备份角色").click();
    const download = page.waitForEvent("download");
    await button(page, full ? "完整备份" : "快照备份").click();
    const file = info.outputPath(full ? "full.trpgchar" : "snapshot.trpgchar");
    await (await download).saveAs(file);
    const fresh = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    await fresh.goto(previewURL());
    await button(fresh, "导入角色").waitFor();
    await expect(button(fresh, "导入角色")).toBeEnabled();
    await fresh.getByLabel("角色档文件").setInputFiles(file);
    await button(fresh, "确认导入副本").click();
    await button(fresh, "林澈").click();
    if (!full) {
      await expect(fresh.getByText("只读快照")).toBeVisible();
      await button(fresh, "前往规则库").click();
      await button(fresh, "查看并安装").click();
      await button(fresh, "确认安装").click();
      await button(fresh, "角色仓库").click();
      await button(fresh, "林澈").click();
    }
    await expect(fresh.locator(".roll strong").last()).toHaveText(original);
    await expect(fresh.getByText("掷骰记录 · 1 次")).toBeVisible();
    await button(fresh, "返回工作区").click();
    await expect(button(fresh, "继续车卡")).toBeEnabled();
    expect(
      await fresh.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(390);
    await fresh.screenshot({ path: "output/m1-phone.png" });
    await fresh.close();
  }
});
async function openFixture(page: Page, story = "") {
  const bytes = readFileSync("public/starlight.trpgmod");
  const mod = await loadMod(bytes);
  const role = complete(mod);
  if (story) {
    role.inputs.story = story;
    role.snapshot = project(mod, role);
  }
  await page.goto("/");
  await expect(button(page, "导入角色")).toBeEnabled();
  await page.getByLabel("角色档文件").setInputFiles({
    name: "lin.trpgchar",
    mimeType: "application/zip",
    buffer: Buffer.from(packCharacter(role, true, bytes)),
  });
  await button(page, "确认导入副本").click();
  await button(page, "林澈").click();
  await expect(button(page, "编辑角色")).toBeVisible();
}
test("SAVE-01 edited V2 and restored V3 preserve V1 rolls, source breakdown and backup history", async ({
  page,
  browser,
}) => {
  await openFixture(page);
  await expect(page.locator(".breakdown")).toContainText("观星员");
  await expect(page.locator(".breakdown dd")).toHaveText([
    "2",
    "+1",
    "+4",
    "7",
  ]);
  await page.screenshot({ path: "output/m1-overview.png", fullPage: true });
  await page.getByRole("button", { name: /^记录/ }).click();
  await expect(page.locator(".breakdown dd")).toHaveText(["1", "+2", "3"]);
  await button(page, "编辑角色").click();
  await expect(page.getByText("4 + 3 + 5 = 12")).toBeVisible();
  await page.getByLabel("背景").fill("在山顶记录星光。");
  await button(page, "下一步").click();
  await button(page, "下一步").click();
  await button(page, "减少记录").click();
  await button(page, "增加观测").click();
  await button(page, "下一步").click();
  await expect(page.locator(".diff")).toContainText("观测 · 最终值");
  await page.reload();
  await button(page, "保存为 V2").click();
  await expect(page.locator(".breakdown dd").last()).toHaveText("8");
  await page.reload();
  await expect(page.getByText("正式版 V2")).toBeVisible();
  const pdf = page.waitForEvent("download");
  await button(page, "导出可填 PDF").click();
  await button(page, "下载 PDF").click();
  expect((await pdf).suggestedFilename()).toMatch(/-V2.pdf$/);
  await button(page, "版本历史").click();
  await expect(page.locator(".versionRow")).toHaveCount(2);
  await page.screenshot({ path: "output/m1-history.png", fullPage: true });
  page.once("dialog", (d) => d.accept());
  await button(page, "恢复为 V3").click();
  await expect(page.getByText("正式版 V3")).toBeVisible();
  await expect(page.locator(".breakdown dd").last()).toHaveText("7");
  await button(page, "版本历史").click();
  await expect(page.locator(".versionRow")).toHaveCount(3);
  await button(page, "返回工作区").click();
  await button(page, "角色仓库").click();
  await button(page, "备份角色").click();
  const file = page.waitForEvent("download");
  await button(page, "完整备份").click();
  const path = "output/lin-v3.trpgchar";
  await (await file).saveAs(path);
  const archive = unpackCharacter(readFileSync(path));
  const states = [
    ...archive.history!.ancestors.map((r) => r.draft),
    archive.draft,
  ];
  expect(states.map((d) => d.snapshot.skills[0].total)).toEqual([7, 8, 7]);
  expect(
    states.every((d) => d.rolls.length === 1 && d.rolls[0].total === 12),
  ).toBe(true);
  const fresh = await browser.newPage({
    viewport: { width: 390, height: 844 },
  });
  await fresh.goto(previewURL());
  await expect(button(fresh, "导入角色")).toBeEnabled();
  await fresh.getByLabel("角色档文件").setInputFiles(path);
  await button(fresh, "确认导入副本").click();
  await button(fresh, "林澈").click();
  await expect(fresh.getByText("正式版 V3")).toBeVisible();
  await fresh.screenshot({
    path: "output/m1-character-phone.png",
    fullPage: true,
  });
  await button(fresh, "版本历史").click();
  await expect(fresh.locator(".versionRow")).toHaveCount(3);
  await expect(fresh.locator(".historyGrid")).toContainText("在山顶记录星光。");
  expect(await fresh.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await fresh.close();
});
test("a sole editor can discard changes after refresh, other tabs cannot overwrite", async ({
  page,
  context,
}) => {
  await openFixture(page);
  const stale = await context.newPage();
  await stale.goto("/");
  await expect(button(stale, "编辑角色")).toBeVisible();
  await button(page, "编辑角色").click();
  await page.getByLabel("姓名").fill("苏遥");
  await expect(page.getByText("已保存到本机")).toBeVisible();
  await button(stale, "编辑角色").click();
  await expect(stale.getByRole("alert")).toContainText("另一窗口");
  await stale.reload();
  await expect(stale.getByRole("status")).toContainText("另一窗口正在编辑");
  await expect(stale.getByRole("heading", { name: "林澈" })).toBeVisible();
  await expect(button(stale, "编辑角色")).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel("姓名")).toHaveValue("苏遥");
  page.once("dialog", (d) => d.accept());
  await button(page, "取消编辑").click();
  await expect(page.getByRole("heading", { name: "林澈" })).toBeVisible();
  await button(page, "版本历史").click();
  await expect(page.locator(".versionRow")).toHaveCount(1);
});
test("warehouse copy, favorite, archive and trash are independent and reversible", async ({
  page,
}) => {
  await openFixture(page);
  await button(page, "返回工作区").click();
  await button(page, "角色仓库").click();
  await button(page, "收藏角色").click();
  await button(page, "复制角色").click();
  await expect(page.locator(".person")).toHaveCount(2);
  await button(page, "我的收藏").click();
  await expect(page.locator(".person")).toHaveCount(1);
  await button(page, "归档角色").click();
  await button(page, "已归档").click();
  await expect(button(page, "林澈")).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await button(page, "移入回收站").click();
  await page.getByRole("button", { name: /^回收站/ }).click();
  await button(page, "还原角色").click();
  await button(page, "全部角色").click();
  await expect(page.locator(".person")).toHaveCount(2);
  await button(page, "复制角色").first().click();
  await expect(page.locator(".person")).toHaveCount(3);
  await button(page, "别名与标签").first().click();
  await page.getByLabel("本机别名", { exact: true }).fill("星灯调查组");
  await page.getByLabel("标签", { exact: true }).fill("周五团，调查员，周五团");
  await button(page, "保存标记").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("已保存本机别名");
  await page.getByLabel("搜索角色").fill("周五团");
  await expect(page.getByLabel("搜索角色")).toHaveValue("周五团");
  await expect(page.locator(".person")).toHaveCount(1);
  await expect(page.locator(".person")).toContainText("星灯调查组");
  await expect(page.locator(".person")).toContainText("周五团 · 调查员");
  await page.getByLabel("搜索角色").fill("");
  await page
    .locator("img")
    .evaluateAll((images) =>
      Promise.all(images.map((i) => (i as HTMLImageElement).decode())),
    );
  await page.screenshot({ path: "output/m1-warehouse.png", fullPage: true });
  await button(page, "列表视图").click();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await expect(page.locator(".compact .person")).toHaveCount(3);
  await button(page, "星灯调查组").click();
  await expect(page.getByRole("heading", { name: "林澈" })).toBeVisible();
});
test("history writes roll back if the formal head cannot be replaced", async ({
  page,
}) => {
  await openFixture(page);
  await button(page, "编辑角色").click();
  await page.getByLabel("姓名").fill("苏遥");
  for (let i = 0; i < 3; i++) await button(page, "下一步").click();
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === "versions") {
        IDBObjectStore.prototype.put = put;
        throw new DOMException("Test quota", "QuotaExceededError");
      }
      return put.call(this, value, key);
    };
  });
  await button(page, "保存为 V2").click();
  await expect(page.getByRole("alert")).toContainText("未能保存");
  await page.reload();
  await expect(button(page, "保存为 V2")).toBeVisible();
  await button(page, "保存为 V2").click();
  await expect(page.getByRole("heading", { name: "苏遥" })).toBeVisible();
  await button(page, "版本历史").click();
  await expect(page.locator(".versionRow")).toHaveCount(2);
  await expect(page.locator(".historyGrid")).toContainText("林澈");
});
test("W04 preview, field location, failed resource retry and sharing without private text", async ({
  page,
}) => {
  const marker = "私密备注 TCW772";
  await openFixture(page, marker);
  await page.route("**/form.ttf", (r) => r.abort(), { times: 1 });
  await button(page, "导出可填 PDF").click();
  const download = button(page, "下载 PDF");
  await expect(download).toBeDisabled();
  await expect(page.getByRole("alert")).toContainText("字体");
  await button(page, "重新生成").click();
  await expect(download).toBeEnabled({ timeout: 10000 });
  await expect(page.locator(".pdfSheet canvas")).toBeVisible();
  await expect(page.getByLabel("导出姓名")).toBeHidden();
  await button(page, "导出选项").click();
  await button(page, "放大").click();
  await expect(button(page, "重置缩放")).toHaveText("125%");
  await button(page, "定位背景").click();
  await expect(page.locator(".pdfMark")).toBeInViewport();
  await button(page, "分享预设").click();
  await expect(download).toBeDisabled();
  await expect(page.getByRole("dialog")).not.toContainText(marker);
  await expect(page.getByLabel("导出姓名")).not.toBeChecked();
  await expect(download).toBeEnabled();
  await button(page, "重置缩放").click();
  await page.screenshot({ path: "output/m1-pdf-share.png" });
  const saved = page.waitForEvent("download");
  await download.click();
  const file = await saved;
  expect(file.suggestedFilename()).toBe("角色卡-分享-V1.pdf");
  await file.saveAs("output/pdf/share.pdf");
  const form = (
    await PDFDocument.load(readFileSync("output/pdf/share.pdf"))
  ).getForm();
  for (const key of ["Hero.Name", "Hero.Story"])
    expect(form.getTextField(key).getText() ?? "").toBe("");
  expect(form.getTextField("Skill.Note").getText()).toBe("3");
  expect(form.getCheckBox("Hero.Observer").isChecked()).toBe(true);
  await button(page, "角色资料").click();
  await expect(
    page.locator(".characterPage dd").filter({ hasText: marker }),
  ).toBeVisible();
});

test("W04 loads the extended font on demand, retries and switches when text is excluded", async ({
  page,
}) => {
  const story = "南湾 · 木栈桥尽头的蓝色信箱";
  const name = "蘇瀾·Éva";
  const requests: string[] = [];
  page.on("request", (req) => {
    const url = new URL(req.url());
    if (url.pathname.endsWith(".ttf")) requests.push(url.pathname + url.search);
  });
  await openFixture(page, story);
  expect(requests).toEqual([]);
  await button(page, "导出可填 PDF").click();
  const download = button(page, "下载 PDF");
  await expect(download).toBeEnabled({ timeout: 12000 });
  expect(requests).toEqual(["/form.ttf"]);
  await button(page, "导出选项").click();
  await button(page, "调整姓名").click();
  await page.route("**/form-wide.ttf", (route) => route.abort(), { times: 1 });
  await page.getByLabel("本次导出姓名").fill(name);
  await expect(download).toBeDisabled();
  await expect(page.getByRole("alert")).toContainText("无法加载扩展字库");
  await button(page, "重新生成").click();
  await expect(download).toBeEnabled({ timeout: 15000 });
  await expect(page.locator(".pdfBottom")).toContainText("扩展字库");
  await button(page, "分享预设").click();
  await expect(download).toBeDisabled();
  await expect(page.getByRole("dialog")).not.toContainText(name);
  await expect(download).toBeEnabled();
  await expect(page.locator(".pdfBottom")).not.toContainText("扩展字库");
  await button(page, "全部字段").click();
  await expect(download).toBeEnabled({ timeout: 15000 });
  await expect(page.locator(".pdfBottom")).toContainText("扩展字库");
  expect(requests).toEqual(["/form.ttf", "/form-wide.ttf", "/form-wide.ttf"]);
  const saved = page.waitForEvent("download");
  await download.click();
  const file = await saved;
  expect(file.suggestedFilename()).toBe(name + "-星灯档案-V1.pdf");
  await file.saveAs("output/pdf/wide.pdf");
  const form = (
    await PDFDocument.load(readFileSync("output/pdf/wide.pdf"))
  ).getForm();
  expect(form.getTextField("Hero.Name").getText()).toBe(name);
  expect(form.getTextField("Hero.Story").getText()).toBe(story);
  await button(page, "编辑角色").click();
  await expect(page.getByLabel("姓名")).toHaveValue("林澈");
});

test("W04 missing glyphs and overflow can be corrected on a copy without changing V1", async ({
  page,
}) => {
  await openFixture(page, "月亮🌕");
  await button(page, "导出可填 PDF").click();
  const download = button(page, "下载 PDF");
  await expect(page.getByRole("alert")).toContainText("字体缺字");
  await expect(download).toBeDisabled();
  await button(page, "导出选项").click();
  await button(page, "调整背景").click();
  const value = page.getByLabel("本次导出背景");
  await value.fill("天文台\n".repeat(9));
  await expect(page.getByRole("alert")).toContainText("文字溢出");
  await expect(download).toBeDisabled();
  await button(page, "恢复原文").click();
  await expect(value).toHaveValue("月亮🌕");
  await value.fill("在山顶记录星光。");
  await button(page, "调整背景").click();
  await expect(download).toBeEnabled();
  await page.screenshot({ path: "output/m1-pdf.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "output/m1-pdf-mobile.png" });
  expect(
    await page
      .getByRole("dialog")
      .evaluate((d) => d.scrollWidth <= d.clientWidth),
  ).toBe(true);
  const saved = page.waitForEvent("download");
  await download.click();
  await (await saved).saveAs("output/pdf/adjusted.pdf");
  const form = (
    await PDFDocument.load(readFileSync("output/pdf/adjusted.pdf"))
  ).getForm();
  expect(form.getTextField("Hero.Story").getText()).toBe("在山顶记录星光。");
  await page.reload();
  await button(page, "角色资料").click();
  await expect(
    page.locator(".characterPage dd").filter({ hasText: "月亮🌕" }),
  ).toBeVisible();
  await button(page, "版本历史").click();
  await expect(page.locator(".versionRow")).toHaveCount(1);
  await button(page, "导出可填 PDF").click();
  await expect(page.getByRole("alert")).toContainText("字体缺字");
  await button(page, "导出选项").click();
  await button(page, "分享预设").click();
  await expect(download).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
test("Edit jumps persist across reload, cannot skip mandatory checks, exports use the displayed role name", async ({
  page: p,
}) => {
  await openFixture(p);
  await button(p, "编辑角色").click();
  const step = (name: string) =>
    p
      .getByRole("navigation", { name: "跳转到编辑步骤" })
      .getByRole("button", { name });
  await p.setViewportSize({ width: 375, height: 812 });
  await step("分配研习点").click();
  await expect(step("核对角色")).toBeInViewport();
  await p.setViewportSize({ width: 1280, height: 900 });
  await button(p, "减少记录").click();
  await expect(button(p, "增加观测")).toBeEnabled();
  await p.reload();
  await expect(button(p, "增加观测")).toBeEnabled();
  await step("核对角色").click();
  await button(p, "保存为 V2").click();
  await expect(p.getByRole("alert")).toContainText("剩余");
  await step("分配研习点").click();
  await button(p, "增加观测").click();
  await p.screenshot({ path: "output/studio/jump.png", fullPage: true });
  await step("基本资料").click();
  await expect(p.getByText("4 + 3 + 5 = 12")).toBeVisible();
  await p.getByLabel("姓名").fill("林澈/星");
  await step("核对角色").click();
  await button(p, "保存为 V2").click();
  await expect(p.locator(".breakdown dd").last()).toHaveText("8");
  await button(p, "导出可填 PDF").click();
  await expect(button(p, "下载 PDF")).toBeEnabled();
  await expect(p.getByRole("checkbox")).toHaveCount(0);
  await expect(p.locator(".pdfBadge")).toHaveText("林澈_星-星灯档案-V2.pdf");
  await p.screenshot({ path: "output/studio/compact.png" });
  await p.setViewportSize({ width: 375, height: 812 });
  await p.screenshot({ path: "output/studio/compact-mobile.png" });
  await button(p, "导出选项").click();
  await expect(button(p, "收起选项")).toBeInViewport();
  await button(p, "调整姓名").click();
  await p.getByLabel("本次导出姓名").fill("苏遥");
  await button(p, "收起选项").click();
  await expect(p.getByRole("checkbox")).toHaveCount(0);
  const file = p.waitForEvent("download");
  await button(p, "下载 PDF").click();
  expect((await file).suggestedFilename()).toBe("苏遥-星灯档案-V2.pdf");
  await p.reload();
  await expect(p.getByRole("heading", { name: "林澈/星" })).toBeVisible();
});
