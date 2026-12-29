// Exercise the actual build and static release in a directory that contains no
// sample MODs, template PDFs, test fixtures, catalog entries or character files.
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  cpSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { build, preview } from "vite";
import { chromium, expect } from "@playwright/test";
import { checkTableRolls } from "./verify-table-rolls.mjs";
import { checkCharacterCard } from "./verify-character-card.mjs";
import { checkFormBatch } from "./verify-form-batch.mjs";
import { prepareSite, digest } from "./linux-package.mjs";
mkdirSync("tmp", { recursive: true });
const root = mkdtempSync(resolve("tmp", "empty-catalog-"));
for (const name of [
  "src",
  "scripts/pack.mjs",
  "scripts/release.mjs",
  "scripts/versions.mjs",
  "deployment",
  "vite.config.ts",
  "index.html",
  "package.json",
  "LICENSE",
  "public/logo.png",
  "public/form.ttf",
  "public/form-wide.ttf",
  "public/OFL.txt",
  "public/observatory.svg",
  "public/sea.svg",
  "public/woods.svg",
  "templates/studio.json",
])
  cpSync(name, join(root, name), { recursive: true });
writeFileSync(join(root, "presets.json"), "[]");
writeFileSync(join(root, "public/unlisted.trpgmod"), "unlisted");
const run = (...args) =>
  execFileSync(process.execPath, args, { cwd: root, stdio: "inherit" });
run("scripts/pack.mjs");
await build({ root, logLevel: "error" });
run("scripts/release.mjs", "--static");
const dir = join(root, "output/studio/release");
const filename = readdirSync(dir).find((f) => f.endsWith(".zip"));
const bytes = readFileSync(join(dir, filename));
const pkg = unzipSync(bytes);
const expected = digest(bytes);
for (const manifest of ["SHA256SUMS", "SHA256SUMS-static"])
  assert.equal(
    readFileSync(join(dir, manifest), "utf8"),
    expected + "  " + filename + "\n",
  );
const isolated = prepareSite(
  bytes,
  expected,
  readFileSync("deployment/tcw.conf"),
);
assert.deepEqual(isolated.catalog, []);
assert.equal(unzipSync(isolated.payload)["部署说明.txt"], undefined);
assert.deepEqual(JSON.parse(strFromU8(pkg["site/catalog.json"])), []);
for (const face of ["form.ttf", "form-wide.ttf"])
  assert.ok(readFileSync("public/" + face).equals(pkg["site/" + face]));
assert.ok(!Object.keys(pkg).some((f) => /\.(trpgmod|trpgchar|pdf)$/.test(f)));
assert.ok(!readdirSync(join(root, "dist")).some((f) => f.endsWith(".trpgmod")));
const server = await preview({ root, preview: { host: "127.0.0.1", port: 0 } });
let browser;
try {
  browser = await chromium.launch({
    channel: process.env.TCW_BROWSER ?? "chrome",
  });
  const p = await browser.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("request", (req) => {
    if (req.url().includes(".trpgmod")) errors.push(req.url());
  });
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).click({ timeout: 8000 });
  await p.goto(
    "http://127.0.0.1:" + server.httpServer.address().port + "/#/studio",
  );
  await click("从模板新建");
  await click("选择通用 · 共用选项与多选");
  await click("用此模板创建");
  await click("试跑");
  await p.getByLabel("称呼").fill("试用");
  await p
    .getByRole("group", { name: "首选路线" })
    .getByRole("button", { name: /沿河/ })
    .click();
  await click("下一步");
  await click("完成试跑");
  await click("返回编辑器");
  const result = p.waitForEvent("download");
  await click("导出 MOD");
  const mod = unzipSync(readFileSync(await (await result).path()));
  assert.equal(
    JSON.parse(strFromU8(mod["data/index.json"])).collections[0].rows.length,
    3,
  );
  await click("返回工程列表");
  await click("从模板新建");
  await click("选择通用 · 分段购点");
  await click("用此模板创建");
  await click("计算与条件");
  await click("批量换算");
  const convert = p.getByRole("dialog", { name: "批量换算" });
  await convert.getByLabel("基准值").fill("3");
  await convert.getByLabel("每档点数").fill("2");
  await click("生成 2 项");
  await click("试跑");
  await p.getByLabel("姓名").fill("试用");
  await p.getByRole("button", { name: /观星员/ }).click();
  await click("掷骰");
  await click("下一步");
  await p.getByLabel("给研习项目 · 调查购买等级").fill("4");
  await click("给研习项目 · 记录分配至上限");
  await expect(p.locator(".relatedTotals b")).toHaveText(["2", "0"]);
  await expect(p.locator(".allocation")).toContainText("0 / 8");
  await expect(p.locator(".skill").first()).toContainText("＝ 7");
  await click("完成试跑");
  await click("返回编辑器");
  await click("返回工程列表");
  await checkTableRolls(p);
  await checkCharacterCard(p);
  await checkFormBatch(p);
  await click("新建空白工程");
  await expect(
    p.getByRole("button", { name: "展示页面", exact: true }),
  ).toBeVisible();
  assert.deepEqual(errors, []);
  console.log(
    "Empty catalog passed · build, static ZIP, selection, tiered pricing, linked results, table rolls, roll budgets, final-value budgets, conditional limits and refunds, conditional pools with held charges and reactivation, reusable nested steps with cross-page cancellation, character card, final checks, branching, spotlight, dice lookup, multi-source budgets, joint purchases, grouped charges, linked lists, category quotas, mutual exclusions, choice prerequisites, numeric thresholds, tagged dice, finite decks, weighted draws, single-card exchanges, saved trial cases, project diagnostics and recovery, PDF component batches and paged character cards, local install from trial, version comparison, export and blank project",
  );
} finally {
  await browser?.close();
  await server.close();
}
