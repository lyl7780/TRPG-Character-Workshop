// Usage: node scripts/verify-author-upgrade.mjs 0.2.0-alpha.31
// Exercise a real site upgrade on one disposable origin and browser profile.
// Use only our local, checksummed author kits. Do not touch a running trial.
import { previewVersion } from "./versions.mjs";
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { unzipSync, strFromU8 } from "fflate";
import { chromium, expect } from "@playwright/test";
import { trialFiles, trialServer } from "./author-preview.mjs";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const previous = process.argv[2];
const load = (v) => {
  previewVersion(v);
  return trialFiles(
    readFileSync("output/studio/Studio-作者试用-" + v + "-windows-x64.zip"),
    v,
  );
};
if (previous === version) throw Error("请选择与当前版不同的试用包。");
const kits = new Map([
  [previous, load(previous)],
  [version, load(version)],
]);
const samples = unzipSync(
  readFileSync("output/studio/数值来源对照-" + version + ".zip"),
);
const file = (name) => ({
  name,
  mimeType: "application/zip",
  buffer: Buffer.from(samples[name]),
});
// Exercise 09 is the first format that depends on conditional accounts.
const gated =
  previous === "0.3.0-alpha.1" && previewVersion(version).stage === 3
    ? unzipSync(
        readFileSync("output/studio/Studio-机制复测-" + version + ".zip"),
      )
    : undefined;
const chooseGated = async (p, name) => {
  const buffer = gated?.["09 按选择启用点数池/" + name];
  assert.ok(buffer, "请先用当前脚本生成机制复测练习包。");
  await p
    .getByLabel(name.endsWith("trpgtests") ? "选择案例文件" : "选择工程或 MOD")
    .setInputFiles({
      name,
      mimeType: "application/zip",
      buffer: Buffer.from(buffer),
    });
};
const channel = process.env.TCW_BROWSER || "chrome";
const browser = await chromium.launch({ channel, headless: true });
let server;
let port = 0;
async function stop() {
  if (!server?.listening) return;
  const closed = once(server, "close");
  server.close();
  server.closeAllConnections();
  await closed;
}
try {
  const p = await browser.newPage({ serviceWorkers: "block" });
  p.setDefaultTimeout(12000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("dialog", (d) => d.accept());
  await p.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === "http://127.0.0.1:" + port) return route.continue();
    errors.push("意外的非测试地址请求");
    return route.abort();
  });
  async function serve(v) {
    await stop();
    server = trialServer(kits.get(v), v);
    server.listen(port, "127.0.0.1");
    await once(server, "listening");
    port = server.address().port;
    const url = "http://127.0.0.1:" + port + "/#/studio";
    const result = await (p.url() === url ? p.reload() : p.goto(url));
    assert.equal(result?.headers()["x-workshop-version"], v);
    await expect(button("新建空白工程")).toBeEnabled();
  }
  const button = (name) => p.getByRole("button", { name, exact: true });
  const click = async (...labels) => {
    for (const label of labels) await button(label).click();
  };
  const rows = p.locator(".caseList button");
  async function download(name) {
    const [dl] = await Promise.all([p.waitForEvent("download"), click(name)]);
    return unzipSync(readFileSync(await dl.path()));
  }
  async function exportCases() {
    return JSON.parse(strFromU8((await download("导出案例"))["trials.json"]));
  }
  async function project() {
    // Ignore ZIP timestamps. Compare the contents, including optional files.
    const parts = await download("备份工程");
    assert.ok(parts["project.json"]);
    return Object.fromEntries(
      Object.entries(parts).map(([key, data]) => [
        key,
        key.endsWith(".json") ? JSON.parse(strFromU8(data)) : data,
      ]),
    );
  }
  async function run() {
    await expect(p.locator(".projectOpen")).toHaveCount(1);
    await p.locator(".projectOpen").click();
    assert.deepEqual(await project(), original);
    await click("试跑", "试跑案例");
    await expect(rows).toHaveCount(6);
    await click("全部复测");
    await expect(p.locator(".caseCounts")).toContainText("未复测 0", {
      timeout: 12000,
    });
    assert.deepEqual(
      await rows.locator("span").allTextContents(),
      Array(6).fill("一致"),
    );
  }
  const back = async () => {
    await click("关闭试跑案例", "返回编辑器", "返回工程列表");
    await expect(p.locator(".projectOpen")).toHaveCount(1);
  };

  await serve(previous);
  await p
    .getByLabel("选择工程或 MOD")
    .setInputFiles(file("原工程.trpgproject"));
  const original = await project();
  await click("试跑", "试跑案例");
  await expect(button("导入案例")).toBeEnabled();
  await p.getByLabel("选择案例文件").setInputFiles(file("路线.trpgtests"));
  await expect(rows).toHaveCount(6);
  const before = await exportCases();
  assert.equal(before.cases.length, 6);
  await back();
  console.log(channel, previous, "已在临时浏览器中保存工程和 6 条案例");

  await serve(version);
  await expect(p.locator(".entryCases")).toContainText("6 条案例");
  assert.deepEqual(await exportCases(), before);
  await run();
  await click("重命名案例");
  await p.getByLabel("修改案例名称").fill("新版保存");
  await click("保存名称");
  await expect(p.locator(".caseList")).toContainText("新版保存");
  await back();
  const after = await exportCases();
  assert.equal(after.cases.filter((c) => c.name === "新版保存").length, 1);
  assert.deepEqual(
    after.cases.map((c) => c.recording),
    before.cases.map((c) => c.recording),
  );
  console.log(
    version,
    "工程和案例内容与旧版一致，6 条复测通过，改名后操作和预期保持不变",
  );

  await serve(previous);
  const finalSource = "最终值/改用最终值.trpgproject";
  const checkForward =
    previewVersion(previous).stage === 2 && previewVersion(version).stage === 3;
  const chooseEnhanced = () =>
    p.getByLabel("选择工程或 MOD").setInputFiles({
      ...file(finalSource),
      name: "改用最终值.trpgproject",
    });
  // An older application must not drop unknown funding fields on import
  // or overwrite the locally saved, editable original.
  if (checkForward) {
    assert.ok(samples[finalSource], "请用当前脚本生成数值来源对照练习包。");
    await chooseEnhanced();
    await expect(p.locator(".importNotice")).toContainText(
      /规约版本.*本版最高支持 0\.2\./,
    );
    await expect(button("导入修复副本")).toHaveCount(0);
    await p.reload();
  }
  if (gated) {
    await chooseGated(p, "原工程.trpgproject");
    await expect(p.locator(".importNotice")).toContainText(
      /规约版本.*本版最高支持 0\.2\.21/,
    );
    await expect(button("导入修复副本")).toHaveCount(0);
    await p.reload();
  }
  await run();
  await expect(p.locator(".caseList")).toContainText("新版保存");
  assert.deepEqual(await exportCases(), after);
  assert.deepEqual(errors, []);
  console.log(
    previous,
    "回到旧版仍能读取改名后的案例，6 条复测通过，导出内容一致",
  );
  if (checkForward) {
    await back();
    await serve(version);
    await chooseEnhanced();
    const current = await project();
    const { def } = current["project.json"];
    assert.equal(def.manifest.specVersion, "0.2.21");
    assert.deepEqual(def.rules.pools[0].budgetRecords, [
      { record: "edu", multiplier: 4 },
    ]);
    assert.equal(def.rules.pools[0].budgetRoll, undefined);
    await click("试跑", "试跑案例");
    await expect(button("导入案例")).toBeEnabled();
    await p.getByLabel("选择案例文件").setInputFiles(file("路线.trpgtests"));
    await expect(rows).toHaveCount(6);
    await click("全部复测");
    await expect(p.locator(".caseCounts")).toContainText("未复测 0");
    assert.deepEqual(
      (await rows.locator("span").allTextContents()).sort(),
      ["一致", "一致", "变化", "变化", "变化", "变化"].sort(),
    );
    await click("关闭试跑案例", "返回编辑器", "返回工程列表");
    await expect(p.locator(".projectOpen")).toHaveCount(2);
    assert.deepEqual(errors, []);
    console.log(
      "旧版拒绝导入新规约并保留旧工程，新版识别最终值和倍率，2 条一致、4 条预算变化",
    );
  }
  if (gated) {
    await back();
    await serve(version);
    await chooseGated(p, "原工程.trpgproject");
    const { def } = (await project())["project.json"];
    assert.equal(def.manifest.specVersion, "0.2.22");
    assert.deepEqual(def.rules.pools[1].activeWhen, {
      source: "role",
      table: "posts",
      row: "observer",
      expected: true,
    });
    await click("试跑", "试跑案例");
    await expect(button("导入案例")).toBeEnabled();
    await chooseGated(p, "路线.trpgtests");
    await expect(rows).toHaveCount(3);
    await click("全部复测");
    await expect(p.locator(".caseCounts")).toContainText("未复测 0");
    assert.deepEqual(
      await rows.locator("span").allTextContents(),
      Array(3).fill("一致"),
    );
    await click("关闭试跑案例", "返回编辑器", "返回工程列表");
    await expect(p.locator(".projectOpen")).toHaveCount(2);
    assert.deepEqual(errors, []);
    console.log(
      "旧版拒绝导入 0.2.22 并保留旧工程，新版识别启用条件，换岗练习 3 条复测一致",
    );

    // Generate an actual old-format draft whose current budget is too small.
    // Use the old application for all input, without injecting database rows.
    await serve(previous);
    const home = (name) => p.goto(new URL("/?test=" + name, p.url()).href);
    await home("start");
    await click("规则库");
    const chooser = p.waitForEvent("filechooser");
    await click("导入规则包");
    const journal = gated["08 最终值预算与动态上下限/观星手记.trpgmod"];
    assert.ok(journal);
    await (
      await chooser
    ).setFiles({
      name: "观星手记.trpgmod",
      mimeType: "application/zip",
      buffer: Buffer.from(journal),
    });
    await click("确认安装", "开始车卡");
    await p.getByRole("textbox", { name: "姓名", exact: true }).fill("归舟");
    await p.getByRole("button", { name: /^观星员/ }).click();
    await click(
      "掷骰",
      "下一步",
      "给研习项目 · 调查分配至上限",
      "给研习项目 · 记录分配至上限",
      "上一步",
    );
    await p.getByRole("button", { name: /^抄录员/ }).click();
    await click("下一步");
    const group = p.getByRole("group", { name: "研习点", exact: true });
    await expect(group).toContainText("还需退回 8 点");
    async function saved() {
      await click("返回工作区", "角色仓库", "备份角色");
      const files = await download("完整备份（含规则包）");
      assert.deepEqual(files["mods/base.trpgmod"], journal);
      const read = (key) => JSON.parse(strFromU8(files[key + ".json"]));
      return {
        character: read("character"),
        snapshot: read("snapshot/summary"),
        path: read("state/flow"),
        mod: read("dependencies"),
      };
    }
    const oldDraft = await saved();
    assert.equal(oldDraft.snapshot.remaining, -8);
    assert.equal(oldDraft.character.rolls.length, 1);
    assert.equal(oldDraft.character.purchases.length, 2);
    assert.equal(oldDraft.character.choiceChanges.length, 2);
    await serve(version);
    await home("resume");
    await click("继续车卡");
    await expect(group).toContainText("还需退回 8 点");
    assert.deepEqual(await saved(), oldDraft);
    await home("refund");
    await click("继续车卡", "研习项目 · 调查退至上限");
    const note = p.getByLabel("给研习项目 · 记录分配点数");
    await note.fill(String(oldDraft.character.ledger.note - 5));
    await expect(group).toContainText("0 / ");
    await click("下一步", "保存角色");
    await expect(p.locator(".characterCard")).toContainText("抄录员");
    const finished = await saved();
    assert.equal(finished.snapshot.remaining, 0);
    assert.deepEqual(finished.character.rolls, oldDraft.character.rolls);
    assert.deepEqual(
      finished.character.purchases.slice(0, 2),
      oldDraft.character.purchases,
    );
    assert.deepEqual(
      finished.character.choiceChanges,
      oldDraft.character.choiceChanges,
    );
    await serve(previous);
    await home("read");
    await p.getByRole("button", { name: /归舟/ }).first().click();
    await expect(p.locator(".characterCard")).toContainText("抄录员");
    assert.deepEqual(await saved(), finished);
    assert.deepEqual(errors, []);
    console.log(
      channel,
      "旧版欠 8 点的草稿在新版原样恢复，修正后回旧版核对规则包、角色、路径和快照一致",
    );
  }
} finally {
  await Promise.all([browser.close(), stop()]);
}
