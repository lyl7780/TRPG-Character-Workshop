import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { chromium, expect } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { unzipSync, strFromU8 } from "fflate";
import { checkFormBatch } from "./verify-form-batch.mjs";

const button = (p, name) => p.getByRole("button", { name, exact: true });
const press = (p, name) => button(p, name).click();
const fullName = "蘇瀾·Éva";
const note = "南湾 · 木栈桥";
const take = async (p, name) => {
  const [download] = await Promise.all([
    p.waitForEvent("download", { timeout: 15000 }),
    press(p, name),
  ]);
  return {
    name: download.suggestedFilename(),
    buffer: readFileSync(await download.path()),
    mimeType: "application/zip",
  };
};
const readPart = (files, key) => JSON.parse(strFromU8(files[key]));

async function browser(connection, channel, width, fn, record) {
  const { base, domain, pin } = connection;
  const origin = new URL(base).origin;
  // A fresh profile has no user cookies, databases or service workers. Resolve
  // this one test hostname to the local SSH listener only in this browser.
  const context = await chromium.launchPersistentContext("", {
    channel,
    headless: true,
    serviceWorkers: "block",
    viewport: { width, height: 844 },
    args: [
      "--no-proxy-server",
      "--host-resolver-rules=MAP " + domain + " 127.0.0.1, MAP * ~NOTFOUND",
      "--ignore-certificate-errors-spki-list=" + pin,
    ],
  });
  const issues = [],
    paths = new Set();
  try {
    await context.route("**/*", (route) => {
      const request = route.request(),
        u = new URL(request.url());
      if (["data:", "blob:"].includes(u.protocol)) return route.continue();
      if (
        u.origin !== origin ||
        !(u.pathname === "/tcw" || u.pathname.startsWith("/tcw/")) ||
        request.method() !== "GET" ||
        u.search
      ) {
        issues.push("非站点资源请求或非 GET 请求");
        return route.abort();
      }
      paths.add(u.pathname);
      return route.continue();
    });
    const p = context.pages()[0];
    p.on("pageerror", (e) => issues.push(e.message));
    p.on("response", (r) => {
      if (r.status() >= 400)
        issues.push(String(r.status()) + " " + new URL(r.url()).pathname);
    });
    p.setDefaultTimeout(90000);
    await fn(p, paths);
    assert.deepEqual(issues, []);
    record(
      channel +
        " " +
        context.browser().version() +
        " · " +
        paths.size +
        " 个站内路径，无跨站或写入请求",
    );
  } finally {
    await context.close();
  }
}

async function pageAt(p, url) {
  await p.goto(url);
  await p.reload();
  assert(
    await p.evaluate(
      () => window.isSecureContext && !!crypto.subtle && !!navigator.locks,
    ),
  );
  assert.equal(new URL(p.url()).pathname, "/tcw/");
}

async function fits(p) {
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
}

// A new local sheet makes this check independent of which rule packs are preinstalled.
async function author(p, base, record) {
  const landing = await p.goto(base.slice(0, -1));
  assert.equal(landing.status(), 200);
  assert.equal(new URL(p.url()).pathname, "/tcw/");
  assert(landing.request().redirectedFrom());
  await pageAt(p, base + "#/studio");
  await checkFormBatch(p);
  record(
    "桌面 Studio · 子目录跳转、122 项批量绑定、撤销与重做、工程备份和成卡布局通过",
  );
  const pdf = await PDFDocument.create();
  const first = pdf.addPage(),
    second = pdf.addPage(),
    form = pdf.getForm();
  const role = form.createTextField("Name");
  role.enableRequired();
  for (const page of [first, second])
    role.addToPage(page, { x: 40, y: 680, width: 230, height: 36 });
  const roll = form.createTextField("Roll");
  roll.enableReadOnly();
  roll.addToPage(first, { x: 40, y: 600, width: 100, height: 40 });
  form
    .createTextField("Port")
    .addToPage(second, { x: 40, y: 600, width: 350, height: 40 });
  form
    .createCheckBox("Light")
    .addToPage(second, { x: 40, y: 530, width: 20, height: 20 });
  await p.getByLabel("选择空白 PDF").setInputFiles({
    name: "route.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await pdf.save()),
  });
  await press(p, "批量新建");
  const box = p.getByRole("dialog", { name: "从 PDF 批量新建" });
  await press(box, "全选匹配 4 项");
  await box.getByLabel("生成类型 Name", { exact: true }).selectOption("name");
  await box.getByLabel("生成类型 Roll", { exact: true }).selectOption("roll");
  for (const [key, label] of [
    ["Roll", "航程"],
    ["Port", "目的港"],
    ["Light", "风灯"],
  ])
    await box.getByLabel("显示名称 " + key, { exact: true }).fill(label);
  await press(box, "核对与放置");
  await box.getByLabel("放置页面").selectOption("");
  await box.getByLabel("新页面标题").fill("航路");
  await box.getByLabel("骰点公式").fill("2d6");
  await box.getByLabel("重掷次数").fill("1");
  await box.getByLabel("保留最高结果").check();
  await press(box, "应用 4 个绑定");
  await expect(p.locator(".mapProgress")).toContainText("4 / 4");
  await press(p.locator(".studioRail"), "成卡展示");
  await press(p, "按车卡页面生成");
  await press(p.locator(".studioRail"), "工程信息");
  await p.getByLabel("规则包名称").fill("临时航路");
  await p.getByLabel("许可").fill("Apache-2.0");
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await p.reload();
  await expect(p.locator(".graphNode")).toHaveCount(3, { timeout: 30000 });
  const mod = await take(p, "导出 MOD");
  const files = unzipSync(mod.buffer);
  assert.equal(readPart(files, "manifest.json").license, "Apache-2.0");
  assert.equal(readPart(files, "pdf/index.json").bindings.length, 4);
  assert.equal(readPart(files, "pages/index.json").length, 2);
  record(
    "新的两页表单 · 生成输入、骰点、选项和单项特写，刷新工程后导出独立 MOD",
  );
  return mod;
}

async function exportPdf(p, paths, name, version) {
  await press(p, "导出可填 PDF");
  await expect(p.getByRole("button", { name: /导出选项/ })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await button(p, "下载 PDF").waitFor();
  await expect(button(p, "下载 PDF")).toBeEnabled({ timeout: 150000 });
  await fits(p);
  const download = await take(p, "下载 PDF");
  assert(
    download.name.startsWith(name + "-") &&
      download.name.endsWith("-V" + version + ".pdf"),
  );
  const pdf = await PDFDocument.load(download.buffer),
    form = pdf.getForm();
  assert.equal(pdf.getPageCount(), 2);
  assert.equal(form.getTextField("Name").getText(), name);
  assert.equal(form.getTextField("Name").acroField.getWidgets().length, 2);
  assert.equal(form.getTextField("Name").isReadOnly(), false);
  assert.equal(form.getTextField("Port").getText(), note);
  assert(form.getCheckBox("Light").isChecked());
  assert(form.getTextField("Roll").isReadOnly());
  assert.equal(paths.has("/tcw/form-wide.ttf"), version === 1);
  assert.equal(paths.has("/tcw/form.ttf"), version === 2);
  return Number(form.getTextField("Roll").getText());
}

async function play(p, paths, base, mod, catalog, record) {
  await pageAt(p, base + "#/rules");
  await expect(button(p, "导入规则包")).toBeEnabled({ timeout: 30000 });
  await expect(p.locator(".ruleBody")).toHaveCount(catalog.length, {
    timeout: 30000,
  });
  if (catalog.length) {
    await press(p.locator(".ruleBody").first(), "查看并安装");
    await expect(p.getByRole("dialog")).toContainText(catalog[0].digest, {
      timeout: 60000,
    });
    await p.keyboard.press("Escape");
    await expect(p.getByRole("dialog")).toHaveCount(0);
  }
  record("规则库深层链接和 " + catalog.length + " 项预设目录已核对");
  await p.getByLabel("规则包文件").setInputFiles(mod);
  await press(p, "确认安装");
  await press(p, "开始车卡");
  await p.getByRole("textbox", { name: "角色名", exact: true }).fill(fullName);
  await press(p, "下一步");
  await press(p, "掷骰");
  await press(p, "重掷");
  await press(p, "确认重掷");
  await p.getByRole("textbox", { name: /目的港/ }).fill(note);
  await press(p, "风灯");
  await expect(button(p, "保存角色")).toBeEnabled();
  await expect(p.getByText("已保存到本机")).toBeVisible();
  await p.reload();
  await expect(p.getByRole("textbox", { name: /目的港/ })).toHaveValue(note, {
    timeout: 30000,
  });
  await fits(p);
  await press(p, "保存角色");
  await expect(p.locator(".characterCard .spotlightValue")).toHaveText(
    fullName,
  );
  await expect(p.locator(".characterCard")).toContainText("风灯");
  await fits(p);
  const chosen = await exportPdf(p, paths, fullName, 1);
  record("双页 PDF 已下载并读回，姓名、只读骰点、间隔号和勾选与表单一致");
  await press(p, "返回工作区");
  await press(p, "角色仓库");
  await press(p, "备份角色");
  const backup = await take(p, "完整备份（含规则包）");
  const files = unzipSync(backup.buffer);
  assert(mod.buffer.equals(files["mods/base.trpgmod"]));
  const rolls = readPart(files, "character.json").rolls;
  assert.equal(rolls.length, 2);
  assert.equal(chosen, Math.max(...rolls.map((r) => r.total)));
  record(
    "390 × 844 · 导入自制 MOD、投骰与重掷、刷新恢复草稿、保存 V1、扩展字库 PDF、完整备份通过",
  );
  return { backup, chosen };
}

async function restore(p, paths, base, { backup, chosen }, record) {
  await p.setViewportSize({ width: 360, height: 844 });
  await pageAt(p, base + "#/characters");
  await expect(button(p, "导入角色")).toBeEnabled({ timeout: 30000 });
  await p.getByLabel("角色档文件").setInputFiles(backup);
  await press(p, "确认导入副本");
  await p.getByRole("button", { name: fullName }).click();
  await expect(p.locator(".characterCard .spotlightValue")).toHaveText(
    fullName,
  );
  await press(p, "编辑角色");
  const edited = "小满·Zoë";
  await p.getByRole("textbox", { name: "角色名", exact: true }).fill(edited);
  await p
    .getByRole("navigation", { name: "跳转到编辑步骤" })
    .getByRole("button", { name: /航路/ })
    .click();
  await press(p, "保存为 V2");
  await expect(p.locator(".characterCard .spotlightValue")).toHaveText(edited);
  assert.equal(await exportPdf(p, paths, edited, 2), chosen);
  await press(p, "版本历史");
  await expect(p.locator(".versionRow")).toHaveCount(2);
  await expect(p.locator(".historyGrid")).toContainText(fullName);
  await fits(p);
  record(
    "360 × 844 · 跨浏览器恢复、跳转编辑、V2 与历史、常用字库 PDF 及原骰点回读通过",
  );
}

export async function verifyWorkshop(connection, site, record) {
  const { base } = connection;
  await browser(
    connection,
    "chrome",
    1280,
    async (p, paths) => {
      const mod = await author(p, base, record);
      let result;
      await browser(
        connection,
        "msedge",
        390,
        async (player, seen) => {
          result = await play(player, seen, base, mod, site.catalog, record);
          assert(seen.has("/tcw/catalog.json"));
        },
        record,
      );
      await restore(p, paths, base, result, record);
      assert([...paths].some((path) => path.endsWith(".mjs")));
    },
    record,
  );
}
