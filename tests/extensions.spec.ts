import { test, expect, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { unzipSync, strFromU8 } from "fflate";
import { PDFDocument } from "pdf-lib";
import { layerKit, kitDraft } from "../examples/cases/layers";
import { compile, packProject } from "../src/studio/project";
import { loadMod } from "../src/loader";
import { loadLayer, packBundle, packLayer } from "../src/layerArchive";
import { planLayers } from "../src/extensionRules";
import { unpackCharacter, verifyBackup } from "../src/backup";
import {
  btn,
  download,
  studioServer,
  panel,
  openStarter,
} from "./studioHelpers";
const url = studioServer();
let kit: Awaited<ReturnType<typeof layerKit>>;
test.beforeAll(async () => {
  kit = await layerKit();
});
const data = (name: string, bytes: Uint8Array) => ({
  name,
  mimeType: "application/zip",
  buffer: Buffer.from(bytes),
});
const mod = (file: { bytes: Uint8Array }) => data("来源.trpgmod", file.bytes);
const press = async (p: Page, ...names: string[]) => {
  for (const name of names) await btn(p, name).click();
};
const fits = async (...items: Locator[]) => {
  for (const item of items)
    await expect
      .poll(() => item.evaluate((el) => el.scrollWidth - el.clientWidth))
      .toBeLessThanOrEqual(1);
};
const shot = async (p: Page, label: string) => {
  await p.mouse.move(1, 1);
  await p.screenshot({
    path: "output/studio/extension-" + label + ".png",
    animations: "disabled",
  });
};
const rules = async (p: Page, file: { bytes: Uint8Array }) => {
  await expect(btn(p, "导入规则包")).toBeEnabled();
  await p.getByLabel("规则包文件").setInputFiles(mod(file));
};
const install = async (p: Page, file: { bytes: Uint8Array }) => {
  await rules(p, file);
  await press(p, "确认安装");
  await expect(p.getByRole("dialog")).toHaveCount(0);
};
const readRole = async (p: Page, file: string) => {
  await p.goto(url("/#/characters"));
  await expect(btn(p, "导入角色")).toBeEnabled();
  await p.getByLabel("角色档文件").setInputFiles(file);
  await expect(btn(p, "确认导入副本")).toBeEnabled();
};
const composition = (p: Page) => p.getByRole("dialog", { name: "组合扩展" });
const tile = (p: Page, name: string) =>
  p
    .locator(".ruleTile")
    .filter({ has: p.getByRole("heading", { name, exact: true }) });
const lamp = "守灯";
const house = /港口房规/;
async function play(p: Page, last: string) {
  await p.getByRole("textbox", { name: "姓名" }).fill("青屿");
  for (const [port, note, work, skill, amount] of [
    ["晨湾", "灯塔外的浅滩", "踏勘", "测绘", "2"],
    ["暮港", "潮水向东", last, "航行", "3"],
  ]) {
    await press(p, "打开子流程 · " + port + "登记");
    await p
      .getByRole("textbox", { name: new RegExp(port + "手记") })
      .fill(note);
    await press(p, "下一步");
    await expect(p.getByRole("button", { name: /^守灯/ })).toBeVisible();
    await p.getByRole("button", { name: new RegExp("^" + work) }).click();
    await press(p, "下一步");
    await p.getByLabel("给" + skill + "分配点数").fill(amount);
    await press(p, "确认并返回");
  }
  await press(p, "下一步", "保存角色");
}
async function pdf(p: Page, file: string, task = "领航", chart = 8) {
  const path = "output/studio/extension-" + file + ".pdf";
  await press(p, "导出可填 PDF");
  const dl = p.waitForEvent("download");
  await download(p, "下载 PDF", path);
  expect((await dl).suggestedFilename()).toContain("青屿");
  const form = (await PDFDocument.load(readFileSync(path))).getForm();
  expect(form.getFields()).toHaveLength(17);
  for (const [key, value] of Object.entries({
    traveller: "青屿",
    dawnNote: "灯塔外的浅滩",
    duskNote: "潮水向东",
    dawnTask: "踏勘",
    duskTask: task,
    dawn_budget: "2",
    dawn_paid: "2",
    dawn_remaining: "0",
    dusk_budget: "3",
    dusk_paid: "3",
    dusk_remaining: "0",
    chart: String(chart),
    sail: task === lamp ? "7" : "8",
  })) {
    expect(form.getTextField(key).getText(), key).toBe(value);
  }
  for (const [key, on] of Object.entries({
    dawn_scout: true,
    dawn_guide: false,
    dusk_scout: false,
    dusk_guide: task === "领航",
  })) {
    expect(form.getCheckBox(key).isChecked(), key).toBe(on);
  }
}

test("A closed starter opts into individual permissions, supports undo and preserves the scope on reload and export", async ({
  page: p,
}, info) => {
  await openStarter(p, "同一流程分开填写");
  await panel(p, "规则数据");
  const scope = p.locator(".tablePermissions");
  await expect(scope).toContainText("未开放");
  await expect(scope.locator("input")).toHaveCount(0);
  await scope.locator("summary").click();
  await p.getByLabel("允许新增完整记录").check();
  await p.getByLabel("允许修改说明").check();
  await expect(scope.locator("summary")).toContainText("新增记录、说明");
  await press(p, "撤销");
  await expect(p.getByLabel("允许修改说明")).not.toBeChecked();
  await p.locator(".tableRail button").last().click();
  await scope.locator("summary").click();
  await p.getByLabel("允许修改基础值").check();
  await shot(p, "scope");
  const file = info.outputPath("source.trpgmod");
  await download(p, "导出 MOD", file);
  const base = await loadMod(readFileSync(file));
  expect(base.manifest.specVersion).toBe("0.2.26");
  expect(base.tables.collections!.map((t) => t.extensions)).toEqual([
    { append: true },
    { base: true },
  ]);
  await p.reload();
  await panel(p, "规则数据");
  await expect(scope.locator("summary")).toContainText("新增记录");
  await fits(p.locator("html"), scope);
});

test("An author selects allowed edits only, reuses metadata and declares dependencies without shipping the project or the originals", async ({
  page: p,
}, info) => {
  const draft = kitDraft(kit.project, "charts");
  draft.def.tables.collections![0].rows[0].name = "仅用于草稿的改名";
  draft.def.pages[0].title = "内部流程说明";
  await p.goto("/#/studio");
  await p
    .getByLabel("选择工程或 MOD")
    .setInputFiles(data("修改稿.trpgproject", packProject(draft)));
  await panel(p, "工程信息");
  await press(p, "制作数据扩展");
  const d = p.getByRole("dialog");
  await d.getByLabel("选择扩展原版").setInputFiles(mod(kit.base));
  await expect(d).toContainText("勾选改动 · 3 / 3");
  await expect(d.getByRole("checkbox", { name: /踏勘 · 名称/ })).toBeDisabled();
  await expect(d).toContainText("未开放「名称」");
  await d.getByRole("checkbox", { name: /测绘 · 说明/ }).uncheck();
  await d.getByLabel("扩展名称").fill("灯塔记录");
  await d.getByLabel("扩展标识").fill("author.harbour");
  await d.getByLabel("扩展说明").fill("开放守灯任务，测绘基础值改为 3。");
  await d.getByLabel("扩展作者").fill("远航小组");
  await d.getByLabel("扩展许可").fill("Apache-2.0");
  await d.getByLabel("标为房规").check();
  await fits(d, d.locator(".layerBody"));
  await shot(p, "author");
  await d.locator("summary").click();
  await d.getByLabel("基础包最高版本").fill("1.2.0");
  await d.getByLabel("选择扩展依赖").setInputFiles(mod(kit.house));
  await expect(d).toContainText("已加载 v1.0.0");
  await p.setViewportSize({ width: 320, height: 806 });
  await fits(d, d.locator(".layerBody"), d.locator(".layerMeta"));
  await shot(p, "author-narrow");
  const exported = info.outputPath("author.trpgmod");
  await download(p, "导出扩展", exported);
  const archive = readFileSync(exported),
    files = unzipSync(archive);
  expect(Object.keys(files)).toEqual(["manifest.json", "changes.json"]);
  expect(strFromU8(files["changes.json"])).not.toMatch(
    /内部流程说明|仅用于草稿的改名|旧海图/,
  );
  const record = await loadLayer(archive);
  expect(record.manifest).toMatchObject({
    version: "1.0.0",
    houseRule: true,
    license: "Apache-2.0",
    base: { id: kit.base.mod.lock.id, min: "1.1.0", max: "1.2.0" },
    requires: [{ id: kit.house.lock.id, min: "1.0.0", max: "1.0.0" }],
  });
  expect(record.changes.map((c) => c.op)).toEqual(["append", "base"]);
  expect(planLayers(kit.base.mod, [record]).error).toContain("缺少依赖");
  expect(
    planLayers(kit.base.mod, [record, kit.house], [kit.decision]).merged,
  ).toBeDefined();
  await expect(d.getByRole("status")).toContainText("安装时需选择 1 项");
  await d.getByLabel("扩展说明").fill("变更说明");
  await press(p, "导出扩展");
  await expect(d.getByRole("status")).toContainText("同标识、同版本");
  await press(p, "改为 v1.0.1");
  await expect(d.getByLabel("扩展版本")).toHaveValue("1.0.1");
  await p.setViewportSize({ width: 1370, height: 880 });
  await press(p, "关闭扩展制作", "制作数据扩展");
  await d.getByLabel("选择扩展原版").setInputFiles(mod(kit.base));
  await expect(d).toContainText("勾选改动 · 3 / 3");
  await d.getByLabel("读取上次扩展").setInputFiles(exported);
  await expect(d.getByLabel("扩展版本")).toHaveValue("1.0.1");
  await expect(btn(p, "导出扩展")).toBeDisabled();
  await d.locator("summary").click();
  await d.getByLabel("选择扩展依赖").setInputFiles(mod(kit.house));
  const again = info.outputPath("again.trpgmod");
  await download(p, "导出扩展", again);
  expect((await loadLayer(readFileSync(again))).changes).toHaveLength(3);
  await press(p, "关闭扩展制作");
  await p.getByLabel("规则包名称").fill("继续编辑基本信息");
  await download(p, "备份工程", info.outputPath("next.trpgproject"));
});

test("Dependency errors, deactivation and explicit resolution produce a portable independent combination with a new table option", async ({
  page: p,
}, info) => {
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto("/#/rules");
  await install(p, kit.base);
  await rules(p, kit.pilots);
  const d = composition(p);
  await expect(d.getByRole("status")).toContainText("缺少依赖");
  await expect(btn(p, "安装组合")).toBeDisabled();
  await d
    .getByLabel("选择扩展文件")
    .setInputFiles([mod(kit.house), mod(kit.charts)]);
  await expect(d.getByRole("status")).toContainText("1 项冲突");
  await expect(d).toContainText("同值只采用一次");
  await expect(btn(p, "下载组合包")).toBeDisabled();
  await d.getByRole("radio", { name: /水道图/ }).check();
  await expect(btn(p, "安装组合")).toBeEnabled();
  const charts = d.getByRole("checkbox", { name: /水道图/ });
  await charts.uncheck();
  await expect(d.getByRole("status")).toContainText("缺少依赖");
  await charts.check();
  await expect(d.getByRole("radio", { checked: true })).toHaveCount(0);
  await d.getByRole("radio", { name: house }).check();
  await expect(btn(p, "下载组合包")).toBeEnabled();
  await fits(d, d.locator(".bundleContent"));
  await shot(p, "mix");
  await p.setViewportSize({ width: 320, height: 816 });
  await fits(p.locator("html"), d, d.locator(".bundleContent"));
  await d.locator(".bundleConflict").scrollIntoViewIfNeeded();
  await shot(p, "mix-narrow");
  const file = info.outputPath("rules.trpgmod");
  await download(p, "下载组合包", file);
  expect((await loadMod(readFileSync(file))).lock).toEqual(kit.mod.lock);
  await press(p, "安装组合");
  await expect(d).toHaveCount(0);
  await fits(p.locator("html"));
  await p.setViewportSize({ width: 1320, height: 912 });
  await tile(p, kit.mod.manifest.name)
    .getByRole("button", { name: "版本详情" })
    .click();
  const source = p.locator(".recipe");
  await source.locator("summary").click();
  await expect(source).toContainText("房规 · 港口房规 · v1.0.0");
  await expect(source).toContainText("采用 · 港口房规");
  await press(p, "查看来源与调整组合");
  await expect(d.getByRole("radio", { name: house })).toBeChecked();
  await expect(btn(p, "安装组合")).toBeDisabled();
  await d.getByRole("radio", { name: /基础包/ }).check();
  await expect(btn(p, "安装组合")).toBeEnabled();
  await press(p, "安装组合");
  await expect(
    p.locator(".ruleTile").filter({ hasText: "组合 · 3 个扩展" }),
  ).toHaveCount(2);
  await tile(p, kit.base.mod.manifest.name)
    .getByRole("button", { name: "版本详情" })
    .click();
  await press(p, "卸载", "确认卸载");
  await expect(tile(p, kit.base.mod.manifest.name)).toHaveCount(0);
  const changed = structuredClone(kit.project);
  changed.def.manifest.description = "本机已有同版本不同内容";
  await rules(p, await compile(changed));
  await expect(p.getByRole("alert")).toContainText(
    "同一 ID 和版本已有不同内容",
  );
  await press(p, "关闭");
  await tile(p, kit.mod.manifest.name)
    .getByRole("button", { name: "开始车卡" })
    .click();
  await play(p, lamp);
  await expect(p.locator(".characterCard")).toContainText("守灯");
  await pdf(p, "lamp", lamp);
  expect(errors).toEqual([]);
});

test("Full and snapshot copies restore only the exact assembly, preserve both histories and migrate a new copy when only the base changes", async ({
  page: p,
  browser,
}, info) => {
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto("/#/rules");
  await rules(p, kit);
  await p.locator(".recipe summary").click();
  await expect(p.locator(".recipe")).toContainText("Apache-2.0");
  await expect(p.locator(".recipe")).toContainText("引航班");
  await press(p, "确认安装", "开始车卡");
  await play(p, "领航");
  await pdf(p, "player");
  await press(p, "返回工作区", "角色仓库", "备份角色");
  const file = info.outputPath("full.trpgchar"),
    snapshot = info.outputPath("snapshot.trpgchar");
  await download(p, "完整备份（含规则包）", file);
  await press(p, "备份角色");
  await download(p, "快照备份（不含规则包）", snapshot);
  const full = unpackCharacter(readFileSync(file));
  expect(full.draft.lock).toEqual(kit.mod.lock);
  await verifyBackup(full, kit.bytes);
  const fresh = await browser.newPage({
    viewport: { width: 390, height: 830 },
  });
  const clean = await browser.newPage();
  try {
    for (const next of [fresh, clean])
      next.on("pageerror", (e) => errors.push(e.message));
    await readRole(fresh, snapshot);
    await expect(fresh.getByRole("dialog")).toContainText("只读快照");
    await press(fresh, "确认导入副本");
    await fresh.locator(".openSheet").click();
    await fresh.locator(".recipe summary").click();
    await expect(fresh.locator(".recipe")).toContainText(kit.house.lock.id);
    await fits(fresh.getByRole("dialog"));
    await press(fresh, "关闭", "规则库", "组合扩展");
    const d = composition(fresh);
    await d.getByLabel("选择基础规则包").setInputFiles(mod(kit.base));
    await expect(d).toContainText(kit.base.mod.lock.id);
    await d.getByLabel("选择扩展文件").setInputFiles(kit.layers.map(mod));
    await d.getByRole("radio", { name: /水道图/ }).check();
    await press(fresh, "安装组合", "角色仓库");
    await fresh.locator(".openSheet").click();
    await expect(fresh.getByRole("dialog")).toContainText("只读快照");
    await press(fresh, "关闭", "规则库");
    await install(fresh, kit);
    await press(fresh, "角色仓库");
    await fresh.locator(".openSheet").click();
    await expect(fresh.locator(".roleCover")).toContainText("v1.1.0");
    await press(fresh, "角色资料");
    await fresh.locator(".recipe summary").click();
    await expect(fresh.locator(".recipe")).toContainText(
      "旅途本领 · 测绘 · 基础值 · 5",
    );
    await expect(fresh.locator(".recipe")).toContainText("采用 · 港口房规");
    await fits(fresh.locator("html"));
    await readRole(clean, file);
    await clean.locator(".recipe summary").click();
    await expect(clean.locator(".recipe")).toContainText("房规 · 港口房规");
    await press(clean, "确认导入副本", "规则库");
    const next = await layerKit(true);
    await install(clean, next);
    await press(clean, "角色仓库");
    await clean.locator(".openSheet").click();
    await press(clean, "预览新版规则");
    const migration = clean.getByRole("dialog");
    await expect(migration.locator(".migrationStatus")).toContainText(
      "可创建正式副本",
    );
    await expect(migration.locator(".migrationChanges")).toContainText(
      /测绘 · 最终值\s*8\s*9/,
    );
    await press(clean, "创建新版副本");
    await expect(clean.locator(".roleCover")).toContainText("v1.2.0");
    await pdf(clean, "upgrade", "领航", 9);
    await press(clean, "编辑角色", "打开子流程 · 暮港登记");
    await clean.getByRole("textbox", { name: /暮港手记/ }).fill("升级后修订");
    await press(
      clean,
      "跳到子流程步骤 · 暮港研习点",
      "确认并返回",
      "下一步",
      "保存为 V2",
    );
    await expect(clean.getByText("正式版 V2")).toBeVisible();
    await press(clean, "返回工作区", "角色仓库");
    await expect(clean.locator(".openSheet")).toHaveCount(2);
    const latest = info.outputPath("v2.trpgchar");
    await btn(clean, "备份角色").first().click();
    await download(clean, "完整备份（含规则包）", latest);
    const updated = unpackCharacter(readFileSync(latest));
    await verifyBackup(updated, next.bytes);
    expect(updated.history?.ancestors[0].draft.snapshot.values.duskNote).toBe(
      "潮水向东",
    );
    expect(updated.draft.snapshot.values.duskNote).toBe("升级后修订");
    expect(full.draft.snapshot.values.chart).toBe(8);
  } finally {
    await fresh.close();
    await clean.close();
  }
  expect(errors).toEqual([]);
});

test("A rule imported before its base recovers after selection and a primary conflict blocks a second assembly", async ({
  page: p,
}) => {
  await p.goto("/#/rules");
  await rules(p, kit.charts);
  const d = composition(p);
  await expect(d.getByRole("status")).toContainText("选择");
  await d.getByLabel("选择基础规则包").setInputFiles(mod(kit.base));
  await expect(btn(p, "安装组合")).toBeEnabled();
  await d.getByLabel("选择扩展文件").setInputFiles(mod(kit.charts));
  await expect(d.getByRole("status")).toContainText("已在列表中");
  await expect(d.locator(".layerItem")).toHaveCount(1);
  await press(p, "保留当前选择", "安装组合");
  await expect(d).toHaveCount(0);
  const { manifest, changes } = kit.charts;
  const changed = await loadLayer(
    packLayer({ manifest: { ...manifest, license: "未指定" }, changes }),
  );
  const bytes = await packBundle(
    kit.base.mod,
    kit.base.bytes,
    [kit.house, changed],
    [kit.decision],
  );
  await rules(p, { bytes });
  const dialog = p.getByRole("dialog");
  await expect(dialog.getByRole("alert")).toContainText("tcw.harbour.charts");
  await expect(btn(p, "确认安装")).toHaveCount(0);
  await dialog.locator(".recipe summary").click();
  await expect(dialog.locator(".recipe")).toContainText("未指定");
  await press(p, "查看来源与调整组合");
  await expect(d.getByRole("status")).toContainText("已有不同内容");
  await press(p, "移除扩展 · 水道图 v1.0.0");
  await expect(btn(p, "安装组合")).toBeEnabled();
  await press(p, "关闭组合");
  await expect(
    p.locator(".ruleTile").filter({ hasText: "组合 · 1 个扩展" }),
  ).toHaveCount(1);
});

test("Large edits retain a filtered selection across pages and can be compared with the installed base", async ({
  page: p,
}, info) => {
  const draft = structuredClone(kit.project);
  const t = draft.def.tables.collections![0];
  for (let i = 1; i <= 110; i++)
    t.rows.push({
      id: "post" + i,
      name: "站点" + String(i).padStart(3, "0"),
      description: "补给",
    });
  await p.goto("/#/rules");
  await install(p, kit.base);
  await press(p, "Studio");
  await p
    .getByLabel("选择工程或 MOD")
    .setInputFiles(data("修改稿.trpgproject", packProject(draft)));
  await panel(p, "工程信息");
  await press(p, "制作数据扩展");
  const d = p.getByRole("dialog");
  await d.getByLabel("已安装的原版").selectOption(kit.base.mod.lock.digest);
  await expect(d).toContainText("110 / 110");
  await expect(d.locator(".layerDifference")).toHaveCount(50);
  await press(p, "清空勾选", "下一页");
  await d.getByRole("checkbox", { name: /站点051/ }).check();
  await d.getByLabel("搜索改动").fill("站点10");
  await press(p, "全选匹配项");
  await expect(d).toContainText("11 / 110");
  await d.getByLabel("搜索改动").fill("");
  await press(p, "下一页");
  await expect(d.getByRole("checkbox", { name: /站点051/ })).toBeChecked();
  await d.getByLabel("扩展名称").fill("沿岸站点");
  await d.getByLabel("扩展说明").fill("选出十一站");
  const file = info.outputPath("posts.trpgmod");
  await download(p, "导出扩展", file);
  const layer = await loadLayer(readFileSync(file));
  expect(
    layer.changes.map((c) => (c.op === "append" ? c.record.id : "")),
  ).toEqual([
    "post51",
    ...Array.from({ length: 10 }, (_, n) => "post" + (100 + n)),
  ]);
  expect(layer.manifest.license).toBe("未指定");
});

test("Site presets can offer individual extensions or a full combination and never present them as editable base templates", async ({
  page: p,
}) => {
  const entries = [kit.base, kit.charts, kit.pilots, kit.house, kit];
  const list = entries.map((item, i) => {
    const { manifest, lock } = "mod" in item ? item.mod : item;
    const { id, version, digest } = lock;
    const kind = i === 4 ? "combination" : manifest.kind;
    return {
      id,
      version,
      digest,
      name: manifest.name,
      description: manifest.description,
      file: "examples/preset" + i + ".trpgmod",
      kind,
    };
  });
  await p.route("**/catalog.json", (r) => r.fulfill({ json: list }));
  let replaced = false;
  for (const [i, entry] of list.entries()) {
    await p.route("**/" + entry.file, (r) =>
      r.fulfill({
        body: Buffer.from((replaced && i === 1 ? kit.house : entries[i]).bytes),
        contentType: "application/zip",
      }),
    );
  }
  await p.goto("/#/rules");
  await tile(p, kit.base.mod.manifest.name)
    .getByRole("button", { name: "查看并安装" })
    .click();
  await press(p, "确认安装");
  await tile(p, "引航班").getByRole("button", { name: "加入组合" }).click();
  const d = composition(p);
  await expect(d.getByRole("status")).toContainText("缺少依赖");
  const menu = d.getByLabel("从预设添加扩展");
  replaced = true;
  await menu.selectOption(kit.charts.lock.digest);
  await expect(d.getByRole("status")).toContainText("预设目录与包内容不一致");
  await press(p, "保留当前选择");
  replaced = false;
  await menu.selectOption(kit.charts.lock.digest);
  await expect(btn(p, "安装组合")).toBeEnabled();
  await menu.selectOption(kit.house.lock.digest);
  await d.getByRole("radio", { name: house }).check();
  await expect(d.locator(".layerItem b").first()).toHaveText("水道图");
  await expect(d.locator(".bundleChanges")).toContainText("值班时段 · 黄昏");
  await press(p, "关闭组合");
  await tile(p, kit.mod.manifest.name)
    .getByRole("button", { name: "查看并安装" })
    .click();
  await expect(p.getByRole("dialog")).toContainText("3 个扩展");
  await press(p, "确认安装", "Studio", "从模板新建");
  await expect(
    btn(p, "选择站点预设 · " + kit.base.mod.manifest.name),
  ).toBeVisible();
  await expect(
    p.getByRole("button", { name: /选择(站点预设|已安装) · .*水道图/ }),
  ).toHaveCount(0);
});
