import { strict as assert } from "node:assert";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { previewVersion, releaseBase } from "./versions.mjs";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { createServer as createVite } from "vite";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { unzipSync, zipSync } from "fflate";
import { chromium, expect } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { checkTableRolls } from "./verify-table-rolls.mjs";
import { checkCharacterCard } from "./verify-character-card.mjs";
import { checkFormBatch } from "./verify-form-batch.mjs";

const hash = (b) => createHash("sha256").update(b).digest("hex");
const read = readFileSync;
const version = JSON.parse(read("package.json")).version;
const release = "output/studio/release/";
const prefix = releaseBase(version) + "-";
mkdirSync("tmp", { recursive: true });
const root = mkdtempSync(resolve("tmp/smoke-"));
const local = "http://127.0.0.1:17321/";
const log = [];
function record(s) {
  log.push(s);
  console.log(s);
}
function extract(platform, folder) {
  const file = prefix + platform + ".zip";
  const zip = read(release + file);
  assert(
    read(release + "SHA256SUMS", "utf8")
      .split("\n")
      .includes(hash(zip) + "  " + file),
  );
  const entries = unzipSync(zip);
  const dir = join(root, folder);
  for (const [name, data] of Object.entries(entries)) {
    assert(
      !name.includes(":") &&
        !name.includes("\\") &&
        !name.startsWith("/") &&
        !name.split("/").includes(".."),
    );
    const path = join(dir, name);
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, data);
    if (name !== "SHA256SUMS")
      assert(
        Buffer.from(entries.SHA256SUMS)
          .toString()
          .split("\n")
          .includes(hash(data) + "  " + name),
      );
  }
  record(file + " SHA256 " + hash(zip));
  return dir;
}
const win = extract("windows-x64", "工坊 M" + previewVersion(version).stage);
const site = extract("static", "web");
const exe = join(win, "车卡工坊.exe");
const nginx = resolve(
  process.env.TCW_NGINX || "tmp/toolchain/nginx-1.28.3/nginx.exe",
);
const fresh = join(root, "restore.trpgchar");

function start(executable, args, cwd) {
  const child = spawn(executable, args, { cwd, windowsHide: true });
  let output = "";
  child.stdout.on("data", (x) => (output += x));
  child.stderr.on("data", (x) => (output += x));
  child.stdin.on("error", () => {});
  const closed = once(child, "close").then(([code]) => code);
  return { child, closed, output: () => output };
}
async function wait(proc, ready) {
  for (let i = 0; i < 100; i++) {
    if (proc.child.exitCode !== null)
      throw Error("Process stopped: " + proc.output());
    if (await ready()) return;
    await delay(100);
  }
  throw Error("Process not ready: " + proc.output());
}
const launch = () =>
  start(exe, ["--stdio", ...(process.env.TCW_TRAY ? ["--tray"] : [])], root);
async function portable(fn) {
  const proc = launch();
  try {
    await wait(proc, () => proc.output().includes("READY " + local));
    await fn();
  } finally {
    proc.child.stdin.end();
    const timeout = setTimeout(() => proc.child.kill(), 6000);
    const code = await proc.closed;
    clearTimeout(timeout);
    assert.equal(code, 0, proc.output());
  }
}
async function occupied() {
  const server = createServer((c) => {
    c.end();
  });
  server.listen(17321, "127.0.0.1");
  await once(server, "listening");
  try {
    const proc = launch();
    proc.child.stdin.end();
    assert.equal(await proc.closed, 1);
    assert.match(proc.output(), /17321.*占用/);
    assert.doesNotMatch(proc.output(), /OPEN|READY/);
    record(
      "OPS-02 occupied port rejected; no alternative address or browser launch",
    );
  } finally {
    server.close();
  }
}
const click = (p, name) => p.getByRole("button", { name }).click();
async function checkStudioPaper(p) {
  await p
    .locator(".studioRail")
    .getByRole("button", { name: "PDF 映射" })
    .click();
  await expect(p.locator(".mapWidget")).toHaveCount(6);
  await click(p, "纸面字段 Hero.Name");
  const row = p.getByLabel("绑定 Hero.Name", { exact: true });
  await expect(row).toBeInViewport();
  await expect(row).toHaveValue("name");
  await row.selectOption("");
  await expect(p.locator(".mapProgress")).toContainText("5 / 6");
  await click(p, "撤销");
  await expect(row).toHaveValue("name");
}
async function checkGraded(p) {
  const press = (name) => p.getByRole("button", { name, exact: true }).click();
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await press("返回工程列表");
  await press("从模板新建");
  await press("选择通用 · 分段购点");
  await press("用此模板创建");
  await press("计算与条件");
  await press("设置购点价格");
  await expect(p.getByRole("dialog")).toContainText("共花费 6 点");
  await press("取消");
  await press("批量换算");
  const convert = p.getByRole("dialog", { name: "批量换算" });
  await convert.getByLabel("基准值").fill("3");
  await convert.getByLabel("每档点数").fill("2");
  await press("生成 2 项");
  await press("试跑");
  await p.getByLabel("姓名").fill("青槐");
  await click(p, "观星员");
  await press("掷骰");
  await press("下一步");
  const input = p.getByLabel("给研习项目 · 调查购买等级");
  await input.fill("4");
  await press("给研习项目 · 记录分配至上限");
  await expect(p.locator(".relatedTotals b")).toHaveText(["2", "0"]);
  await expect(p.locator(".allocation")).toContainText("0 / 8");
  await expect(p.locator(".skill").first()).toContainText("＝ 7");
  await input.fill("1");
  await expect(p.locator(".relatedTotals b")).toHaveText(["0", "0"]);
  await expect(p.locator(".allocation")).toContainText("5 / 8");
  await p.locator(".priceLog summary").click();
  await expect(p.locator(".priceLog li").first()).toContainText("返还 5 点");
  record(
    "Graded template, price preview, batch conversions, purchase and cross-tier refund passed",
  );
  await press("返回编辑器");
  await press("返回工程列表");
  await checkTableRolls(p);
  await checkCharacterCard(p);
  await checkFormBatch(p);
  record(
    "Per-table rolls, roll-funded pool, final-value budgets, conditional limits and refunds, conditional pools with held charges and reactivation, reusable nested steps with cross-page cancellation, character card, final checks, branch changes, spotlight, dice lookup, multi-source budgets, joint purchases, grouped charges, linked lists, category quotas, mutual exclusions, choice prerequisites, numeric thresholds, tagged dice, finite decks, weighted draws, single-card exchanges, saved trial cases, project diagnostics and recovery, PDF component batches and paged character cards, local install from trial and version comparison passed",
  );
}
async function session(channel, profile, url, width, fn) {
  const context = await chromium.launchPersistentContext(join(root, profile), {
    channel,
    headless: true,
    viewport: { width, height: 844 },
    ignoreHTTPSErrors: url.startsWith("https:"),
    serviceWorkers: "block",
  });
  const external = [];
  const seen = new Set();
  try {
    await context.route("**/*", (route) => {
      const u = new URL(route.request().url());
      if (u.protocol === "blob:" || u.protocol === "data:")
        return route.continue();
      if (u.origin !== new URL(url).origin) {
        external.push(u.origin);
        return route.abort();
      }
      seen.add(u.pathname);
      return route.continue();
    });
    const page = context.pages()[0];
    page.setDefaultTimeout(12000);
    await page.goto(url);
    await fn(page, seen);
    assert.deepEqual(external, []);
    record(
      channel +
        " " +
        context.browser()?.version() +
        " " +
        url +
        " " +
        width +
        "px; " +
        seen.size +
        " local paths, no external requests",
    );
  } finally {
    await context.close();
  }
}
async function checkPdf(p, seen, name, total, wide = false) {
  const file = join(root, name + ".pdf");
  await click(p, "导出可填 PDF");
  await expect(p.getByRole("button", { name: /导出选项/ })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  const save = p.waitForEvent("download");
  await click(p, "下载 PDF");
  assert((await save).suggestedFilename().startsWith(name + "-"));
  await (await save).saveAs(file);
  const form = (await PDFDocument.load(read(file))).getForm();
  assert.equal(form.getTextField("Hero.Name").getText(), name);
  assert.equal(form.getTextField("Hero.Inspiration").getText(), String(total));
  assert.equal(form.getTextField("Skill.Observe").getText(), "7");
  assert(form.getCheckBox("Hero.Observer").isChecked());
  assert.equal(
    [...seen].some((x) => x.endsWith("/form.ttf")),
    !wide,
  );
  assert.equal(
    [...seen].some((x) => x.endsWith("/form-wide.ttf")),
    wide,
  );
  record(
    "PDF form verified using " + (wide ? "extended" : "basic") + " font only",
  );
  assert([...seen].some((x) => x.endsWith(".mjs")));
}
async function importRole(p, file, name) {
  await expect(p.getByRole("button", { name: "导入角色" })).toBeEnabled();
  await p.getByLabel("角色档文件").setInputFiles(file);
  await click(p, "确认导入副本");
  await click(p, name);
  await expect(p.getByText("正式版 V1")).toBeVisible();
}
async function createRole(p, name) {
  await click(p, "查看并安装");
  await click(p, "确认安装");
  await click(p, "开始车卡");
  await p.getByLabel("姓名").fill(name);
  await click(p, "掷骰");
  await p.getByText("掷骰记录 · 1 次").waitFor();
  await click(p, "下一步");
  await click(p, "观星员");
  await click(p, "下一步");
  for (let i = 0; i < 4; i++) await click(p, "增加观测");
  for (let i = 0; i < 2; i++) await click(p, "增加记录");
  await click(p, "下一步");
  await click(p, "保存角色");
  await expect(p.getByText("正式版 V1")).toBeVisible();
  await expect(p.locator(".skillChoice strong")).toHaveText(["7", "3"]);
  return p.locator(".dieList b").allTextContents();
}

await occupied();
for (const file of ["form.ttf", "form-wide.ttf"]) {
  const formFile = join(win, "app", file);
  const font = read(formFile);
  writeFileSync(formFile, "damaged");
  const broken = launch();
  broken.child.stdin.end();
  assert.equal(await broken.closed, 1);
  assert(broken.output().includes(file));
  writeFileSync(formFile, font);
  record("Modified " + file + " refused, clean copy restored");
}
let faces;
await portable(async () => {
  const again = launch();
  again.child.stdin.end();
  assert.equal(await again.closed, 0);
  assert.match(again.output(), /REUSED/);
  for (const file of [
    "SHA256SUMS",
    "app-manifest.json",
    "示例/林澈-V1.trpgchar",
    "mods/说明.txt",
  ])
    assert.equal((await fetch(local + file)).status, 404);
  await session("chrome", "persistent", local + "#/rules", 390, async (p) => {
    faces = await createRole(p, "山岚");
    assert.equal(faces.length, 3);
  });
});
await portable(async () => {
  await session("chrome", "persistent", local, 390, async (p, seen) => {
    await expect(p.getByText("正式版 V1")).toBeVisible();
    await expect(p.locator(".dieList b")).toHaveText(faces);
    const total = faces.reduce((sum, x) => sum + Number(x), 0);
    await checkPdf(p, seen, "山岚", total);
    await click(p, "返回工作区");
    await click(p, "角色仓库");
    await click(p, "备份角色");
    const backup = p.waitForEvent("download");
    await click(p, "完整备份");
    await (await backup).saveAs(fresh);
  });
  await session("msedge", "fresh", local, 1280, async (p, seen) => {
    await importRole(p, fresh, "山岚");
    await expect(p.locator(".dieList b")).toHaveText(faces);
    await expect(p.locator(".skillChoice strong")).toHaveText(["7", "3"]);
    await click(p, "导出可填 PDF");
    await click(p, "导出选项");
    await click(p, "调整姓名");
    await p.getByLabel("本次导出姓名").fill("蘇瀾·Éva");
    await expect(p.locator(".pdfBottom")).toContainText("扩展字库", {
      timeout: 15000,
    });
    const exported = p.waitForEvent("download");
    await click(p, "下载 PDF");
    const doc = await PDFDocument.load(read(await (await exported).path()));
    assert.equal(doc.getForm().getTextField("Hero.Name").getText(), "蘇瀾·Éva");
    assert(seen.has("/form-wide.ttf"));
    record("Portable extended font and export-only name verified");
    await click(p, "编辑角色");
    await expect(p.getByLabel("姓名")).toHaveValue("山岚");
    await expect(p.getByText("掷骰记录 · 1 次")).toBeVisible();
  });
  record(
    "OPS-01 / A07 Chrome closed and launcher restarted; original rolls preserved, PDF and full backup recovered in fresh Edge",
  );
  const original = read(join(win, "示例/starlight.trpgmod"));
  const files = unzipSync(original);
  const m = JSON.parse(Buffer.from(files["manifest.json"]));
  m.version = "1.1.0";
  m.name = "本机扩展示例";
  files["manifest.json"] = Buffer.from(JSON.stringify(m));
  writeFileSync(join(win, "mods/本地包.trpgmod"), zipSync(files));
  writeFileSync(join(win, "mods/损坏.trpgmod"), "bad");
  const vite = await createVite({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    logLevel: "warn",
  });
  const kit = await (async () => {
    try {
      const { layerKit } = await vite.ssrLoadModule(
        "/examples/cases/layers.ts",
      );
      return await layerKit();
    } finally {
      await vite.close();
    }
  })();
  for (const [i, f] of [
    kit.base,
    kit,
    kit.pilots,
    kit.charts,
    kit.house,
  ].entries())
    writeFileSync(join(win, "mods/组合练习" + i + ".trpgmod"), f.bytes);
  await session("msedge", "mods", local + "#/rules", 1280, async (p) => {
    await expect(p.getByText("本机扩展示例", { exact: true })).toBeVisible();
    await expect(p.getByText(/mods 目录中有 1 项/)).toBeVisible();
    const tile = (name) =>
      p
        .locator(".ruleTile")
        .filter({ has: p.getByRole("heading", { name, exact: true }) });
    await tile(kit.base.mod.manifest.name)
      .getByRole("button", { name: "查看并安装" })
      .click();
    await click(p, "确认安装");
    await tile("引航班").getByRole("button", { name: "加入组合" }).click();
    const dialog = p.getByRole("dialog");
    await expect(dialog.getByRole("status")).toContainText("缺少依赖");
    const source = dialog.getByLabel("从预设添加扩展");
    await source.selectOption(kit.charts.lock.digest);
    await expect(
      dialog.getByRole("button", { name: "安装组合" }),
    ).toBeEnabled();
    await source.selectOption(kit.house.lock.digest);
    await dialog.getByRole("radio", { name: /港口房规/ }).check();
    await click(p, "安装组合");
    await expect(
      tile(kit.mod.manifest.name).getByRole("button", { name: "版本详情" }),
    ).toBeVisible();
    record(
      "Portable mods catalog: base, standalone dependencies and locked combination matched",
    );
    await p.getByLabel("搜索规则").fill("本机扩展示例");
    await click(p, "查看并安装");
    await click(p, "确认安装");
    await expect(
      tile("本机扩展示例").getByRole("button", { name: "开始车卡" }),
    ).toBeVisible();
    await p.goto(local + "#/studio");
    await click(p, "从模板新建");
    await click(p, "选择站点预设 · 星灯档案");
    await click(p, "用此模板创建");
    await checkStudioPaper(p);
    const mod = p.waitForEvent("download");
    await click(p, "导出 MOD");
    const file = join(root, "studio.trpgmod");
    await (await mod).saveAs(file);
    assert(unzipSync(read(file))["manifest.json"]);
    await checkGraded(p);
  });
  record(
    "Local mods scan, invalid item warning, explicit installation, offline Studio paper mapping and export passed",
  );
});
if (!existsSync(nginx))
  throw Error("Set TCW_NGINX to the nginx executable for the HTTPS check");
mkdirSync(join(site, "logs"));
mkdirSync(join(site, "temp"));
execFileSync(
  "pwsh",
  ["-NoProfile", "-File", resolve("tests/localhost-cert.ps1")],
  { cwd: site, windowsHide: true },
);
const config = read(join(site, "tcw.conf"), "utf8").replace(
  "/srv/tcw/site/;",
  "site/;",
);
writeFileSync(
  join(site, "test.conf"),
  "daemon off; master_process off; events {} http {server {listen 127.0.0.1:18443 ssl; ssl_certificate test.crt; ssl_certificate_key test.key; " +
    config +
    "\n}}",
);
const flags = ["-p", "./", "-c", "test.conf"];
execFileSync(nginx, [...flags, "-t"], { cwd: site, windowsHide: true });
const web = start(nginx, flags, site);
try {
  const url = "https://127.0.0.1:18443/tcw/";
  await wait(web, () => existsSync(join(site, "logs/nginx.pid")));
  await session("msedge", "static", url + "#/rules", 360, async (p, seen) => {
    await p.reload();
    await expect(
      p.getByRole("heading", { name: "规则库", exact: true }),
    ).toBeVisible();
    const rolled = await createRole(p, "蘇瀾·Éva");
    await p.reload();
    await expect(p.locator(".dieList b")).toHaveText(rolled);
    await checkPdf(
      p,
      seen,
      "蘇瀾·Éva",
      rolled.reduce((n, a) => n + Number(a), 0),
      true,
    );
    await click(p, "返回工作区");
    await click(p, "角色仓库");
    await p.reload();
    await expect(
      p.getByRole("heading", { name: "角色仓库", exact: true }),
    ).toBeVisible();
    assert([...seen].every((x) => x.startsWith("/tcw/")));
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollWidth),
      360,
    );
  });
  await session("chrome", "example", url, 1280, async (p, seen) => {
    await importRole(p, join(site, "示例/林澈-V1.trpgchar"), "林澈");
    await checkPdf(p, seen, "林澈", 12);
    await click(p, "返回工作区");
    await p.locator(".storageHelp summary").click();
    await expect(p.locator(".storageHelp")).toContainText(
      "https://127.0.0.1:18443",
    );
    await p.screenshot({ path: "output/studio/deploy.png", fullPage: true });
    await click(p, "Studio");
    await click(p, "从模板新建");
    await click(p, "选择站点预设 · 星灯档案");
    await click(p, "用此模板创建");
    await expect(p.locator(".graphNode")).toHaveCount(7);
    await p.reload();
    await expect(p.locator(".graphNode")).toHaveCount(7);
    await checkStudioPaper(p);
    await checkGraded(p);
  });
  record(
    "Nginx HTTPS /tcw/ static package, deep links, creation, example restore, PDF and Studio paper mapping passed",
  );
} finally {
  web.child.kill();
  await web.closed;
}
writeFileSync("output/studio/release-check.txt", log.join("\n") + "\n");
