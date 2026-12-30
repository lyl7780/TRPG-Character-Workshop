import { expect, test, type Page, type Locator } from "@playwright/test";
import { readFileSync } from "node:fs";
import { strFromU8, unzipSync } from "fflate";
import { fieldGuide } from "../examples/cases/fieldGuide";
import { campaignExamples } from "../examples/cases/campaign";
import { packCharacter, unpackCharacter, verifyBackup } from "../src/backup";
import { compile, packProject, unpackProject } from "../src/studio/project";
import { starterProject, starters } from "../src/studio/start";
import { btn, panel, studioServer, download } from "./studioHelpers";

const url = studioServer();
let ex: Awaited<ReturnType<typeof fieldGuide>>;
test.beforeAll(async () => {
  ex = await fieldGuide();
});
const press = async (p: Page, ...names: string[]) => {
  for (const name of names) await btn(p, name).click();
};
const file = (name: string, bytes: Uint8Array) => ({
  name,
  mimeType: "application/zip",
  buffer: Buffer.from(bytes),
});
const reader = (p: Page) => p.getByRole("dialog", { name: "规则资料" });
const content = (p: Page) => reader(p).locator(".rrArticle");
const title = (p: Page) => content(p).locator(".rrTitle h2");
const note = (p: Page) => reader(p).getByLabel("本条个人笔记");
const hits = (p: Page) => reader(p).locator(".rrHits .rrItem");
const search = (p: Page) => reader(p).getByLabel("搜索资料条目");
const secret = "在渡口把备用的麻绳交给晴川。";
const fit = async (loc: Locator) =>
  expect
    .poll(() => loc.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBeLessThanOrEqual(1);
const snap = async (loc: Locator, name: string) =>
  loc.screenshot({
    animations: "disabled",
    path: "output/studio/guide-" + name + ".png",
  });
function tile(p: Page, version = "1.0.0") {
  return p
    .locator(".ruleTile")
    .filter({ hasText: "雾岭行装志" })
    .filter({ hasText: "v" + version });
}
async function catalog(p: Page) {
  await p.route("**/catalog.json", (r) => r.fulfill({ json: [] }));
  await p.goto(url("/#/rules"));
  await expect(btn(p, "导入规则包")).toBeEnabled();
}
async function install(p: Page, bytes = ex.bytes) {
  await p.getByLabel("规则包文件").setInputFiles(file("山路.trpgmod", bytes));
  await press(p, "确认安装");
  await expect(p.getByRole("dialog")).toHaveCount(0);
}
async function show(p: Page, version = "1.0.0") {
  await tile(p, version).getByRole("button", { name: "查阅资料" }).click();
  await expect(btn(p, "收藏条目")).toBeEnabled();
}
async function openItem(p: Page, name: string) {
  await hits(p)
    .filter({ has: p.getByText(name, { exact: true }) })
    .click();
  await expect(title(p)).toHaveText(name);
}
async function find(p: Page, name: string) {
  await search(p).fill(name);
  await openItem(p, name);
}
async function start(p: Page) {
  await catalog(p);
  await install(p);
  await show(p);
}
async function close(p: Page) {
  await press(p, "关闭规则资料");
  await expect(reader(p)).toHaveCount(0);
}
async function add(p: Page, text = secret) {
  await press(p, "写笔记");
  await note(p).fill(text);
  await press(p, "保存笔记");
  await expect(content(p).locator(".rrNote")).toContainText(text);
}
async function loadRole(p: Page, bytes: Uint8Array) {
  await p.goto(url("/#/characters"));
  await expect(btn(p, "导入角色")).toBeEnabled();
  await p.getByLabel("角色档文件").setInputFiles(file("档案.trpgchar", bytes));
  await press(p, "确认导入副本");
  await p.locator(".openSheet").click();
}

test("installed rule material has scoped search, facets, paging, reverse links and reversible comparison", async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 1380, height: 960 });
  await start(p);
  const panel = reader(p);
  await expect(hits(p)).toHaveCount(24);
  await press(p, "下一页资料");
  await expect(hits(p)).toHaveCount(3);
  await press(p, "上一页资料");
  await search(p).fill("仓底封签");
  await expect(hits(p)).toHaveCount(0);
  await press(p, "清除筛选");
  await search(p).fill("旧式铁锚");
  await expect(hits(p)).toHaveCount(0);
  await press(p, "重置");
  await panel
    .locator(".rrTables button")
    .filter({ hasText: "装备清单" })
    .click();
  await expect(hits(p)).toHaveCount(9);
  await panel.getByLabel("按列筛选资料").selectOption("category");
  await panel.getByLabel("筛选列值").selectOption("攀登");
  await expect(hits(p)).toHaveCount(3);
  await search(p).fill("亚麻   ＲＯＰＥ");
  await expect(hits(p)).toHaveCount(1);
  await expect(hits(p).locator(".rrSnippet")).toContainText("亚麻与藤芯");
  await openItem(p, "绳索");
  await expect(content(p)).not.toContainText("仓底封签");
  await expect(content(p)).toContainText("亚麻与藤芯");
  await expect(content(p).locator(".rrRelated button")).toHaveCount(2);
  await press(p, "攀登");
  await expect(title(p)).toHaveText("攀登");
  await content(p)
    .locator(".rrRelated button")
    .filter({ hasText: "岩钉" })
    .click();
  await expect(title(p)).toHaveText("岩钉");
  await press(p, "返回上条", "返回上条");
  await expect(title(p)).toHaveText("绳索");
  await expect(search(p)).toHaveValue("亚麻   ＲＯＰＥ");
  await content(p)
    .locator(".rrRelated button")
    .filter({ hasText: "断桥驿" })
    .click();
  await expect(content(p)).toContainText("驿站在日落前会升起白旗");
  await press(p, "返回上条");
  await search(p).clear();
  await openItem(p, "绳索");
  await press(p, "收藏条目");
  await expect(btn(p, "已收藏")).toHaveAttribute("aria-pressed", "true");
  await fit(panel);
  await snap(panel, "lookup");
  await press(p, "加入对照");
  await openItem(p, "岩钉");
  const rows = content(p).locator(".rrCompare tbody tr");
  await expect(rows).toHaveCount(6);
  await expect(content(p).locator(".rrCompare")).toContainText(
    /亚麻与藤芯.*铸铁/,
  );
  await panel.getByLabel("只看差异").check();
  await expect(rows).toHaveCount(4);
  await snap(panel, "compare");
  await press(p, "结束对照", "重置", "足迹");
  await expect(hits(p)).toHaveCount(4);
  await expect(hits(p).first()).toContainText("岩钉");
  p.once("dialog", (d) => d.accept());
  await press(p, "清除足迹");
  await expect(hits(p)).toHaveCount(0);
  await press(p, "收藏");
  await expect(hits(p)).toHaveCount(1);
  await p.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(tile(p).getByRole("button", { name: "查阅资料" })).toBeFocused();
});

test("private notes are scoped to the exact version, opt into text export and never enter backups or Studio previews", async ({
  page: p,
}, info) => {
  await start(p);
  await find(p, "绳索");
  await press(p, "收藏条目");
  await add(p);
  await expect(btn(p, "下载收藏和个人笔记")).toBeEnabled();
  p.once("dialog", (d) => d.accept());
  const txt = info.outputPath("个人笔记.txt");
  await download(p, "下载收藏和个人笔记", txt);
  const saved = readFileSync(txt, "utf8");
  expect(saved).toContain(secret);
  expect(saved).toContain("装备清单 · 绳索");
  expect(saved).not.toMatch(/旧版货号|仓底封签|亚麻与藤芯|旧式铁锚/);
  await close(p);
  await install(p, ex.updated.bytes);
  await show(p, "1.1.0");
  await find(p, "绳索");
  await expect(content(p)).toContainText("新编藤芯");
  await expect(content(p)).not.toContainText(secret);
  await press(p, "重置", "收藏");
  await expect(hits(p)).toHaveCount(0);
  await close(p);
  await p.reload();
  await show(p);
  await press(p, "笔记");
  await expect(hits(p)).toHaveCount(1);
  await expect(content(p)).toContainText(secret);
  await close(p);
  await loadRole(p, packCharacter(ex.completed.draft, true, ex.bytes));
  await press(p, "查阅资料", "笔记");
  await expect(content(p)).toContainText(secret);
  await close(p);
  await press(p, "返回工作区", "角色仓库", "备份角色");
  const archive = info.outputPath("晴川.trpgchar");
  await download(p, "完整备份（含规则包）", archive);
  const role = unpackCharacter(readFileSync(archive));
  await verifyBackup(role, ex.bytes);
  expect(role.draft.snapshot).toEqual(ex.completed.draft.snapshot);
  for (const [name, data] of Object.entries(unzipSync(readFileSync(archive))))
    if (name.endsWith(".json")) expect(strFromU8(data)).not.toContain(secret);
  await p.goto(url("/#/studio"));
  await p
    .getByLabel("选择工程或 MOD")
    .setInputFiles(file("行装志.trpgproject", packProject(ex.project)));
  await press(p, "试跑", "预览资料");
  await find(p, "绳索");
  await expect(reader(p)).not.toContainText(secret);
  await expect(btn(p, "写笔记")).toHaveCount(0);
  await expect(btn(p, "收藏条目")).toHaveCount(0);
  await close(p);
  await press(p, "返回编辑器");
  const project = info.outputPath("试跑后.trpgproject");
  await download(p, "备份工程", project);
  const exported = unpackProject(readFileSync(project));
  expect(JSON.stringify(exported.def)).not.toContain(secret);
  expect((await compile(exported)).mod.lock).toEqual(ex.mod.lock);
});

test("the reader works inside a narrow draft, filters active picks only, and compares base and current values without changing the role", async ({
  page: p,
}) => {
  await catalog(p);
  await install(p);
  await p.setViewportSize({ width: 320, height: 660 });
  await fit(p.locator("html"));
  await tile(p).getByRole("button", { name: "开始车卡" }).click();
  const option = (label: string) =>
    p
      .locator(".choicePanel button.option")
      .filter({ hasText: new RegExp("^" + label) });
  await p.getByLabel("角色名", { exact: true }).fill("晴川");
  await option("攀登").click();
  await option("照明").click();
  await press(p, "下一步");
  await option("绳索").click();
  await option("岩钉").click();
  await option("风灯").click();
  await expect(btn(p, "查阅资料")).toBeEnabled();
  const before = await p.locator(".draftTitle").innerText();
  await press(p, "查阅资料", "已选");
  await expect(hits(p)).toHaveCount(5);
  await fit(reader(p));
  await reader(p).getByLabel("选择资料表").selectOption("supplies");
  await expect(hits(p)).toHaveCount(3);
  await openItem(p, "绳索");
  await expect(content(p)).toContainText("已选 · 随身装备");
  await fit(content(p));
  await press(p, "加入对照");
  await openItem(p, "岩钉");
  await fit(content(p));
  await fit(content(p).locator("table"));
  await press(p, "结束对照", "资料列表", "重置");
  await find(p, "攀越");
  await expect(content(p)).toContainText(/基础值\s*1.*角色当前值\s*3/);
  await p.setViewportSize({ width: 360, height: 800 });
  await snap(reader(p), "player");
  await close(p);
  await expect(p.locator(".draftTitle")).toHaveText(
    before.replace(/\s+/g, " ").trim(),
    { useInnerText: true },
  );
  await press(p, "上一步");
  await option("攀登").click();
  await option("救护").click();
  await press(p, "下一步");
  await expect(p.locator(".pausedPicks")).toContainText("已暂停 2 项");
  await press(p, "查阅资料", "已选");
  await expect(hits(p)).toHaveCount(3);
  await expect(reader(p).locator(".rrHits")).not.toContainText("绳索");
  await press(p, "重置");
  await find(p, "攀越");
  await expect(content(p)).toContainText(/角色当前值\s*1/);
  await close(p);
  await expect(p.locator(".pausedPicks")).toContainText("已暂停 2 项");
  await press(p, "移除全部暂停项");
  await option("绷带").click();
  await option("夹板").click();
  await press(p, "下一步", "保存角色");
  await expect(p.locator(".roleCover")).toContainText("正式版 V1");
  await fit(p.locator(".roleTop"));
  await press(p, "查阅资料", "已选");
  await expect(hits(p)).toHaveCount(5);
  await openItem(p, "夹板");
  await expect(content(p)).toContainText("竹片");
  await close(p);
  await expect(p.locator(".characterCard")).toContainText("风灯、绷带、夹板");
});
test("private note writes roll back on quota errors and conflicting tabs preserve both texts and independent favorites", async ({
  page: p,
  context,
}, info) => {
  await start(p);
  await find(p, "绳索");
  await add(p);
  const other = await context.newPage();
  await catalog(other);
  await show(other);
  await find(other, "绳索");
  await press(other, "编辑笔记");
  await note(other).fill("来自另一窗口的笔记");
  await press(p, "编辑笔记");
  await note(p).fill("已保存的修订");
  await p.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
      if (this.name === "readingMarks") {
        IDBObjectStore.prototype.put = put;
        throw new DOMException("quota", "QuotaExceededError");
      }
      return put.apply(this, args);
    };
  });
  await press(p, "保存笔记");
  await expect(reader(p).getByRole("alert")).toContainText("未能更新");
  await expect(note(p)).toHaveValue("已保存的修订");
  p.once("dialog", (d) => d.dismiss());
  await p.keyboard.press("Escape");
  await expect(note(p)).toHaveValue("已保存的修订");
  await press(p, "保存笔记", "收藏条目");
  await expect(btn(p, "已收藏")).toBeVisible();
  await press(other, "保存笔记");
  await expect(content(other).getByRole("alert")).toContainText("已保存的修订");
  await expect(note(other)).toHaveValue("来自另一窗口的笔记");
  await expect(btn(other, "保存笔记")).toBeDisabled();
  other.once("dialog", (d) => d.accept());
  await press(other, "核对后继续编辑");
  await note(other).fill("已保存的修订 · 来自另一窗口的笔记");
  await press(other, "保存笔记");
  await expect(content(other).locator(".rrNote")).toContainText(
    "已保存的修订 · 来自另一窗口的笔记",
  );
  await expect(btn(other, "已收藏")).toBeVisible();
  p.once("dialog", (d) => d.accept());
  const latest = info.outputPath("两窗口笔记.txt");
  await download(p, "下载收藏和个人笔记", latest);
  expect(readFileSync(latest, "utf8")).toContain(
    "已保存的修订 · 来自另一窗口的笔记",
  );
  await close(other);
  await other.close();
  await close(p);
  await show(p);
  await press(p, "收藏");
  await openItem(p, "绳索");
  await expect(content(p)).toContainText("已保存的修订 · 来自另一窗口的笔记");
  await press(p, "编辑笔记");
  await note(p).clear();
  await press(p, "清空笔记");
  await expect(btn(p, "写笔记")).toBeVisible();
  await press(p, "已收藏");
  await close(p);
  await show(p);
  await expect(btn(p, "下载收藏和个人笔记")).toHaveCount(0);
});
test("a growth draft keeps its rolled results and original phase when reading the locked rules", async ({
  page: p,
}) => {
  const c = await campaignExamples();
  await loadRole(
    p,
    packCharacter(c.invited, false, c.bytes, {
      ancestors: [{ draft: c.role, at: 1 }],
    }),
  );
  await expect(p.locator(".growthPage")).toContainText("1d100 [76] = 76");
  await p.setViewportSize({ width: 320, height: 660 });
  await fit(p.locator(".growthNav"));
  await press(p, "查阅资料");
  await find(p, "灵感");
  await expect(content(p)).toContainText("角色当前值");
  await close(p);
  await expect(p.locator(".growthPage")).toContainText("1d100 [76] = 76");
  await press(p, "确认成长为 V2");
  await expect(p.locator(".roleCover")).toContainText("正式版 V2");
  await press(p, "查阅资料");
  await find(p, "灵感");
  await expect(content(p)).toContainText(/角色当前值\s*13/);
  await close(p);
  await expect(p.locator(".roleCover")).toContainText("正式版 V2");
});

test("Studio makes custom sections opt-in, hides an auxiliary table from both link directions, and keeps gameplay intact", async ({
  page: p,
}, info) => {
  await p.goto(url("/#/studio"));
  await p
    .getByLabel("选择工程或 MOD")
    .setInputFiles(file("雾岭行装志.trpgproject", packProject(ex.project)));
  await panel(p, "规则数据");
  const settings = p.locator(".readingSettings");
  const select = async (name: string) => {
    await p.locator(".tableRail button").filter({ hasText: name }).click();
    await expect(p.getByLabel("数据表名称")).toHaveValue(name);
    await settings.locator("summary").click();
  };
  await select("装备清单");
  await settings.getByLabel("资料分组").fill("出发准备");
  await expect(settings.locator("summary")).toContainText("出发准备");
  await snap(settings, "author");
  await select("准备类别");
  await settings.getByLabel("显示在规则资料中").uncheck();
  await expect(settings.locator("summary")).toContainText("不列入规则资料");
  const path = info.outputPath("目录.trpgproject");
  await download(p, "备份工程", path);
  const project = unpackProject(readFileSync(path));
  expect(project.def.manifest.specVersion).toBe("0.2.28");
  expect(project.def.tables.collections![0].reader).toEqual({ hidden: true });
  expect(project.def.tables.collections![1].reader).toEqual({
    section: "出发准备",
  });
  expect(project.def.rules).toEqual(ex.project.def.rules);
  await p.reload();
  await press(p, "试跑");
  await p.getByLabel("角色名", { exact: true }).fill("晴川");
  const options = p.locator(".choicePanel button.option");
  await options.filter({ hasText: /^攀登/ }).click();
  await options.filter({ hasText: /^照明/ }).click();
  await press(p, "下一步", "预览资料");
  await expect(reader(p).locator(".rrTables")).toContainText("出发准备");
  await expect(reader(p).locator(".rrTables")).not.toContainText("准备类别");
  await find(p, "绳索");
  await expect(content(p).locator(".rrFacts")).not.toContainText("用途");
  await close(p);
  await options.filter({ hasText: /^绳索/ }).click();
  await expect(options.filter({ hasText: /^绳索/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("an installed form with no rule data has a useful empty view and closes to the exact entry", async ({
  page: p,
}) => {
  const { bytes } = await compile(
    starterProject(starters.find((t) => !t.tables.length)!),
  );
  await catalog(p);
  await install(p, bytes);
  await press(p, "查阅资料");
  await expect(reader(p)).toContainText("还没有可查阅的条目");
  await close(p);
  await expect(btn(p, "查阅资料")).toBeFocused();
});
