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
// Open the most recent unsupported exercise with the previous build first.
const nested =
  previous === "0.3.0-alpha.2" && previewVersion(version).stage >= 3;
const bound =
  previous === "0.3.0-alpha.5" && previewVersion(version).stage >= 3;
const folder = bound
  ? "11 同一流程分开填写/"
  : nested
    ? "10 可复用子流程/"
    : "09 按选择启用点数池/";
const exercises =
  bound ||
  nested ||
  (previous === "0.3.0-alpha.1" && previewVersion(version).stage >= 3)
    ? unzipSync(
        readFileSync("output/studio/Studio-机制复测-" + version + ".zip"),
      )
    : undefined;
const chooseExercise = async (p, name) => {
  const buffer = exercises?.[folder + name];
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
    previewVersion(previous).stage === 2 && previewVersion(version).stage >= 3;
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
  if (exercises) {
    await chooseExercise(p, "原工程.trpgproject");
    await expect(p.locator(".importNotice")).toContainText(
      bound
        ? /规约版本.*本版最高支持 0\.2\.24/
        : nested
          ? /规约版本.*本版最高支持 0\.2\.22/
          : /规约版本.*本版最高支持 0\.2\.21/,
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
  const canvasUpgrade = previous === "0.3.0-alpha.13";
  const styleUpgrade = previous === "0.4.0-alpha.1";
  if ((canvasUpgrade || styleUpgrade) && previewVersion(version).stage >= 4) {
    await back();
    const files = unzipSync(
      readFileSync("output/studio/雾港航海证-" + version + ".zip"),
    );
    const send = async (label, key, source = files) => {
      assert.ok(source[key], key);
      await p.getByLabel(label).setInputFiles({
        name: key.split("/").at(-1),
        mimeType: "application/zip",
        buffer: Buffer.from(source[key]),
      });
    };
    const openCard = async () => {
      await expect(p.locator(".projectOpen")).toHaveCount(2);
      await p.locator(".projectOpen").filter({ hasText: "雾港航海证" }).click();
      await p
        .locator(".studioRail")
        .getByRole("button", { name: "成卡展示", exact: true })
        .click();
    };
    const replay = async () => {
      await expect(rows).toHaveCount(3);
      await click("全部复测");
      await expect(p.locator(".caseCounts")).toContainText("一致 3");
      return exportCases();
    };
    const refuse = async () => {
      if (styleUpgrade) {
        const styles = unzipSync(
          readFileSync("output/studio/灯塔印记-" + version + ".zip"),
        );
        await send("选择工程或 MOD", "01-原版/工程.trpgproject", styles);
      } else await send("选择工程或 MOD", "02-自由画布/工程.trpgproject");
      await expect(p.locator(".importNotice")).toContainText(
        styleUpgrade
          ? /规约版本.*本版最高支持 0\.2\.30/
          : /规约版本.*本版最高支持 0\.2\.29/,
      );
      await expect(button("导入修复副本")).toHaveCount(0);
    };
    await refuse();
    await p.reload();
    const dir = styleUpgrade ? "02-自由画布/" : "01-自动分栏/";
    await send("选择工程或 MOD", dir + "工程.trpgproject");
    const old = await project();
    await click("试跑", "试跑案例");
    await expect(button("导入案例")).toBeEnabled();
    await send("选择案例文件", dir + "三条路线.trpgtests");
    const cases = await replay();
    await click("关闭试跑案例", "返回编辑器", "返回工程列表");
    await serve(version);
    await openCard();
    if (styleUpgrade) {
      await click("分组样式");
      await p.getByLabel("临时试排文字").fill("未存档的试排文字");
      await click("取消样式修改");
    } else await click("自由画布", "取消排版");
    assert.deepEqual(await project(), old);
    const left = p.getByRole("spinbutton", { name: "横坐标" });
    if (styleUpgrade) {
      await click("分组样式", "新建样式模板");
      await p.getByLabel("模板名称").fill("从雾港升级");
      await click(
        "使用配色海松",
        "设为全卡默认",
        "本组样式",
        "使用配色羊皮纸",
        "应用样式",
      );
    } else {
      await click("自由画布");
      await left.fill("25");
      await left.press("Enter");
      await click("移到最上层", "应用画布");
    }
    await expect(p.locator(".saveState")).toHaveText("已保存");
    const edited = await project();
    const def = edited["project.json"].def;
    if (styleUpgrade) {
      const sheet = def.model.sheet,
        before = old["project.json"].def.model.sheet;
      assert.equal(def.manifest.specVersion, "0.2.31");
      assert.deepEqual(sheet.canvas, before.canvas);
      assert.deepEqual(
        sheet.sections.map(({ appearance, ...s }) => s),
        before.sections,
      );
      assert.equal(sheet.styles.length, 1);
      assert.equal(sheet.styles[0].settings.background, "#123337");
      assert.equal(sheet.defaultStyle, sheet.styles[0].id);
      assert.equal(
        sheet.sections[0].appearance.overrides.background,
        "#f7ebd4",
      );
    } else {
      assert.equal(def.manifest.specVersion, "0.2.30");
      assert.deepEqual(
        def.model.sheet.sections,
        old["project.json"].def.model.sheet.sections,
      );
      assert.equal(def.model.sheet.canvas.frames.at(-1).x, 25);
    }
    await click("试跑", "试跑案例");
    assert.deepEqual(await replay(), cases);
    await click("关闭试跑案例", "返回编辑器", "返回工程列表");
    await serve(version);
    await openCard();
    assert.deepEqual(await project(), edited);
    await click("返回工程列表");
    await serve(previous);
    await refuse();
    await expect(p.locator(".projectOpen")).toHaveCount(2);
    await p
      .locator(".projectOpen")
      .filter({ hasNotText: "雾港航海证" })
      .click();
    assert.deepEqual(await project(), original);
    await click("返回工程列表");
    await serve(version);
    await openCard();
    assert.deepEqual(await project(), edited);
    if (styleUpgrade) {
      await click("分组样式");
      await expect(p.getByLabel("底色", { exact: true })).toHaveValue(
        "#f7ebd4",
      );
      await click("编辑模板");
      await expect(p.getByLabel("模板名称")).toHaveValue("从雾港升级");
      await click("取消样式修改");
    } else {
      await click("编辑自由画布");
      await expect(left).toHaveValue("25");
      await click("取消排版");
    }
    assert.deepEqual(errors, []);
    console.log(
      channel,
      styleUpgrade
        ? "旧版拒绝样式模板，新版保留自由画布、单独设置和三条路线，重新打开结果一致。"
        : "M3 拒绝不兼容的自由画布，M4 取消时保留旧工程，应用后层级、坐标和三条路线通过升级与回读。",
    );
  }
  if (previous === "0.3.0-alpha.12" && previewVersion(version).stage >= 3) {
    await back();
    const files = unzipSync(
      readFileSync("output/studio/星台校勘-" + version + ".zip"),
    );
    const send = async (label, name) => {
      const bytes = files["02-蓝图版/" + name];
      assert.ok(bytes);
      await p
        .getByLabel(label)
        .setInputFiles({
          name,
          mimeType: "application/zip",
          buffer: Buffer.from(bytes),
        });
    };
    const openBlue = async () => {
      await expect(p.locator(".projectOpen")).toHaveCount(2);
      await p.locator(".projectOpen").filter({ hasText: "星台校勘" }).click();
      await p
        .locator(".studioRail")
        .getByRole("button", { name: "计算与条件", exact: true })
        .click();
    };
    const runBlue = async () => {
      await expect(rows).toHaveCount(8);
      await click("全部复测");
      await expect(p.locator(".caseCounts")).toContainText("一致 8");
      return exportCases();
    };
    await send("选择工程或 MOD", "工程.trpgproject");
    const older = await project();
    await click("试跑", "试跑案例");
    await expect(button("导入案例")).toBeEnabled();
    await send("选择案例文件", "八条路线.trpgtests");
    const trials = await runBlue();
    await click("关闭试跑案例", "返回编辑器", "返回工程列表");
    await serve(version);
    await openBlue();
    await click("逻辑蓝图", "完成查看");
    assert.deepEqual(await project(), older);
    await click("逻辑蓝图", "加值计算");
    await p.locator('.bpNode[data-id="amount.0"]').click();
    await p.getByLabel("常量数值", { exact: true }).fill("3");
    await click("应用蓝图");
    await expect(p.locator(".saveState")).toHaveText("已保存");
    const updated = await project();
    const rule = updated["project.json"].def.rules.modifiers[0];
    assert.equal(rule.amount, "min(3, floor((base + spent) / 3))");
    assert.equal(rule.when, older["project.json"].def.rules.modifiers[0].when);
    await click("返回工程列表");
    await serve(previous);
    await openBlue();
    await expect(p.getByLabel("加值公式")).toHaveValue(rule.amount);
    await expect(button("返回可视配置")).toBeDisabled();
    assert.deepEqual(await project(), updated);
    await click("试跑", "试跑案例");
    assert.deepEqual(await runBlue(), trials);
    assert.deepEqual(errors, []);
    console.log(
      channel,
      "旧工程打开蓝图摘要不变。修改上限，回旧版核对公式及工程内容，八条案例一致。",
    );
  }
  if (previous === "0.3.0-alpha.11" && previewVersion(version).stage >= 3) {
    await back();
    const files = unzipSync(
      readFileSync("output/studio/五类机制复测-" + version + ".zip"),
    );
    const send = async (label, name) => {
      const bytes = files["04-双骰与卡组/" + name];
      assert.ok(bytes);
      await p
        .getByLabel(label)
        .setInputFiles({
          name,
          mimeType: "application/zip",
          buffer: Buffer.from(bytes),
        });
    };
    await send("选择工程或 MOD", "原工程.trpgproject");
    const oldProject = await project();
    await click("试跑", "试跑案例");
    await expect(button("导入案例")).toBeEnabled();
    await send("选择案例文件", "正反案例.trpgtests");
    await expect(p.locator(".trialCases").getByRole("alert")).toContainText(
      "案例文件内容无效",
    );
    await expect(rows).toHaveCount(0);
    await click("关闭试跑案例", "返回编辑器", "返回工程列表");
    await expect(p.locator(".projectOpen")).toHaveCount(2);
    await serve(version);
    await expect(p.locator(".projectOpen")).toHaveCount(2);
    await p.locator(".projectOpen").filter({ hasText: "双曜宝石匣" }).click();
    assert.deepEqual(await project(), oldProject);
    await click("试跑", "试跑案例");
    await expect(button("导入案例")).toBeEnabled();
    await send("选择案例文件", "正反案例.trpgtests");
    await expect(rows).toHaveCount(3);
    await click("全部复测");
    await expect(p.locator(".caseCounts")).toContainText("一致 3");
    const guardCases = await exportCases();
    assert.equal(guardCases.format, "tcw.trials/2");
    assert.deepEqual(
      guardCases.cases,
      JSON.parse(
        strFromU8(
          unzipSync(files["04-双骰与卡组/正反案例.trpgtests"])["trials.json"],
        ),
      ).cases,
    );
    await click("第三次换牌应失败，再抽配石", "带入试跑");
    await expect(p.getByText("试跑完成")).toBeVisible();
    await click("试跑案例", "关闭试跑案例", "返回编辑器");
    assert.deepEqual(await project(), oldProject);
    assert.deepEqual(errors, []);
    console.log(
      channel,
      "上一版能读原工程，拒绝含拦截检查的新案例。升级后工程保持不变，三条路线复测与回读通过。",
    );
  }
  if (previous === "0.3.0-alpha.10" && previewVersion(version).stage >= 3) {
    await back();
    const files = unzipSync(
      readFileSync("output/studio/雾海来信-" + version + ".zip"),
    );
    const send = async (label, key) => {
      assert.ok(files[key], key);
      await p
        .getByLabel(label)
        .setInputFiles({
          name: key.split("/").at(-1),
          mimeType: "application/zip",
          buffer: Buffer.from(files[key]),
        });
    };
    const author = "作者/雾海来信.trpgproject";
    const role = "角色/01-绕过空栈桥，停在回信.trpgchar";
    const read = (archive, key) =>
      JSON.parse(strFromU8(archive[key + ".json"]));
    const visit = (key) =>
      p.goto(new URL("/?mail=" + key + "#/characters", p.url()).href);
    const before = unzipSync(files[role]);
    await send("选择工程或 MOD", author);
    await expect(p.locator(".importNotice")).toContainText(
      /规约版本.*本版最高支持 0\.2\.28/,
    );
    await expect(button("导入修复副本")).toHaveCount(0);
    await expect(p.locator(".projectOpen")).toHaveCount(1);
    await visit("old");
    await expect(button("导入角色")).toBeEnabled();
    await send("角色档文件", role);
    await expect(p.getByRole("alert")).toContainText("角色档版本或清单不匹配");
    await expect(p.locator(".openSheet")).toHaveCount(0);
    await serve(version);
    await run();
    assert.deepEqual(await exportCases(), after);
    await back();
    await send("选择工程或 MOD", author);
    const { def } = (await project())["project.json"];
    assert.equal(def.manifest.specVersion, "0.2.29");
    assert.equal(
      def.model.fields.find((f) => f.id === "story").generator.parents.length,
      2,
    );
    await click("试跑", "试跑案例");
    await expect(button("导入案例")).toBeEnabled();
    await send("选择案例文件", "作者/八条航线.trpgtests");
    await expect(rows).toHaveCount(8);
    await click("全部复测");
    await expect(p.locator(".caseCounts")).toContainText("未复测 0");
    assert.deepEqual(
      await rows.locator("span").allTextContents(),
      Array(8).fill("一致"),
    );
    await click("关闭试跑案例", "返回编辑器", "返回工程列表");
    await visit("restore");
    await expect(button("导入角色")).toBeEnabled();
    await send("角色档文件", role);
    await click("确认导入副本", "备份角色");
    const restored = await download("完整备份（含规则包）");
    assert.equal(read(restored, "manifest").specVersion, "0.8.0");
    for (const key of [
      "character",
      "snapshot/summary",
      "dependencies",
      "state/flow",
    ])
      assert.deepEqual(read(restored, key), read(before, key));
    await p.getByRole("button", { name: /白露/ }).first().click();
    await expect(p.locator(".generatedSummary")).toContainText("鸥羽信封");
    await p.reload();
    await expect(p.locator(".generatedSummary")).toContainText("守塔人");
    await p.getByRole("textbox", { name: /写下回信/ }).fill("故人可好");
    await click("确认并返回", "保存角色", "角色资料");
    await expect(p.locator(".generatedSummary")).toContainText("鸥羽信封");
    await click("返回工作区", "角色仓库", "备份角色");
    const done = await download("完整备份（含规则包）");
    assert.deepEqual(
      read(done, "character").generated,
      read(before, "character").generated,
    );
    assert.equal(read(done, "snapshot/summary").values.sight, 5);
    assert.deepEqual(errors, []);
    console.log(
      "旧版保留原工程并拒绝新随机表和角色档。新版八条路线一致，恢复到手填步骤后成卡保留原路径。",
    );
  }
  if (previous === "0.3.0-alpha.9" && previewVersion(version).stage >= 3) {
    await back();
    const source = unzipSync(
      readFileSync("output/studio/资料查阅对照-" + version + ".zip"),
    );
    const party = unzipSync(
      readFileSync("output/studio/战役场次对照-" + version + ".zip"),
    );
    const send = async (label, name, set = source) => {
      assert.ok(set[name], name);
      await p.getByLabel(label).setInputFiles({
        name: name.split("/").at(-1),
        mimeType: "application/octet-stream",
        buffer: Buffer.from(set[name]),
      });
    };
    const visit = (label, route) =>
      p.goto(new URL("/?reference=" + label + "#/" + route, p.url()).href);
    const read = (archive, key) =>
      JSON.parse(strFromU8(archive[key + ".json"]));
    const backup = async () => {
      await click("备份角色");
      const archive = await download("完整备份（含规则包）");
      return [
        "manifest",
        "dependencies",
        "character",
        "snapshot/summary",
        "state/flow",
      ].map((key) => read(archive, key));
    };
    const rule = (v) =>
      p
        .locator(".ruleTile")
        .filter({ hasText: "雾岭行装志" })
        .filter({ hasText: "v" + v });
    const show = async (v) => {
      await rule(v).getByRole("button", { name: "查阅资料" }).click();
      await p.getByLabel("搜索资料条目").fill("绳索");
      await p
        .locator(".rrItem")
        .filter({ has: p.getByText("绳索", { exact: true }) })
        .click();
      await expect(p.locator(".rrTitle h2")).toHaveText("绳索");
    };
    const organized = "作者/雾岭行装志-1.1.0.trpgproject";
    const secret = "只留在 1.0.0 版的绳索笔记";
    await send("选择工程或 MOD", organized);
    await expect(p.locator(".importNotice")).toContainText(
      /规约版本.*本版最高支持 0\.2\.27/,
    );
    await expect(button("导入修复副本")).toHaveCount(0);
    await expect(p.locator(".projectOpen")).toHaveCount(1);
    await visit("original", "characters");
    await expect(button("导入角色")).toBeEnabled();
    await send("角色档文件", "角色/晴川-已成卡.trpgchar");
    await click("确认导入副本");
    const baseline = await backup();
    await click("规则库");
    await send("规则包文件", "规则/观星手记-1.2.0.trpgmod", party);
    await click("确认安装", "战役");
    await send("战役配置文件", "战役/第一场.trpgcampaign", party);
    await click("确认导入战役");
    await expect(p.locator(".campHero")).toContainText("配置 V2");

    await serve(version);
    await run();
    assert.deepEqual(await exportCases(), after);
    await back();
    await send("选择工程或 MOD", organized);
    const { def } = (await project())["project.json"];
    assert.equal(def.manifest.specVersion, "0.2.28");
    assert.deepEqual(
      def.tables.collections.find((t) => t.id === "abilities").reader,
      { section: "出发准备", hidden: true },
    );
    await click("返回工程列表");
    await visit("new", "rules");
    await show("1.0.0");
    await click("收藏条目", "写笔记");
    await p.getByLabel("本条个人笔记").fill(secret);
    await click("保存笔记");
    await expect(p.locator(".rrNote")).toContainText(secret);
    await click("关闭规则资料", "角色仓库");
    assert.deepEqual((await backup()).slice(1), baseline.slice(1));
    await serve(previous);
    await visit("back", "characters");
    await expect(p.locator(".openSheet")).toHaveCount(1);
    assert.deepEqual((await backup()).slice(1), baseline.slice(1));
    await click("战役");
    await expect(p.locator(".campHero")).toContainText("配置 V2");
    await send("战役配置文件", "战役/第二场.trpgcampaign", party);
    await click("追加新场次");
    await expect(p.locator(".campHero")).toContainText("配置 V3");
    await serve(version);
    await visit("return", "campaigns");
    await expect(p.locator(".campStocks strong")).toHaveText([
      "7 / 8",
      "5 / 20",
    ]);
    await click("规则库");
    await show("1.0.0");
    await expect(button("已收藏")).toBeEnabled();
    await expect(p.locator(".rrNote")).toContainText(secret);
    await click("关闭规则资料");
    await send("规则包文件", "规则/雾岭行装志-1.1.0.trpgmod");
    await click("确认安装");
    await show("1.1.0");
    await expect(p.locator(".rrTables")).toContainText("岭上见闻");
    await expect(p.locator(".rrTables")).not.toContainText("旅途能力");
    await expect(p.locator(".rrArticle")).toContainText("新编藤芯");
    await expect(button("收藏条目")).toBeEnabled();
    await expect(p.locator(".rrNote")).not.toContainText(secret);
    assert.deepEqual(errors, []);
    console.log(
      "旧版保留角色、可追加战役，新版保留阅读笔记并按目录版本分开显示",
    );
  }
  if (previous === "0.3.0-alpha.8" && previewVersion(version).stage >= 3) {
    await back();
    const files = unzipSync(
      readFileSync("output/studio/战役场次对照-" + version + ".zip"),
    );
    const send = async (control, path) => {
      assert.ok(files[path], path);
      await p
        .getByLabel(control)
        .setInputFiles({
          name: path.split("/").at(-1),
          mimeType: "application/octet-stream",
          buffer: Buffer.from(files[path]),
        });
    };
    const visit = (label, route = "characters") =>
      p.goto(new URL("/?party=" + label + "#/" + route, p.url()).href);
    const read = (archive, key) =>
      JSON.parse(strFromU8(archive[key + ".json"]));
    const v1 = "角色/青屿-V1.trpgchar";
    await visit("old");
    await expect(button("导入角色")).toBeEnabled();
    await send("角色档文件", "角色/首场已成长-V2.trpgchar");
    await expect(p.getByRole("alert")).toContainText("角色档版本或清单不匹配");
    await expect(p.locator(".openSheet")).toHaveCount(0);
    await send("角色档文件", v1);
    await click("确认导入副本", "备份角色");
    const source = await download("完整备份（含规则包）");
    const before = read(source, "snapshot/summary");
    assert.deepEqual(before, read(unzipSync(files[v1]), "snapshot/summary"));
    await serve(version);
    await run();
    assert.deepEqual(await exportCases(), after);
    await back();
    await visit("new", "campaigns");
    await expect(button("导入战役")).toBeEnabled();
    await send("战役配置文件", "战役/第一场.trpgcampaign");
    await click("确认导入战役", "成员", "加入已有角色", "加入战役 · 青屿");
    await expect(p.locator(".campHero")).toContainText("1 名成员");
    await click("设置");
    await p.getByLabel("开启本机日志").check();
    await click("场次", "编辑日志");
    await p.getByRole("textbox", { name: "本机日志" }).fill("往返旧版后仍在");
    await click("保存日志");
    await expect(p.locator(".campPrivate")).toContainText("往返旧版后仍在");
    // A pre-campaign client may still read an unchanged original role. Do not edit newer data with it.
    await serve(previous);
    await run();
    assert.deepEqual(await exportCases(), after);
    await back();
    await visit("before");
    await expect(button("战役")).toHaveCount(0);
    await expect(p.locator(".openSheet")).toHaveCount(1);
    await click("备份角色");
    const rechecked = await download("完整备份（含规则包）");
    for (const path of [
      "dependencies",
      "character",
      "state/flow",
      "snapshot/summary",
    ])
      assert.deepEqual(read(rechecked, path), read(source, path));
    await serve(version);
    await visit("after", "campaigns");
    await expect(p.locator(".campPrivate")).toContainText("往返旧版后仍在");
    await send("战役配置文件", "战役/第二场.trpgcampaign");
    await click("追加新场次");
    await expect(p.locator(".campStocks strong")).toHaveText([
      "7 / 8",
      "5 / 20",
    ]);
    const first = p.locator(".campSession").last();
    await first.locator("summary").click();
    await expect(first).toContainText("往返旧版后仍在");
    await first.getByRole("button", { name: "按本场成长 · 青屿" }).click();
    await expect(p.locator(".growthFunds")).toContainText("剩余 1 / 1");
    await p
      .locator(".growthItem")
      .getByLabel("给研习项目 · 记录分配点数")
      .fill("1");
    await expect(p.locator(".growthFunds")).toContainText("已用 1 点");
    await click("确认成长为 V2");
    await expect(p.locator(".roleCover")).toContainText("正式版 V2");
    await click("返回工作区", "角色仓库", "备份角色");
    const grown = await download("完整备份（含规则包）");
    assert.equal(read(grown, "manifest").specVersion, "0.7.0");
    assert.deepEqual(
      read(grown, "character").advances[0].campaign,
      read(unzipSync(files["角色/首场已成长-V2.trpgchar"]), "character")
        .advances[0].campaign,
    );
    assert.equal(
      read(grown, "snapshot/summary").values.note,
      before.values.note + 1,
    );
    assert.deepEqual(errors, []);
    console.log(
      "旧版读回原角色，新版保留战役成员和本机日志、追加场次并按首场额度成长为 V2",
    );
  }
  if (previous === "0.3.0-alpha.7" && previewVersion(version).stage >= 3) {
    await back();
    const files = unzipSync(
      readFileSync("output/studio/成长检定对照-" + version + ".zip"),
    );
    const send = async (control, path) => {
      assert.ok(files[path], path);
      await p.getByLabel(control).setInputFiles({
        name: path.split("/").at(-1),
        mimeType: "application/zip",
        buffer: Buffer.from(files[path]),
      });
    };
    const visit = (label) =>
      p.goto(new URL("/?checks=" + label + "#/characters", p.url()).href);
    const author = "作者/观星手记.trpgproject";
    const role = "角色/已取消并保留检定.trpgchar";
    const rules = unzipSync(files[role]);
    const read = (archive, key) =>
      JSON.parse(strFromU8(archive[key + ".json"]));
    await send("选择工程或 MOD", author);
    await expect(p.locator(".importNotice")).toContainText(
      /规约版本.*本版最高支持 0\.2\.26/,
    );
    await expect(button("导入修复副本")).toHaveCount(0);
    await expect(p.locator(".projectOpen")).toHaveCount(1);
    await visit("previous");
    await expect(button("导入角色")).toBeEnabled();
    await send("角色档文件", role);
    await expect(p.getByRole("alert")).toContainText("角色档版本或清单不匹配");
    await expect(p.locator(".openSheet")).toHaveCount(0);

    await serve(version);
    await run();
    assert.deepEqual(await exportCases(), after);
    await back();
    await send("选择工程或 MOD", author);
    const { def } = (await project())["project.json"];
    assert.equal(def.manifest.specVersion, "0.2.27");
    assert.equal(def.rules.growth.targets[0].check.gain, "1d6");
    await click("试跑", "试跑案例");
    await expect(button("导入案例")).toBeEnabled();
    await send("选择案例文件", "作者/成卡案例.trpgtests");
    await expect(rows).toHaveCount(1);
    await click("带入试跑", "试算成长");
    await p.getByLabel("指定试算骰面").check();
    await p.getByLabel("试算骰面序列").fill("9 9");
    await click("检定 · 旅人素质 · 灵感", "检定 · 研习项目 · 调查");
    await expect(p.locator(".growthReceipt")).toContainText(
      /灵感 未通过.*调查 未通过/,
    );
    await click("结束试算", "试跑案例", "全部复测");
    await expect(rows.locator("span")).toHaveText("一致");
    await click("关闭试跑案例", "返回编辑器", "返回工程列表");
    await visit("current");
    await expect(button("导入角色")).toBeEnabled();
    await send("角色档文件", role);
    await click("确认导入副本", "备份角色");
    const restored = await download("完整备份（含规则包）");
    assert.equal(read(restored, "manifest").specVersion, "0.6.0");
    for (const path of [
      "dependencies",
      "character",
      "snapshot/summary",
      "state/flow",
    ])
      assert.deepEqual(read(restored, path), read(rules, path));
    await p.locator(".openSheet").click();
    await click("角色成长");
    await expect(p.locator(".growthCheck").first()).toContainText(
      "1d100 [76] = 76",
    );
    await expect(button("检定 · 旅人素质 · 灵感")).toHaveCount(0);
    await click("确认成长为 V2");
    await expect(p.locator(".roleCover")).toContainText("正式版 V2");
    await click("返回工作区", "角色仓库", "备份角色");
    const saved = await download("完整备份（含规则包）");
    assert.deepEqual(
      read(saved, "character").advances[0].entries.map((e) => e.check),
      read(rules, "state/flow").reserved,
    );
    assert.equal(read(saved, "snapshot/summary").values.insight, 13);
    assert.equal(read(saved, "snapshot/summary").values.note, 35);
    assert.deepEqual(errors, []);
    console.log("旧版拒绝未知检定规约与待用骰面，新版复测和正式恢复沿用原值");
  }
  if (previous === "0.3.0-alpha.6" && previewVersion(version).stage >= 3) {
    await back();
    const files = unzipSync(
      readFileSync("output/studio/扩展组合对照-" + version + ".zip"),
    );
    const input = async (control, path) => {
      assert.ok(files[path], path);
      await p
        .getByLabel(control)
        .setInputFiles({
          name: path.split("/").at(-1),
          mimeType: "application/zip",
          buffer: Buffer.from(files[path]),
        });
    };
    const character = "对照/青屿-V1.trpgchar";
    const previousRole = unzipSync(files[character]);
    const visit = (label) =>
      p.goto(new URL("/?extensions=" + label + "#/characters", p.url()).href);
    const read = (content, file) =>
      JSON.parse(strFromU8(content[file + ".json"]));
    await input("选择工程或 MOD", "作者/基础工程.trpgproject");
    await expect(p.locator(".importNotice")).toContainText(
      /规约版本.*本版最高支持 0\.2\.25/,
    );
    await expect(button("导入修复副本")).toHaveCount(0);
    await expect(p.locator(".projectOpen")).toHaveCount(1);
    await visit("previous");
    await expect(button("导入角色")).toBeEnabled();
    await input("角色档文件", character);
    await expect(p.getByRole("alert")).toContainText("角色档版本或清单不匹配");
    await expect(p.locator(".openSheet")).toHaveCount(0);

    await serve(version);
    await run();
    assert.deepEqual(await exportCases(), after);
    await back();
    await input("选择工程或 MOD", "作者/基础工程.trpgproject");
    const { def } = (await project())["project.json"];
    assert.equal(def.manifest.specVersion, "0.2.26");
    assert.equal(def.tables.collections[1].extensions.base, true);
    await click("试跑", "试跑案例");
    await expect(button("导入案例")).toBeEnabled();
    await input("选择案例文件", "作者/四条路线.trpgtests");
    await expect(rows).toHaveCount(4);
    await click("全部复测");
    await expect(p.locator(".caseCounts")).toContainText("未复测 0");
    assert.deepEqual(
      await rows.locator("span").allTextContents(),
      Array(4).fill("一致"),
    );
    await click("关闭试跑案例", "返回编辑器", "返回工程列表");
    await visit("current");
    await expect(button("导入角色")).toBeEnabled();
    await input("角色档文件", character);
    await click("确认导入副本", "备份角色");
    const restored = await download("完整备份（含规则包）");
    assert.equal(read(restored, "manifest").specVersion, "0.5.0");
    for (const path of [
      "dependencies",
      "character",
      "snapshot/summary",
      "state/flow",
    ])
      assert.deepEqual(read(restored, path), read(previousRole, path));
    assert.deepEqual(
      restored["mods/base.trpgmod"],
      previousRole["mods/base.trpgmod"],
    );
    await click("规则库");
    await input("规则包文件", "对照/选港口房规-1.2.0.trpgmod");
    await click("确认安装", "角色仓库");
    await p.locator(".openSheet").click();
    await click("预览新版规则");
    await expect(p.locator(".migrationChanges")).toContainText(
      /测绘 · 最终值\s*8\s*9/,
    );
    await click("创建新版副本");
    await expect(p.locator(".roleCover")).toContainText("v1.2.0");
    await click("返回工作区", "角色仓库");
    await expect(p.locator(".openSheet")).toHaveCount(2);
    await button("备份角色").first().click();
    const copied = await download("完整备份（含规则包）");
    const oldLock = read(restored, "dependencies")[0],
      newLock = read(copied, "dependencies")[0];
    assert.equal(newLock.id, oldLock.id);
    assert.equal(newLock.recipe.base.version, "1.2.0");
    assert.deepEqual(newLock.recipe.layers, oldLock.recipe.layers);
    assert.deepEqual(newLock.recipe.resolutions, oldLock.recipe.resolutions);
    assert.notEqual(
      read(restored, "manifest").characterId,
      read(copied, "manifest").characterId,
    );
    assert.deepEqual(errors, []);
    console.log(
      "旧版拒绝 0.2.26 工程和 0.5.0 角色档并保留原案例。新版 4 条原版路线、组合完整备份、升级后的来源和冲突选择全部一致",
    );
  }
  if (previous === "0.3.0-alpha.4" && previewVersion(version).stage >= 3) {
    await back();
    const files = unzipSync(
      readFileSync("output/studio/角色成长对照-" + version + ".zip"),
    );
    const visit = (name, route) =>
      p.goto(new URL("/?test=" + name + "#/" + route, p.url()).href);
    const upload = (control, dir, name) =>
      p
        .getByLabel(control)
        .setInputFiles({
          name,
          mimeType: "application/zip",
          buffer: Buffer.from(files[dir + "/" + name]),
        });
    const old = "1.0.0",
      newer = "1.4.0",
      folder = "渡口行记";
    const entry = (v) =>
      p.locator(".openSheet").filter({ hasText: folder + " · v" + v });
    const card = p.locator(".characterCard");
    const record = async (v) => {
      await entry(v)
        .locator("..")
        .getByRole("button", { name: "备份角色" })
        .click();
      const content = await download("完整备份（含规则包）");
      const read = (key) => JSON.parse(strFromU8(content[key + ".json"]));
      const { version, specVersion, characterId } = read("manifest");
      return {
        version,
        specVersion,
        characterId,
        role: read("character"),
        summary: read("snapshot/summary"),
        flow: read("state/flow"),
        history: content["history/versions.json"]
          ? read("history/versions")
          : null,
        lock: read("dependencies"),
        rules: content["mods/base.trpgmod"],
      };
    };
    await upload("选择工程或 MOD", folder, "作者工程.trpgproject");
    await expect(p.locator(".importNotice")).toContainText(
      /规约版本.*本版最高支持 0\.2\.23/,
    );
    await expect(button("导入修复副本")).toHaveCount(0);
    await expect(p.locator(".projectOpen")).toHaveCount(1);
    await visit("old-player", "characters");
    await expect(button("导入角色")).toBeEnabled();
    await upload("角色档文件", folder, "完成对照-V2.trpgchar");
    await expect(p.getByRole("alert")).toContainText("角色档版本或清单不匹配");
    await expect(p.locator(".openSheet")).toHaveCount(0);
    await upload("角色档文件", folder, "迁移用-旧版角色.trpgchar");
    await click("确认导入副本");
    const before = await record(old);
    assert.equal(before.version, 1);
    await entry(old).click();
    await expect(card).toContainText(/传译\s*8/);
    await expect(button("角色成长")).toHaveCount(0);

    await serve(version);
    const exercise = "观星手记-需用完";
    await upload("选择工程或 MOD", exercise, "作者工程.trpgproject");
    const { def } = (await project())["project.json"];
    assert.equal(def.manifest.specVersion, "0.2.24");
    assert.equal(def.rules.growth.label, "见闻");
    await click("试跑", "试跑案例");
    await expect(button("导入案例")).toBeEnabled();
    await upload("选择案例文件", exercise, "成卡案例.trpgtests");
    await expect(rows).toHaveCount(1);
    await click("带入试跑", "试算成长", "给旅人素质 · 灵感分配至上限");
    await expect(button("试算后导出 PDF")).toBeDisabled();
    await click("给研习项目 · 记录分配至上限");
    await expect(button("试算后导出 PDF")).toBeEnabled();
    await expect(p.locator(".growthReview")).toContainText("补分 +4");
    await click("结束试算", "试跑案例", "全部复测");
    await expect(rows.locator("span")).toHaveText("一致");
    await click("关闭试跑案例", "返回编辑器", "返回工程列表");
    await visit("new-player", "rules");
    await expect(button("导入规则包")).toBeEnabled();
    await upload("规则包文件", folder, "成长规则.trpgmod");
    await click("确认安装", "角色仓库");
    await entry(old).click();
    await click("预览新版规则", "创建新版副本");
    await expect(card).toContainText(/传译\s*10/);
    await click("角色成长", "给传译分配至上限");
    await expect(button("确认成长为 V2")).toBeEnabled();
    await p.reload();
    await expect(p.locator(".growthReview")).toContainText(
      /向导 · 最终值\s*7\s*8/,
    );
    await click("确认成长为 V2");
    await expect(card).toContainText(/传译\s*15/);
    await click("返回工作区", "角色仓库");
    const afterGrowth = await record(newer);
    assert.notEqual(afterGrowth.characterId, before.characterId);
    assert.equal(afterGrowth.version, 2);
    assert.equal(afterGrowth.specVersion, "0.4.0");
    assert.equal(afterGrowth.history.ancestors.length, 1);
    assert.equal(
      afterGrowth.history.ancestors[0].draft.snapshot.values.interpret,
      10,
    );
    assert.equal(afterGrowth.role.advances[0].entries[0].paid, 5);
    assert.deepEqual(
      afterGrowth.role.purchases,
      afterGrowth.history.ancestors[0].draft.purchases,
    );
    assert.deepEqual(await record(old), before);
    await serve(previous);
    await visit("downgrade", "characters");
    assert.deepEqual(await record(old), before);
    await entry(old).click();
    await expect(card).toContainText(/向导\s*5/);
    await serve(version);
    await visit("return", "characters");
    assert.deepEqual(await record(newer), afterGrowth);
    await entry(newer).click();
    await expect(card).toContainText(/向导\s*8/);
    await expect(p.locator(".growthLog")).toContainText("成长记录 · 1 次");
    assert.deepEqual(errors, []);
    console.log(
      channel,
      "旧版拒绝未知成长规约和角色档，新版试算补分后原案例一致，迁移与成长副本跨版本回读通过",
    );
  }
  if (previous === "0.3.0-alpha.3" && previewVersion(version).stage >= 3) {
    // Write the source character with the preceding player, without
    // importing any character data or opening the user's real origin.
    await back();
    const packages = unzipSync(
      readFileSync("output/studio/渡口行记-角色迁移对照-" + version + ".zip"),
    );
    const visit = (name, route) =>
      p.goto(new URL("/?test=" + name + "#/" + route, p.url()).href);
    const install = async (v) => {
      const name = "渡口行记-" + v + ".trpgmod";
      await expect(button("导入规则包")).toBeEnabled();
      await p.getByLabel("规则包文件").setInputFiles({
        name,
        mimeType: "application/zip",
        buffer: Buffer.from(packages[name]),
      });
      await click("确认安装");
      await expect(p.getByRole("dialog")).toHaveCount(0);
    };
    const entry = (v) =>
      p.locator(".openSheet").filter({ hasText: "渡口行记 · v" + v });
    const card = p.locator(".characterCard");
    const open = "预览新版规则",
      make = "创建新版副本",
      yes = "确认并返回";
    async function record(v) {
      await entry(v)
        .locator("..")
        .getByRole("button", { name: "备份角色" })
        .click();
      const bytes = await download("完整备份（含规则包）");
      assert.deepEqual(
        bytes["mods/base.trpgmod"],
        packages["渡口行记-" + v + ".trpgmod"],
      );
      const read = (path) => JSON.parse(strFromU8(bytes[path + ".json"]));
      const { characterId, version } = read("manifest");
      assert.equal(version, 1);
      return {
        characterId,
        role: read("character"),
        lock: read("dependencies"),
        summary: read("snapshot/summary"),
        flow: read("state/flow"),
      };
    }
    const before = "1.0.0",
      after = "1.3.0";
    await visit("write", "rules");
    await install(before);
    await click("开始车卡");
    await p.getByRole("textbox", { name: "姓名" }).fill("青屿");
    await click("打开子流程 · 行前准备");
    await p.getByRole("textbox", { name: /旅途代号/ }).fill("青鹭");
    await click("下一步", "打开子流程 · 沿途交流");
    for (const title of ["海湾语", "河谷语", "沙原语"])
      await p.getByRole("button", { name: new RegExp("^" + title) }).click();
    await click(yes, "下一步");
    await p.getByLabel("给传译分配点数").fill("2");
    await p.getByLabel("给向导分配点数").fill("1");
    await click(yes, "下一步", "保存角色");
    await expect(card).toContainText(/传译\s*8/);
    await click("返回工作区", "角色仓库");
    const source = await record(before);
    await click("规则库");
    await install(after);
    await click("角色仓库");
    await entry(before).click();
    await expect(card).toContainText(/向导\s*5/);
    await expect(button(open)).toHaveCount(0);
    await serve(version);
    await visit("preview", "characters");
    await entry(before).click();
    await click(open);
    await expect(button(make)).toBeEnabled();
    await click("取消", "返回工作区", "角色仓库");
    await expect(p.locator(".openSheet")).toHaveCount(1);
    assert.deepEqual(await record(before), source);
    await entry(before).click();
    await click(open, make);
    await expect(card).toContainText(/传译\s*10/);
    await expect(card).toContainText(/向导\s*7/);
    await click("返回工作区", "角色仓库");
    const copy = await record(after);
    assert.notEqual(copy.characterId, source.characterId);
    assert.deepEqual(
      copy.role.purchases.map((r) => r.charges[0].delta),
      [2, 1],
    );
    assert.deepEqual(copy.role.ledger, source.role.ledger);
    assert.deepEqual(copy.role.picks, source.role.picks);
    await serve(previous);
    await visit("reopen", "characters");
    await expect(p.locator(".openSheet")).toHaveCount(2);
    for (const [v, payload] of [
      [before, source],
      [after, copy],
    ]) {
      assert.deepEqual(await record(v), payload);
      await entry(v).click();
      await expect(card).toContainText(v === before ? /传译\s*8/ : /传译\s*10/);
      await expect(card).toContainText(
        v === before ? "剩余 0 / 6" : "剩余 3 / 6",
      );
      await click("返回工作区", "角色仓库");
    }
    assert.deepEqual(errors, []);
    console.log(
      channel,
      "旧版从空白角色完成两层子流程，新版取消迁移后与原档一致，创建独立副本后回旧版核对两份存档和原包通过",
    );
  }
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
  if (bound || nested) {
    await back();
    await serve(version);
    await chooseExercise(p, "原工程.trpgproject");
    const { def } = (await project())["project.json"];
    assert.equal(def.manifest.specVersion, bound ? "0.2.25" : "0.2.23");
    assert.equal(def.flows.subflows[0].free, true);
    if (bound) {
      assert.equal(def.flows.instances[0].template, "morning");
      assert.deepEqual(
        def.flows.instances[0].bindings.map((b) => b.to),
        ["duskNote", "duskTask", "duskStudy"],
      );
      assert.deepEqual(def.pages[0].subflows, ["morning", "evening"]);
      assert.deepEqual(def.pages[1].subflows, ["tour"]);
    } else {
      assert.equal(def.flows.subflows[0].steps[1].bind, "local");
      assert.deepEqual(def.pages[0].subflows, def.pages[1].subflows);
    }
    await click("试跑", "试跑案例");
    await expect(button("导入案例")).toBeEnabled();
    await chooseExercise(p, "路线.trpgtests");
    await expect(rows).toHaveCount(4);
    await click("全部复测");
    await expect(p.locator(".caseCounts")).toContainText("未复测 0");
    assert.deepEqual(
      await rows.locator("span").allTextContents(),
      Array(4).fill("一致"),
    );
    if (bound) {
      await click("中途停点 · 暮港选任务", "带入试跑");
      await expect(p.locator(".callHeading")).toContainText("暮港登记");
      await expect(p.locator("aside")).toContainText(/灯塔外的浅滩.*潮水向东/);
      await p.getByRole("button", { name: /^领航/ }).click();
      await click("下一步");
      await p.getByLabel("给航行分配点数").fill("3");
      await click("确认并返回", "下一步");
    } else {
      await click("中途停点 · 已选两门语言", "带入试跑");
      await expect(p.locator(".callHeading")).toContainText("沿途交流");
      await expect(p.locator("aside")).toContainText(/海湾语.*河谷语/);
      await expect(button("确认并返回")).toBeDisabled();
      await p.getByRole("button", { name: /^山岭语/ }).click();
      await click("确认并返回", "下一步");
      await p.getByLabel("给传译分配点数").fill("3");
      await click("确认并返回", "下一步");
      await expect(p.locator(".allocation")).toContainText("0 / 6");
    }
    await click("完成试跑");
    await expect(p.getByText("试跑完成")).toBeVisible();
    await click("返回编辑器", "返回工程列表");
    await expect(p.locator(".projectOpen")).toHaveCount(2);
    assert.deepEqual(errors, []);
    console.log(
      bound
        ? "旧版拒绝导入 0.2.25 并保留旧工程，新版 4 条路线一致，从暮港停点继续完成两站登记"
        : "旧版拒绝导入 0.2.23 并保留旧工程，新版共享入口与 4 条路线一致，带入已选两门语言的停点后完成试跑",
    );
  }
  if (exercises && !nested && !bound) {
    await back();
    await serve(version);
    await chooseExercise(p, "原工程.trpgproject");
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
    await chooseExercise(p, "路线.trpgtests");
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
  }
  if (exercises) {
    // Use the preceding application's real player UI to start an unfinished
    // account. Preserve the original rule bytes throughout the round trip.
    await serve(previous);
    const home = (name) => p.goto(new URL("/?test=" + name, p.url()).href);
    await home("start");
    await click("规则库");
    const chooser = p.waitForEvent("filechooser");
    await click("导入规则包");
    const example = bound
      ? "10 可复用子流程/渡口行记.trpgmod"
      : nested
        ? "09 按选择启用点数池/旅团调令.trpgmod"
        : "08 最终值预算与动态上下限/观星手记.trpgmod";
    const journal = exercises[example];
    assert.ok(journal);
    await (
      await chooser
    ).setFiles({
      name: example.split("/")[1],
      mimeType: "application/zip",
      buffer: Buffer.from(journal),
    });
    await click("确认安装", "开始车卡");
    await p.getByRole("textbox", { name: "姓名", exact: true }).fill("归舟");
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

    let finished;
    if (bound) {
      const card = p.locator(".callHeading");
      await click("打开子流程 · 行前准备");
      await p.getByRole("textbox", { name: /旅途代号/ }).fill("青鹭");
      await click("下一步", "打开子流程 · 沿途交流");
      for (const name of ["海湾语", "河谷语"])
        await p.getByRole("button", { name: new RegExp("^" + name) }).click();
      await expect(button("确认并返回")).toBeDisabled();
      const before = await saved();
      assert.deepEqual(
        before.path.subflow.frames.map((f) => f.flow),
        ["prepare", "local"],
      );
      await serve(version);
      await home("resume");
      await click("继续车卡");
      await expect(card).toContainText("沿途交流");
      await expect(button("确认并返回")).toBeDisabled();
      assert.deepEqual(await saved(), before);
      await home("finish");
      await click("继续车卡");
      await p.getByRole("button", { name: /^沙原语/ }).click();
      await click("确认并返回", "下一步");
      await p.getByLabel("给传译分配点数").fill("3");
      await click("确认并返回", "下一步", "保存角色");
      await expect(p.locator(".characterCard")).toContainText("沙原语");
      finished = await saved();
      assert.equal(finished.path.subflow, undefined);
      assert.deepEqual(finished.character.picks.languages, [
        "coast",
        "river",
        "sand",
      ]);
    } else if (nested) {
      const group = (name) => p.getByRole("group", { name, exact: true });
      const special = group("专修点");
      const common = group("通用点").getByLabel("给勘察分配点数");
      const hours = group("工时");
      await p.getByRole("button", { name: /^勘察员/ }).click();
      await click("下一步");
      await common.fill("2");
      await special.getByLabel("给勘察分配点数").fill("2");
      await special.getByLabel("给记录分配点数").fill("1");
      await expect(hours).toContainText("0 / 4");
      await click("上一步");
      await p.getByRole("button", { name: /^记录员/ }).click();
      await click("下一步");
      await expect(special).toContainText("暂留「工时」4 点");
      const oldDraft = await saved();
      assert.equal(oldDraft.character.purchases.length, 3);
      assert.equal(oldDraft.character.choiceChanges.length, 2);
      assert.deepEqual(oldDraft.snapshot.suspended, ["special"]);
      await serve(version);
      await home("resume");
      await click("继续车卡");
      await expect(special).toContainText("暂留「工时」4 点");
      await expect(hours).toContainText("0 / 4");
      assert.deepEqual(await saved(), oldDraft);
      await home("refund");
      await click("继续车卡", "退回「专修点」全部投入");
      await expect(hours).toContainText("4 / 4");
      await expect(common).toHaveValue("2");
      await group("文书点").getByLabel("给记录分配点数").fill("1");
      await expect(hours).toContainText("2 / 4");
      await click("下一步", "保存角色");
      await expect(p.locator(".characterCard")).toContainText("记录员");
      finished = await saved();
      assert.deepEqual(
        finished.character.purchases.slice(0, 3),
        oldDraft.character.purchases,
      );
      assert.equal(
        finished.character.purchases.filter((x) => x.release).length,
        2,
      );
      assert.deepEqual(
        finished.character.choiceChanges,
        oldDraft.character.choiceChanges,
      );
    } else {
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
      finished = await saved();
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
    }
    await serve(previous);
    await home("read");
    await p.getByRole("button", { name: /归舟/ }).first().click();
    await expect(p.locator(".characterCard")).toContainText(
      bound ? "沙原语" : nested ? "记录员" : "抄录员",
    );
    assert.deepEqual(await saved(), finished);
    assert.deepEqual(errors, []);
    console.log(
      channel,
      bound
        ? "旧版两层子流程草稿、已选两项和规则包原样恢复，选完第三项并成卡，旧版回读一致"
        : nested
          ? "旧版暂留 4 点工时的草稿原样恢复，退回后保留通用点并成卡，旧版回读核对一致"
          : "旧版欠 8 点的草稿在新版原样恢复，修正后回旧版核对规则包、角色、路径和快照一致",
    );
  }
} finally {
  await Promise.all([browser.close(), stop()]);
}
