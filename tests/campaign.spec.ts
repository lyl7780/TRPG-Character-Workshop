import { expect, test, type Page, type Locator } from "@playwright/test";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { campaignExamples } from "../examples/cases/campaign";
import { packCampaign, unpackCampaign } from "../src/campaign";
import { packCharacter, unpackCharacter, verifyBackup } from "../src/backup";
import { compile } from "../src/studio/project";
import { starters, starterProject } from "../src/studio/start";
import { btn, download, studioServer } from "./studioHelpers";

const url = studioServer();
let ex: Awaited<ReturnType<typeof campaignExamples>>;
test.beforeAll(async () => {
  ex = await campaignExamples();
});
const file = (name: string, bytes: Uint8Array) => ({
  name,
  mimeType: "application/octet-stream",
  buffer: Buffer.from(bytes),
});
const press = async (p: Page, ...names: string[]) => {
  for (const name of names) await btn(p, name).click();
};
const fit = async (loc: Locator) =>
  expect
    .poll(() => loc.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBeLessThanOrEqual(1);
const snap = (loc: Locator, name: string) =>
  loc.screenshot({
    animations: "disabled",
    path: "output/studio/campaign-" + name + ".png",
  });
const campaign = (p: Page) => p.locator(".campaignBoard");
const tab = (p: Page, name: string) =>
  p.locator(".campTabs").getByRole("button", { name, exact: true }).click();
const modal = (p: Page) => p.getByRole("dialog");
const titles = (p: Page) => p.locator(".campSession summary");
const hero = (p: Page) => p.locator(".campHero");
const stock = (p: Page) => p.locator(".campStocks strong");
const submit = "确认成长为 V2",
  grow = "按本场成长 · 青屿",
  join = "加入战役 · 青屿";
async function open(p: Page) {
  await p.goto(url("/#/campaigns"));
  await expect(btn(p, "导入战役")).toBeEnabled();
}
async function install(p: Page, bytes = ex.bytes) {
  await p.getByLabel("规则包文件").setInputFiles(file("旅途.trpgmod", bytes));
  await press(p, "确认安装");
  await expect(modal(p)).toHaveCount(0);
}
async function importRole(
  p: Page,
  bytes = packCharacter(ex.role, true, ex.bytes),
) {
  await p.goto(url("/#/characters"));
  await expect(btn(p, "导入角色")).toBeEnabled();
  await p.getByLabel("角色档文件").setInputFiles(file("青屿.trpgchar", bytes));
  await press(p, "确认导入副本");
  await expect(p.locator(".openSheet")).toHaveCount(1);
}
async function preview(p: Page, config = ex.first.config) {
  await p
    .getByLabel("战役配置文件")
    .setInputFiles(file("山道.trpgcampaign", packCampaign(config)));
  await expect(p.getByRole("dialog", { name: "核对战役配置" })).toBeVisible();
}
async function importFirst(p: Page) {
  await preview(p);
  await press(p, "确认导入战役");
  await expect(hero(p)).toContainText("配置 V2");
  await expect(stock(p)).toHaveText(["4 / 8", "9 / 20"]);
}
async function enroll(p: Page) {
  await tab(p, "成员");
  await press(p, "加入已有角色", join);
  await expect(modal(p)).toHaveCount(0);
  await expect(hero(p)).toContainText("1 名成员");
}
async function group(p: Page) {
  await importRole(p);
  await press(p, "战役");
  await importFirst(p);
  await enroll(p);
  await tab(p, "场次");
}
const note = "小队的暗号是满月，暂不公开。";
async function writeNote(p: Page) {
  await tab(p, "设置");
  await p.getByLabel("开启本机日志").check();
  await expect(p.getByLabel("开启本机日志")).toBeChecked();
  await tab(p, "场次");
  await press(p, "编辑日志");
  await modal(p).getByRole("textbox", { name: "本机日志" }).fill(note);
  await press(p, "保存日志");
  await expect(p.locator(".campPrivate")).toContainText(note);
}

test("campaign creation pins a package, rejects negative balances and preserves a single session ledger across reloads", async ({
  page: p,
}, info) => {
  await importRole(p);
  await press(p, "战役", "新建战役");
  const dialog = modal(p);
  await dialog.getByLabel("锁定规则").selectOption(ex.mod.lock.digest);
  await dialog.getByLabel("战役名称").fill("返照山道");
  await dialog.getByLabel("共享说明").fill(ex.initial.brief);
  await dialog.getByLabel("入团时检查").selectOption("insight");
  await dialog.getByLabel("入团最低值").fill("9");
  await dialog.getByLabel("入团最高值").fill("12");
  await press(p, "添加资源");
  await dialog.getByLabel("资源名称 1").fill("灯油");
  await dialog.getByLabel("初始数量 1").fill("6");
  await dialog.getByLabel("资源上限 1").fill("8");
  await fit(dialog);
  await p.setViewportSize({ width: 1280, height: 1240 });
  await snap(dialog, "setup");
  await press(p, "创建战役");
  await expect(hero(p)).toContainText("返照山道");
  await enroll(p);
  await tab(p, "场次");
  await press(p, "登记场次");
  await dialog.getByLabel("场次名称").fill("旧塔点灯");
  await dialog.getByLabel("场次日期").fill("2026-12-28");
  await dialog.getByLabel("公开摘要").fill(ex.arrival.summary);
  await dialog.getByLabel("灯油变化").fill("-7");
  await dialog.getByLabel("每名成员的成长额度").fill("1");
  await press(p, "保存场次");
  await expect(dialog.getByRole("alert")).toContainText("结余为 -1");
  await expect(stock(p)).toHaveText(["6 / 8"]);
  await dialog.getByLabel("灯油变化").fill("3");
  await press(p, "保存场次");
  await expect(dialog.getByRole("alert")).toContainText("结余为 9");
  await dialog.getByLabel("灯油变化").fill("-2");
  await press(p, "保存场次");
  await expect(stock(p)).toHaveText(["4 / 8"]);
  await p.reload();
  await expect(titles(p)).toContainText("旧塔点灯");
  const path = info.outputPath("返照山道.trpgcampaign");
  await download(p, "分享配置", path);
  expect(unpackCampaign(readFileSync(path))).toMatchObject({
    revision: 2,
    name: ex.initial.name,
    lock: ex.mod.lock,
    admission: ex.initial.admission,
    onlySessions: true,
    resources: [{ label: "灯油", initial: 6, cap: 8 }],
    sessions: [
      {
        allowance: 1,
        title: ex.arrival.title,
        date: ex.arrival.date,
        changes: [{ delta: -2 }],
      },
    ],
  });
});

test("public file needs exact rules, excludes private data, and only appends compatible later sessions", async ({
  page: p,
}, info) => {
  await open(p);
  await p
    .getByLabel("战役配置文件")
    .setInputFiles(file("坏文件.trpgcampaign", Buffer.from('{"members":[]}')));
  await expect(campaign(p).getByRole("alert")).toBeVisible();
  await preview(p);
  await expect(modal(p).getByRole("alert")).toContainText("缺少完全匹配");
  await expect(btn(p, "确认导入战役")).toHaveCount(0);
  await press(p, "去规则库");
  await install(p);
  await press(p, "战役");
  await importFirst(p);
  await writeNote(p);
  const path = info.outputPath("公开.trpgcampaign");
  await download(p, "分享配置", path);
  expect(unpackCampaign(readFileSync(path))).toEqual(ex.first.config);
  expect(readFileSync(path, "utf8")).not.toContain(note);
  const branch = structuredClone(ex.second.config);
  branch.sessions[0].summary = "另一条路线";
  await preview(p, branch);
  await expect(modal(p).getByRole("alert")).toContainText("冲突");
  await press(p, "关闭预览");
  await preview(p, ex.second.config);
  await expect(modal(p)).toContainText("将新增 1 场");
  await modal(p).locator("summary").click();
  await snap(modal(p), "share");
  await press(p, "追加新场次");
  await expect(titles(p)).toHaveCount(2);
  await expect(stock(p)).toHaveText(["7 / 8", "5 / 20"]);
  await titles(p).last().click();
  await expect(p.locator(".campPrivate").last()).toContainText(note);
  await preview(p);
  await expect(modal(p).getByRole("alert")).toBeVisible();
  await press(p, "关闭预览");
  await expect(hero(p)).toContainText("配置 V3");
});

test("members spend once, keep notes local and export confirmed growth separately from the public configuration", async ({
  page: p,
}, info) => {
  await group(p);
  await writeNote(p);
  await press(p, grow);
  await expect(p.locator(".growthBanner")).toContainText(
    "返照山道 · 2026-12-28 · 旧塔点灯",
  );
  await expect(p.locator(".growthFunds")).toContainText("剩余 1 / 1");
  await p
    .locator(".growthItem")
    .getByLabel("给研习项目 · 记录分配点数")
    .fill("1");
  await expect(p.locator(".growthFunds")).toContainText("已用 1 点");
  await press(p, submit);
  await expect(p.locator(".roleCover")).toContainText("正式版 V2");
  await p.locator(".growthLog summary").click();
  await expect(p.locator(".growthLog")).toContainText("旧塔点灯 · 额度 1");
  await press(p, "角色成长");
  await expect(modal(p)).toContainText("没有可用的成长场次");
  await press(p, "取消", "返回工作区");
  await expect(p.locator(".campSession")).toContainText("青屿 · V2");
  await expect(btn(p, grow)).toHaveCount(0);
  const config = info.outputPath("已成长.trpgcampaign");
  await download(p, "分享配置", config);
  expect(unpackCampaign(readFileSync(config))).toEqual(ex.first.config);
  expect(readFileSync(config, "utf8")).not.toContain("青屿");
  for (const attach of [false, true]) {
    const txt = info.outputPath("场次-" + attach + ".txt");
    await press(p, "导出记录");
    const opt = p.getByLabel("附加本机日志");
    await expect(opt).not.toBeChecked();
    if (attach) await opt.check();
    await download(p, "下载文本", txt);
    const text = readFileSync(txt, "utf8");
    expect(text).toContain("青屿");
    expect(text).toContain("V2");
    expect(text).toContain("记录");
    expect(text.includes(note)).toBe(attach);
  }
  await preview(p, ex.second.config);
  await press(p, "追加新场次");
  await expect(titles(p)).toHaveCount(2);
  await expect(btn(p, grow)).toHaveCount(1);
  await titles(p).last().click();
  await expect(p.locator(".campPrivate").last()).toContainText(note);
  await expect(p.locator(".campSession").last()).toContainText("青屿 · V2");
  await p.setViewportSize({ width: 1340, height: 1280 });
  await fit(campaign(p));
  await snap(campaign(p), "session");
  await tab(p, "成员");
  await snap(campaign(p), "roster");
  await press(p, "查看角色", "角色成长");
  await expect(p.getByLabel("成长来源").locator("option")).toHaveCount(1);
  await expect(p.getByLabel("成长来源")).toHaveValue(ex.watch.id);
  await press(p, "开始成长");
  await expect(p.locator(".growthFunds")).toContainText("剩余 2 / 2");
  await expect(p.locator(".growthBanner")).toContainText(ex.watch.title);
});

test("a pending checked role can finish offline, export its PDF and rejoin beyond the entry cap with matching history", async ({
  page: p,
}, info) => {
  await importRole(
    p,
    packCharacter(ex.invited, false, ex.bytes, {
      ancestors: [{ draft: ex.role, at: 1 }],
    }),
  );
  await p.locator(".openSheet").click();
  await expect(p.locator(".growthBanner")).toContainText(ex.arrival.title);
  await expect(p.locator(".growthPage")).toContainText("1d100 [76] = 76");
  await press(p, submit, "导出可填 PDF");
  const path = "output/studio/campaign-growth.pdf";
  await download(p, "下载 PDF", path);
  const form = (await PDFDocument.load(readFileSync(path))).getForm();
  for (const [k, v] of Object.entries({
    insight: "13",
    investigate: "4",
    note: "35",
    budget: "52",
    paid: "36",
    remaining: "16",
    rolled: "9",
  }))
    expect(form.getTextField(k).getText(), k).toBe(v);
  await expect(p.locator(".pdfDialog")).toHaveCount(0);
  await press(p, "返回工作区", "角色仓库", "备份角色");
  const backup = info.outputPath("青屿-V2.trpgchar");
  await download(p, "完整备份（含规则包）", backup);
  const data = unpackCharacter(readFileSync(backup));
  await verifyBackup(data, ex.bytes);
  expect(data.draft.advances?.[0].campaign).toMatchObject({
    sessionId: ex.arrival.id,
    allowance: 1,
  });
  await press(p, "战役");
  await importFirst(p);
  await enroll(p);
  await tab(p, "场次");
  await expect(p.locator(".campSession")).toContainText(
    /已成长.*青屿 · V2.*灵感/,
  );
  await expect(btn(p, grow)).toHaveCount(0);
});
test("a cancelled paid roll cannot switch sessions, including after reloading the member in another window", async ({
  page: p,
}) => {
  await group(p);
  await preview(p, ex.second.config);
  await press(p, "追加新场次");
  await titles(p).last().click();
  await btn(p, grow).last().click();
  await press(p, "检定 · 旅人素质 · 灵感");
  await expect(p.locator(".growthFunds")).toContainText("已用 1 点");
  const die = (await p.locator(".growthPage").innerText()).match(
    /1d100 \[\d+\] = \d+/,
  )?.[0];
  expect(die).toBeTruthy();
  p.once("dialog", (d) => d.accept());
  await press(p, "取消成长");
  await expect(p.locator(".roleCover")).toContainText("正式版 V1");
  const reopened = await p.context().newPage();
  await open(reopened);
  await p.close();
  p = reopened;
  await expect(p.locator(".campSession").first()).toContainText(
    "请先完成「旧塔点灯」的成长",
  );
  await expect(
    p.locator(".campSession").first().getByRole("button", { name: grow }),
  ).toHaveCount(0);
  await tab(p, "成员");
  await press(p, "查看角色", "角色成长");
  await expect(p.getByLabel("成长来源").locator("option")).toHaveCount(1);
  await expect(p.getByLabel("成长来源")).toHaveValue(ex.arrival.id);
  await press(p, "开始成长");
  await expect(p.locator(".growthPage")).toContainText(die!);
  await expect(p.locator(".growthFunds")).toContainText("已用 1 点");
  await expect(btn(p, "检定 · 旅人素质 · 灵感")).toHaveCount(0);
});
test("campaign-bound first completion enforces admission, permits a draft to leave and never deletes the role with the campaign", async ({
  page: p,
}) => {
  const { bytes } = await compile(
    starterProject(starters.find((s) => s.name === "成长检定与奖励")!),
  );
  await p.route("**/catalog.json", (r) => r.fulfill({ json: [] }));
  await open(p);
  await press(p, "去规则库安装规则");
  await install(p, bytes);
  await press(p, "战役", "新建战役");
  const dialog = modal(p);
  await dialog.getByLabel("战役名称").fill("海岛");
  await dialog.getByLabel("入团时检查").selectOption("observe");
  await dialog.getByLabel("入团最低值").fill("46");
  await press(p, "创建战役", "管理成员", "新建战役角色");
  await expect(p.locator(".campHint")).toContainText("观察");
  await p.getByRole("textbox", { name: "姓名", exact: true }).fill("星槎");
  await press(p, "保存角色");
  await expect(p.getByRole("alert")).toContainText(
    /当前为 45.*入团要求为 不低于 46/,
  );
  await press(p, "返回工作区");
  await tab(p, "设置");
  await press(p, "归档战役");
  await expect(btn(p, "删除战役")).toBeDisabled();
  await tab(p, "成员");
  await expect(p.locator(".campMember")).toContainText("车卡中");
  p.once("dialog", (d) => d.accept());
  await press(p, "移出战役");
  await expect(hero(p)).toContainText("0 名成员");
  await tab(p, "设置");
  p.once("dialog", (d) => d.accept());
  await press(p, "删除战役");
  await expect(campaign(p)).toContainText("开启第一场战役");
  await press(p, "角色仓库");
  await p.locator(".openSheet").click();
  await press(p, "保存角色");
  await expect(p.locator(".roleCover")).toContainText("正式版 V1");
  await expect(p.getByText("星槎", { exact: true }).first()).toBeVisible();
});
test("stale campaign edits cannot overwrite notes; storage failure rolls back new drafts and 320px screens stay usable", async ({
  page: p,
  context,
}) => {
  await group(p);
  const other = await context.newPage();
  await open(other);
  await expect(btn(other, grow)).toBeEnabled();
  await writeNote(p);
  await press(other, "登记场次");
  await modal(other).getByLabel("场次名称").fill("不应写入");
  await press(other, "保存场次");
  await expect(modal(other).getByRole("alert")).toContainText("其他窗口");
  await press(other, "取消", "刷新战役");
  await expect(other.locator(".campPrivate")).toContainText(note);
  await expect(titles(other)).toHaveCount(1);
  await other.close();
  await tab(p, "成员");
  await p.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
      if (this.name === "campaigns") {
        IDBObjectStore.prototype.put = put;
        throw new DOMException("Insufficient storage", "QuotaExceededError");
      }
      return put.apply(this, args);
    };
  });
  await press(p, "新建战役角色");
  await expect(campaign(p).getByRole("alert")).toBeVisible();
  await p.reload();
  await expect(hero(p)).toContainText("1 名成员");
  await p.setViewportSize({ width: 320, height: 680 });
  await fit(p.locator("html"));
  await fit(campaign(p));
  await fit(p.locator(".campSection"));
  await p.setViewportSize({ width: 360, height: 1380 });
  await snap(campaign(p), "small");
  await p.setViewportSize({ width: 320, height: 680 });
  await press(p, "登记场次");
  await fit(modal(p));
  await press(p, "取消", "新建战役");
  await expect(modal(p).getByLabel("战役名称")).toBeVisible();
  await press(p, "添加资源");
  await fit(modal(p));
  await press(p, "取消");
  await tab(p, "成员");
  await fit(p.locator(".campSection"));
  await press(p, "角色仓库");
  await expect(p.locator(".openSheet")).toHaveCount(1);
});
