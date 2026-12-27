import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";
import { btn, studioServer, openStarter, panel } from "./studioHelpers";
import { unpackCases } from "../src/studio/caseArchive";
import { unpackProject } from "../src/studio/project";

const url = studioServer();
async function click(p: Page, ...names: string[]) {
  for (const name of names) await btn(p, name).click();
}
async function edit(p: Page) {
  await openStarter(p, "基础资料页");
  await click(p, "试跑");
  await p.getByLabel("角色名", { exact: true }).fill("虚构姓名甲");
  await click(p, "试跑案例");
  await expect(btn(p, "导入案例")).toBeEnabled();
}
async function save(p: Page, name = "第一条草稿") {
  await p.getByLabel("案例名称", { exact: true }).fill(name);
  await click(p, "保存为案例");
  await expect(p.locator(".caseList")).toContainText(name);
}
async function library(p: Page) {
  const other = await p.context().newPage();
  await other.goto(url("/#/studio"));
  await expect(other.locator(".projectOpen")).toHaveCount(1);
  return other;
}
async function file(p: Page, name: string) {
  const [download] = await Promise.all([
    p.waitForEvent("download"),
    click(p, name),
  ]);
  const bytes = readFileSync(await download.path());
  return { name: download.suggestedFilename(), bytes };
}
test("A stale library cannot delete new or renamed cases, and the refreshed copy can be backed up without opening Studio", async ({
  page: p,
}) => {
  await edit(p);
  const other = await library(p);
  await save(p);
  const prompts: string[] = [];
  other.on("dialog", async (d) => {
    prompts.push(d.message());
    await d.dismiss();
  });
  await click(other, "删除工程");
  await expect(other.getByRole("alert")).toContainText(
    "试跑案例已在其他窗口更新",
  );
  await expect(btn(other, "导出案例")).toContainText("1 条案例");
  expect(prompts).toEqual([]);
  await click(p, "重命名案例");
  await p.getByLabel("修改案例名称").fill("改过名字");
  await click(p, "保存名称");
  await expect(p.locator(".caseList")).toContainText("改过名字");
  await click(other, "删除工程");
  await expect(btn(other, "删除工程")).toBeEnabled();
  await expect(other.getByRole("alert")).toContainText(
    "试跑案例已在其他窗口更新",
  );
  expect(prompts).toEqual([]);
  await other.setViewportSize({ width: 320, height: 750 });
  await expect
    .poll(() => other.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(320);
  await other.screenshot({
    path: "output/studio/author-library-narrow.png",
    fullPage: true,
  });
  const exported = await file(other, "导出案例");
  expect(exported.name).toMatch(/试跑案例\.trpgtests$/);
  const data = JSON.parse(
    Buffer.from(unzipSync(exported.bytes)["trials.json"]).toString("utf8"),
  );
  const items = unpackCases(exported.bytes, data.modId);
  expect(items.map((x) => x.name)).toEqual(["改过名字"]);
  expect(JSON.stringify(items[0].recording)).toContain("虚构姓名甲");
  await expect(other.getByRole("status")).toContainText("含试填内容");
  await click(other, "删除工程");
  await expect(btn(other, "删除工程")).toBeEnabled();
  expect(prompts).toHaveLength(1);
  expect(prompts[0]).toContain("1 条试跑案例");
  await expect(other.locator(".projectOpen")).toHaveCount(1);
});

test("A case update while confirming deletion aborts the write and retains both routes", async ({
  page: p,
}) => {
  await edit(p);
  await save(p);
  const other = await library(p);
  const dialog = other.waitForEvent("dialog");
  const pending = click(other, "删除工程");
  const prompt = await dialog;
  try {
    expect(prompt.message()).toContain("1 条试跑案例");
    await save(p, "保留第二条");
  } finally {
    await prompt.accept();
  }
  await pending;
  await expect(other.getByRole("alert")).toContainText("本次操作已停止");
  await expect(btn(other, "导出案例")).toContainText("2 条案例");
  await other.reload();
  await expect(btn(other, "导出案例")).toContainText("2 条案例");
  await other.locator(".projectOpen").click();
  await click(other, "试跑", "试跑案例");
  await expect(other.locator(".caseList button")).toHaveCount(2);
});

test("A broken, unplayable project keeps a separate downloadable case file and can recover a repaired copy", async ({
  page: p,
}) => {
  await edit(p);
  await save(p);
  await click(p, "关闭试跑案例", "返回编辑器");
  const original = await file(p, "备份工程");
  const id = unpackProject(original.bytes).def.manifest.id;
  await panel(p, "工程信息");
  await p.getByLabel("包标识", { exact: true }).fill("");
  await expect(btn(p, "试跑")).toBeDisabled();
  await click(p, "返回工程列表");
  await expect(p.locator(".studioEntryRow")).not.toContainText("虚构姓名甲");
  const backup = await file(p, "导出案例");
  await expect(p.getByRole("status")).toContainText(id);
  expect(unpackCases(backup.bytes, id)).toHaveLength(1);
  const clean = await p.context().browser()!.newPage();
  try {
    await clean.goto(url("/#/studio"));
    await clean.getByLabel("选择工程或 MOD").setInputFiles({
      name: original.name,
      mimeType: "application/zip",
      buffer: original.bytes,
    });
    await click(clean, "试跑", "试跑案例");
    await expect(btn(clean, "导入案例")).toBeEnabled();
    await expect(clean.locator(".caseList button")).toHaveCount(0);
    clean.once("dialog", (d) => d.accept());
    await clean.getByLabel("选择案例文件").setInputFiles({
      name: backup.name,
      mimeType: "application/zip",
      buffer: backup.bytes,
    });
    await expect(clean.locator(".caseList button")).toHaveCount(1);
    await click(clean, "全部复测");
    await expect(clean.locator(".caseCounts")).toContainText("一致 1");
  } finally {
    await clean.close();
  }
});

test("List separates project cloning from case export and rejects a stale project even with unchanged cases", async ({
  page: p,
}) => {
  await edit(p);
  await save(p);
  const other = await library(p);
  await click(p, "关闭试跑案例", "返回编辑器");
  await panel(p, "工程信息");
  await p.getByLabel("规则包名称").fill("雾谷定稿");
  await p.getByLabel("包标识", { exact: true }).fill("local.fog-valley");
  await click(p, "返回工程列表");
  await expect(btn(p, "导出案例")).toContainText("1 条案例");
  await click(other, "导出案例");
  await expect(other.getByRole("alert")).toContainText("工程已在其他窗口更新");
  await expect(other.locator(".projectOpen")).toContainText("雾谷定稿");
  const copy = await file(other, "导出案例");
  expect(unpackCases(copy.bytes, "local.fog-valley")[0].lock.id).not.toBe(
    "local.fog-valley",
  );
  await click(p, "复制工程", "返回工程列表");
  await expect(p.locator(".studioEntryRow")).toHaveCount(2);
  await expect(btn(p, "导出案例")).toHaveCount(1);
  await expect(
    p
      .locator(".studioEntryRow")
      .filter({ hasText: "副本" })
      .locator(".entryCases"),
  ).toHaveCount(0);
  await p.screenshot({
    path: "output/studio/author-library.png",
    fullPage: true,
  });
  await click(other, "刷新工程列表");
  await expect(other.locator(".studioEntryRow")).toHaveCount(2);
});

test("A failure on the last delete rolls back the entry, draft, template and case book together", async ({
  page: p,
}) => {
  await edit(p);
  await save(p);
  await click(p, "关闭试跑案例", "返回编辑器", "返回工程列表");
  await expect(btn(p, "导出案例")).toContainText("1 条案例");
  await p.evaluate(() => {
    const original = IDBObjectStore.prototype.delete;
    IDBObjectStore.prototype.delete = function (key) {
      if (this.name === "cases") {
        IDBObjectStore.prototype.delete = original;
        throw new DOMException("Test abort", "AbortError");
      }
      return original.call(this, key);
    };
  });
  p.once("dialog", (d) => d.accept());
  await click(p, "删除工程");
  await expect(p.getByRole("alert")).toContainText("工程和试跑案例已保留");
  await p.reload();
  await expect(btn(p, "导出案例")).toContainText("1 条案例");
  await p.locator(".projectOpen").click();
  await click(p, "试跑", "试跑案例");
  await expect(p.locator(".caseList")).toContainText("第一条草稿");
  await click(p, "全部复测");
  await expect(p.locator(".caseCounts")).toContainText("一致 1");
});

test("A damaged local case index neither hides other projects nor authorizes silent deletion", async ({
  page: p,
}) => {
  await edit(p);
  await save(p);
  const id = p.url().split("/").at(-1)!;
  await click(
    p,
    "关闭试跑案例",
    "返回编辑器",
    "返回工程列表",
    "新建空白工程",
    "返回工程列表",
  );
  await expect(p.locator(".projectOpen")).toHaveCount(2);
  await p.evaluate(
    (key) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open("tcw-studio");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction("cases", "readwrite");
          tx.onabort = () => reject(tx.error);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.objectStore("cases").put({ revision: 1, items: null }, key);
        };
      }),
    id,
  );
  await p.reload();
  await expect(p.locator(".projectOpen")).toHaveCount(2);
  const problem = p
    .locator(".studioEntryRow")
    .filter({ hasText: "无法读取试跑案例" });
  await expect(
    problem.getByRole("button", { name: "删除工程" }),
  ).toBeDisabled();
  await expect(
    p
      .locator(".studioEntryRow")
      .filter({ hasNotText: "无法读取试跑案例" })
      .getByRole("button", { name: "删除工程" }),
  ).toBeEnabled();
  await problem.locator(".projectOpen").click();
  const backup = await file(p, "备份工程");
  expect(unpackProject(backup.bytes).def.manifest.name).toContain("基础资料页");
  await click(p, "试跑", "试跑案例");
  await expect(p.getByRole("alert")).toContainText("无法读取本机试跑案例");
});

async function failedSave(p: Page) {
  await p.goto(url("/#/studio"));
  await click(p, "新建空白工程", "工程信息");
  await p.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === "drafts") {
        IDBObjectStore.prototype.put = put;
        throw new DOMException("模拟容量限制", "QuotaExceededError");
      }
      return put.call(this, value, key);
    };
  });
  await p.getByLabel("规则包名称").fill("等待恢复的工程");
  await expect(p.locator(".saveState")).toHaveText("未保存");
  await expect(p.locator(".diagnostics")).toContainText("存储空间不足");
  return p.url();
}

test("Browser Back after a failed write can be cancelled, backed up and retried without losing the current draft", async ({
  page: p,
}) => {
  const tab = await failedSave(p);
  const message = p.waitForEvent("dialog");
  const nav = p.goBack();
  const dialog = await message;
  expect(dialog.message()).toContain("离开会丢失");
  await dialog.dismiss();
  await nav;
  await expect(p).toHaveURL(tab);
  await expect(p.getByLabel("规则包名称")).toHaveValue("等待恢复的工程");
  const backup = await file(p, "备份工程");
  expect(unpackProject(backup.bytes).def.manifest.name).toBe("等待恢复的工程");
  await expect(p.locator(".diagnostics")).toContainText("已生成工程备份");
  await expect(p.locator(".saveState")).toHaveText("未保存");
  await click(p, "重试保存");
  await expect(p.locator(".saveState")).toHaveText("已保存");
  const prompts: string[] = [];
  p.on("dialog", (d) => {
    prompts.push(d.message());
    return d.dismiss();
  });
  await p.goBack();
  await expect(p.locator(".projectOpen")).toContainText("等待恢复的工程");
  expect(prompts).toEqual([]);
  await p.reload();
  await expect(p.locator(".projectOpen")).toContainText("等待恢复的工程");
});

test("Leaving through the editor asks only once after failure, cancellation retains edits and confirmed departure preserves the last saved version", async ({
  page: p,
}) => {
  const tab = await failedSave(p);
  const prompts: string[] = [];
  p.on("dialog", (d) => {
    prompts.push(d.message());
    return prompts.length === 1 ? d.dismiss() : d.accept();
  });
  await click(p, "返回工程列表");
  await expect.poll(() => prompts.length).toBe(1);
  await expect(p).toHaveURL(tab);
  await expect(p.locator(".saveState")).toHaveText("未保存");
  await click(p, "返回工程列表");
  await expect(p.locator(".projectOpen")).toHaveCount(1);
  expect(prompts).toHaveLength(2);
  await expect(p.locator(".projectOpen")).not.toContainText("等待恢复的工程");
});

test("A conflict preserves the newer copy, including its case book, and permits saving the losing edits to a separate project file", async ({
  page: p,
}) => {
  await edit(p);
  await save(p);
  await click(p, "关闭试跑案例", "返回编辑器");
  await panel(p, "工程信息");
  const other = await p.context().newPage();
  await other.goto(p.url());
  await panel(other, "工程信息");
  await p.getByLabel("规则包名称").fill("先保存的工程");
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await other.getByLabel("规则包名称").fill("未保存的版本");
  await expect(other.locator(".diagnostics")).toContainText(
    "其他窗口已更新工程",
  );
  await expect(btn(other, "导出 MOD")).toBeDisabled();
  const backup = await file(other, "备份工程");
  expect(unpackProject(backup.bytes).def.manifest.name).toBe("未保存的版本");
  await click(other, "重试保存");
  await expect(other.locator(".saveState")).toHaveText("未保存");
  other.once("dialog", (d) => d.accept());
  await click(other, "返回工程列表");
  await expect(other.locator(".projectOpen")).toContainText("先保存的工程");
  await expect(btn(other, "导出案例")).toContainText("1 条案例");
  await other.getByLabel("选择工程或 MOD").setInputFiles({
    name: backup.name,
    mimeType: "application/zip",
    buffer: backup.bytes,
  });
  await click(other, "返回工程列表");
  await expect(other.locator(".projectOpen")).toHaveCount(2);
  await expect(
    other
      .locator(".studioEntryRow")
      .filter({ hasText: "未保存的版本" })
      .locator(".entryCases"),
  ).toHaveCount(0);
  await expect(btn(other, "导出案例")).toHaveCount(1);
});
