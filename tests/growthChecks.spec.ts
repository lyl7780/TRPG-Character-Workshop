import { expect, test, type Page, type Locator } from "@playwright/test";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { checkExamples } from "../examples/cases/checks";
import { packCharacter, unpackCharacter, verifyBackup } from "../src/backup";
import { compile, packProject, unpackProject } from "../src/studio/project";
import { capture, playCase } from "../src/studio/trialCases";
import { packCases } from "../src/studio/caseArchive";
import { journal, makeExercise } from "../examples/cases/mechanisms";
import {
  btn,
  studioServer,
  openStarter,
  panel,
  download,
} from "./studioHelpers";

const url = studioServer();
let ex: Awaited<ReturnType<typeof checkExamples>>;
let cases: Uint8Array;
test.beforeAll(async () => {
  ex = await checkExamples();
  const route = (await makeExercise(journal)).items[1];
  const { trial, issue } = await playCase(
    ex.mod,
    route,
    new AbortController().signal,
  );
  if (issue) throw Error(issue);
  cases = packCases([capture(ex.mod, trial, "登塔前")], ex.mod.lock.id);
});
const press = async (p: Page, ...names: string[]) => {
  for (const name of names) await btn(p, name).click();
};
const file = (name: string, bytes: Uint8Array) => ({
  name,
  mimeType: "application/zip",
  buffer: Buffer.from(bytes),
});
const role = (p: Page) => p.locator(".openSheet");
const group = (p: Page, label = insight) =>
  p.locator(".growthPage").getByRole("group", { name: label, exact: true });
const insight = "旅人素质 · 灵感",
  investigate = "研习项目 · 调查";
const submit = "确认成长为 V2",
  roll = "检定 · " + insight;
const fixed = (p: Page) => p.getByLabel("试算骰面序列");
const note = (p: Page) =>
  p.locator(".growthItem").getByLabel("给研习项目 · 记录分配点数");
const fit = async (loc: Locator) =>
  expect
    .poll(() => loc.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBeLessThanOrEqual(1);
const snap = async (loc: Locator, name: string) =>
  loc.screenshot({
    animations: "disabled",
    path: "output/studio/checked-" + name + ".png",
  });
async function importRole(p: Page, bytes: Uint8Array) {
  await p.goto(url("/#/characters"));
  await expect(btn(p, "导入角色")).toBeEnabled();
  await p.getByLabel("角色档文件").setInputFiles(file("登塔.trpgchar", bytes));
  await press(p, "确认导入副本");
  await expect(role(p)).toHaveCount(1);
}
async function installed(p: Page, bytes: Uint8Array) {
  await expect(btn(p, "导入规则包")).toBeEnabled();
  await p
    .getByLabel("规则包文件")
    .setInputFiles(file("观星手记.trpgmod", bytes));
  await press(p, "确认安装");
  await expect(p.getByRole("dialog")).toHaveCount(0);
}
async function start(p: Page, bytes = packCharacter(ex.role, true, ex.bytes)) {
  await importRole(p, bytes);
  await role(p).click();
}
async function cancel(p: Page) {
  p.once("dialog", async (d) => {
    expect(d.message()).toContain("沿用");
    await d.accept();
  });
  await press(p, "取消成长");
  await expect(p.locator(".roleCover")).toContainText("正式版");
}
async function archive(p: Page, path: string, snapshot = false) {
  await press(p, "备份角色");
  await download(
    p,
    snapshot ? "快照备份（不含规则包）" : "完整备份（含规则包）",
    path,
  );
  const stored = unpackCharacter(readFileSync(path));
  await verifyBackup(stored, ex.bytes);
  return stored;
}
async function checkPdf(p: Page, suffix: string) {
  const path = "output/studio/checked-" + suffix + ".pdf";
  await download(p, "下载 PDF", path);
  const form = (await PDFDocument.load(readFileSync(path))).getForm();
  for (const [field, expected] of Object.entries({
    insight: "13",
    investigate: "6",
    note: "36",
    budget: "52",
    paid: "36",
    remaining: "16",
    rolled: "9",
  }))
    expect(form.getTextField(field).getText(), field).toBe(expected);
  expect(form.getCheckBox("scribe").isChecked()).toBe(true);
  await expect(p.locator(".pdfDialog")).toHaveCount(0);
}

test("Studio promotes an existing .24 project only on opt-in, validates an edited check and reopens its exact settings", async ({
  page: p,
}, info) => {
  await p.goto(url("/#/studio"));
  await p
    .getByLabel("选择工程或 MOD")
    .setInputFiles(
      file("观星手记.trpgproject", packProject(ex.source.project)),
    );
  await panel(p, "计算与条件");
  const config = p.locator(".growthSettings");
  const field = (label: string) =>
    config.getByLabel(insight + "的" + label, { exact: true });
  await expect(field("成长方式")).toHaveValue("direct");
  await field("成长方式").selectOption("check");
  await field("检定费用").fill("0");
  await field("检定骰式").fill("1d100!");
  await expect(config.getByRole("alert")).toContainText("检定骰");
  await field("检定骰式").fill("1d100");
  await field("门槛最高值").fill("95");
  await field("通过条件").selectOption("lte");
  await expect(field("门槛最低值")).toHaveValue("");
  await field("对照门槛").selectOption("constant");
  await field("固定门槛").fill("8");
  await field("通过后提升").fill("0");
  await expect(config.getByRole("alert")).toContainText("通过后");
  await field("通过后提升").fill("2");
  await expect(config.getByRole("alert")).toHaveCount(0);
  await fit(config);
  await snap(config, "settings");
  const path = info.outputPath("draft.trpgproject");
  await download(p, "备份工程", path);
  const d = unpackProject(readFileSync(path)).def;
  expect(d.manifest.specVersion).toBe("0.2.27");
  expect(d.rules.growth!.targets[0]).toEqual({
    record: "insight",
    cost: 0,
    limit: 4,
    check: { expression: "1d100", compare: "lte", threshold: 8, gain: 2 },
  });
  await p.reload();
  await panel(p, "计算与条件");
  await expect(field("固定门槛")).toHaveValue("8");
  await field("成长方式").selectOption("direct");
  await expect(field("成长单价")).toHaveValue("1");
  await expect(field("对照门槛")).toHaveCount(0);
});

test("Batch check settings span all selected search results beyond page one, retain limits and undo in one action", async ({
  page: p,
}, info) => {
  const source = structuredClone(ex.project);
  source.def.tables.collections!.push({
    kind: "numbers",
    id: "survey",
    name: "测绘",
    columns: [],
    rows: Array.from({ length: 33 }, (_, i) => ({
      id: "course" + i,
      name: "技艺" + i,
      base: 2,
      description: "航线",
    })),
  });
  const plan = source.def.rules.growth!;
  for (let i = 0; i < 32; i++)
    plan.targets.push({ record: "course" + i, cost: 1, limit: 5 + i });
  const archive = packProject(source);
  await p.goto(url("/#/studio"));
  await p
    .getByLabel("选择工程或 MOD")
    .setInputFiles(file("观星手记.trpgproject", archive));
  await panel(p, "计算与条件");
  const config = p.locator(".growthSettings");
  await config.getByLabel("筛选可成长项目").fill("测绘");
  await config.locator(".growthBatch summary").click();
  await p.getByLabel("套用哪项检定").selectOption("investigate");
  await expect(btn(p, "套用至 32 项")).toBeEnabled();
  await expect(config.getByLabel("测绘 · 技艺31的成长方式")).toHaveCount(0);
  p.once("dialog", (d) => d.dismiss());
  await press(p, "套用至 32 项");
  await expect(config.getByLabel("测绘 · 技艺0的成长方式")).toHaveValue(
    "direct",
  );
  p.once("dialog", (d) => d.accept());
  await press(p, "套用至 32 项");
  await expect(config.getByLabel("测绘 · 技艺0的成长方式")).toHaveValue(
    "check",
  );
  const path = info.outputPath("many.trpgproject");
  await download(p, "备份工程", path);
  const saved = unpackProject(readFileSync(path));
  const targets = saved.def.rules.growth!.targets;
  expect(targets.slice(0, 3)).toEqual(plan.targets.slice(0, 3));
  expect(targets).toHaveLength(35);
  for (const [i, t] of targets.slice(3).entries())
    expect(t).toEqual({
      record: "course" + i,
      limit: 5 + i,
      cost: 0,
      check: plan.targets[1].check,
    });
  await compile(saved);
  await press(p, "撤销");
  await expect(config.getByLabel("测绘 · 技艺0的成长方式")).toHaveValue(
    "direct",
  );
  await press(p, "重做");
  await expect(config.getByLabel("测绘 · 技艺0的通过后提升")).toHaveValue("2");
});

test("The standalone check starter supports reproducible boundary tests and consumes no partial sequence on bad input", async ({
  page: p,
}) => {
  await openStarter(p, "成长检定与奖励");
  await press(p, "试跑");
  await p.getByRole("textbox", { name: "姓名", exact: true }).fill("星槎");
  await press(p, "完成试跑", "试算成长");
  await p.getByLabel("指定试算骰面").check();
  await fixed(p).fill("78 7");
  await press(p, "检定 · 观察");
  await expect(p.locator(".growthTrial").getByRole("alert")).toContainText(
    "第 2 枚应为 1 至 6",
  );
  await expect(fixed(p)).toHaveValue("78 7");
  await expect(btn(p, "检定 · 观察")).toBeEnabled();
  await fixed(p).fill("78，5 10");
  await press(p, "检定 · 观察", "检定 · 攀登");
  await expect(fixed(p)).toHaveValue("");
  await expect(p.locator(".growthReceipt")).toContainText(
    /观察 通过 \+5.*攀登 未通过/,
  );
  await press(p, "预览成长后角色卡");
  await expect(p.getByRole("dialog", { name: "成长后角色卡" })).toContainText(
    /观察\s*50/,
  );
  await press(p, "关闭大图", "重置试算");
  await fixed(p).fill("45 8");
  await press(p, "检定 · 观察", "检定 · 攀登");
  await expect(p.locator(".growthReceipt")).toContainText(
    /观察 未通过.*攀登 通过 \+2/,
  );
  await expect(fixed(p)).toHaveValue("");
  await press(p, "结束试算");
  await expect(p.locator(".trialCard .characterCard")).toContainText(
    /观察\s*45/,
  );
});

test("An author exports a clipped checked reward and new funding from a replay without touching the saved case", async ({
  page: p,
}) => {
  await p.goto(url("/#/studio"));
  await p
    .getByLabel("选择工程或 MOD")
    .setInputFiles(file("观星手记.trpgproject", packProject(ex.project)));
  await panel(p, "计算与条件");
  await p.setViewportSize({ width: 1350, height: 1210 });
  await snap(p.locator(".growthSettings"), "config");
  await press(p, "试跑", "试跑案例");
  await expect(btn(p, "导入案例")).toBeEnabled();
  p.once("dialog", (d) => d.accept());
  await p
    .getByLabel("选择案例文件")
    .setInputFiles(file("登塔.trpgtests", cases));
  await press(p, "带入试跑", "试算成长");
  await p.getByLabel("指定试算骰面").check();
  await fixed(p).fill("76 6 8");
  await press(p, roll, "检定 · " + investigate);
  await note(p).fill("1");
  await expect(group(p)).toContainText("实际 +4");
  await expect(p.locator(".growthReview")).toContainText(/预算\s*36\s*52/);
  await expect(p.locator(".growthFunds")).toContainText("已用 2 点");
  await fit(p.locator(".growthTrial"));
  await snap(p.locator(".growthTrial"), "simulation");
  await press(p, "试算后导出 PDF");
  await checkPdf(p, "trial");
  await press(p, "结束试算", "试跑案例", "全部复测");
  await expect(p.locator(".caseList button span")).toHaveText("一致");
});

test("Formal rolls survive refresh, decline and cancellation. Both backup modes and a duplicate retain the results", async ({
  page: p,
  browser,
}, info) => {
  const own = structuredClone(ex.project);
  own.def.rules.growth!.targets[0].check = {
    expression: "1d100",
    compare: "gt",
    threshold: 0,
    gain: "1d6",
  };
  const { mod, bytes } = await compile(own);
  const base = { ...ex.role, lock: mod.lock };
  await start(p, packCharacter(base, true, bytes));
  await press(p, "角色成长");
  await expect(p.getByText("指定试算骰面")).toHaveCount(0);
  await note(p).fill("1");
  await press(p, roll);
  const receipt = group(p).locator("small").first();
  await expect(receipt).toContainText("1d100 [");
  const text = await receipt.innerText();
  await expect(btn(p, roll)).toHaveCount(0);
  await expect(p.locator(".growthFunds")).toContainText("已用 2 点");
  await p.reload();
  await expect(receipt).toHaveText(text);
  await press(p, "放弃提升");
  await expect(group(p)).toContainText("已放弃提升");
  await expect(p.locator(".growthFunds")).toContainText("已用 2 点");
  await p.reload();
  await expect(btn(p, "恢复提升")).toBeEnabled();
  await press(p, "恢复提升");
  await expect(receipt).toHaveText(text);
  await cancel(p);
  await expect(p.locator(".checkNotice")).toContainText("已保留 1 项");
  await press(p, "返回工作区", "角色仓库");
  const held = info.outputPath("held.trpgchar");
  let pending: ReturnType<typeof unpackCharacter> | undefined;
  for (const option of ["完整备份（含规则包）", "快照备份（不含规则包）"]) {
    const file = option.includes("快照")
      ? info.outputPath("snap.trpgchar")
      : held;
    await press(p, "备份角色");
    await download(p, option, file);
    const archive = unpackCharacter(readFileSync(file));
    await verifyBackup(archive, bytes);
    expect(!!archive.bytes).toBe(file === held);
    expect(archive.reserved).toHaveLength(1);
    expect(archive.draft.advances).toBeUndefined();
    if (pending) expect(archive.reserved).toEqual(pending.reserved);
    else pending = archive;
  }
  await press(p, "复制角色");
  await role(p).filter({ hasText: "副本 1" }).click();
  await press(p, "角色成长");
  await expect(receipt).toHaveText(text);
  await expect(note(p)).toHaveValue("0");
  await expect(p.locator(".growthFunds")).toContainText("已用 1 点");
  const other = await browser.newPage();
  try {
    await start(other, readFileSync(held));
    await press(other, "角色成长");
    await expect(group(other).locator("small").first()).toHaveText(text);
    await expect(btn(other, roll)).toHaveCount(0);
    await press(other, submit, "版本历史");
    other.once("dialog", (d) => d.accept());
    await press(other, "恢复为 V3", "角色成长");
    await expect(group(other).locator("small").first()).toHaveText(text);
    await expect(btn(other, roll)).toHaveCount(0);
  } finally {
    await other.close();
  }
});

test("An all-failed session is auditable and can be confirmed at 360px without an artificial gain", async ({
  page: p,
}, info) => {
  await p.setViewportSize({ width: 360, height: 820 });
  await start(p, packCharacter(ex.failed, false, ex.bytes));
  await expect(group(p)).toContainText("未通过");
  await expect(group(p, investigate)).toContainText("未通过");
  await expect(p.locator(".growthFunds")).toContainText("已用 1 点");
  await expect(btn(p, submit)).toBeEnabled();
  await fit(p.locator("body"));
  await fit(group(p));
  await snap(p.locator(".growthPage"), "mobile");
  await press(p, submit);
  await p.locator(".growthLog summary").click();
  await expect(p.locator(".growthLog")).toContainText(/灵感 未通过 · 消耗 1/);
  await expect(p.locator(".growthLog")).toContainText(/调查 未通过 · 消耗 0/);
  await expect(p.locator(".growthLog")).toContainText("1d100 [9] = 9");
  await press(p, "返回工作区", "角色仓库");
  const data = await archive(p, info.outputPath("failed.trpgchar"));
  expect(data.draft.snapshot.values).toEqual(ex.role.snapshot.values);
  expect(data.draft.advances![0].entries.map((e) => e.amount)).toEqual([0, 0]);
});

test("Held, uncommitted and confirmed rewards persist through copy, IDB failure, PDF export and V1 restoration", async ({
  page: p,
}, info) => {
  await start(
    p,
    packCharacter(ex.pending, false, ex.bytes, {
      ancestors: [{ draft: ex.role, at: 1 }],
    }),
  );
  await expect(btn(p, submit)).toBeEnabled();
  await expect(group(p)).toContainText("实际 +4");
  await expect(group(p, investigate)).toContainText("通过 +2");
  await fit(p.locator(".growthPage"));
  await snap(p.locator(".growthPage"), "player");
  await p.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
      if (this.name === "versions") {
        IDBObjectStore.prototype.put = put;
        throw new DOMException("Not enough room", "QuotaExceededError");
      }
      return put.apply(this, args);
    };
  });
  await press(p, submit);
  await expect(p.getByRole("alert")).toContainText("未能保存");
  await expect(group(p)).toContainText("1d100 [76] = 76");
  await press(p, "重试保存");
  await expect(p.locator(".roleCover")).toContainText("正式版 V2");
  await press(p, "导出可填 PDF");
  await checkPdf(p, "growth");
  await p.locator(".growthLog summary").click();
  await expect(p.locator(".growthLog")).toContainText("雨后登塔");
  await expect(p.locator(".growthLog")).toContainText("实际 +4");
  await snap(p.locator(".growthLog"), "log");
  await press(p, "版本历史");
  p.once("dialog", (d) => d.accept());
  await press(p, "恢复为 V3");
  await expect(p.locator(".roleCover")).toContainText("正式版 V3");
  await press(p, "返回工作区", "角色仓库");
  const data = await archive(p, info.outputPath("restored.trpgchar"));
  expect(data.reserved).toEqual(ex.pending.growthDraft!.checks);
  expect(data.history?.ancestors[1].draft.advances).toEqual(
    ex.complete.advances,
  );
  await role(p).click();
  await press(p, "角色成长");
  await expect(note(p)).toHaveValue("0");
  await expect(group(p)).toContainText("1d6 [6] = 6");
  await group(p).getByRole("button", { name: "放弃提升" }).click();
  await press(p, "确认成长为 V4");
  await p.locator(".growthLog summary").click();
  await expect(p.locator(".growthLog")).toContainText(
    "灵感 已放弃提升 · 消耗 1",
  );
  await press(p, "返回工作区", "角色仓库");
  const data2 = await archive(p, info.outputPath("declined.trpgchar"));
  expect(data2.reserved).toBeUndefined();
  expect(data2.draft.snapshot.values.insight).toBe(9);
  expect(data2.draft.snapshot.values.investigate).toBe(6);
});

test("Migration keeps a cancelled attempt in an independent copy, and blocks replacing the check rule", async ({
  page: p,
}) => {
  await importRole(
    p,
    packCharacter(
      ex.role,
      true,
      ex.bytes,
      undefined,
      ex.start.growthDraft!.checks,
    ),
  );
  await press(p, "规则库");
  const p2 = structuredClone(ex.project);
  p2.def.manifest.version = "1.3.0";
  p2.def.rules.growth!.targets[0].limit = 6;
  await installed(p, (await compile(p2)).bytes);
  p2.def.manifest.version = "1.4.0";
  p2.def.rules.growth!.targets[0].check!.expression = "1d20";
  await installed(p, (await compile(p2)).bytes);
  await press(p, "角色仓库");
  await role(p).click();
  await press(p, "预览新版规则");
  const modal = p.getByRole("dialog", { name: "预览新版规则" });
  await expect(modal).toContainText("成长检定");
  await expect(btn(p, "创建新版副本")).toBeDisabled();
  const options = modal.getByRole("combobox");
  await options.selectOption({ index: 1 });
  await expect(modal.locator(".migrationStatus")).toContainText(
    "可创建正式副本",
  );
  await press(p, "创建新版副本");
  await expect(p.locator(".roleCover")).toContainText("v1.3.0");
  await press(p, "角色成长");
  await expect(group(p)).toContainText("实际 +4");
  await expect(btn(p, roll)).toHaveCount(0);
  await press(p, submit, "返回工作区", "角色仓库");
  await expect(role(p)).toHaveCount(2);
  await role(p).filter({ hasText: "正式版 V1" }).click();
  await expect(p.locator(".roleCover")).toContainText("正式版 V1");
  await expect(p.locator(".checkNotice")).toContainText("已保留 1 项");
});
