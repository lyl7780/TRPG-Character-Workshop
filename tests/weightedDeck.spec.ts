import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import {
  btn,
  panel,
  download,
  studioServer,
  openStarter,
  table,
  paste,
} from "./studioHelpers";
import { unpackProject } from "../src/studio/project";
import { deckFields } from "../src/deck";
import { loadMod } from "../src/loader";
import { unpackCharacter, verifyBackup } from "../src/backup";

studioServer();
const editor = (p: Page) => p.getByRole("dialog", { name: "无放回抽取" });
const cards = (p: Page) => p.locator(".deckCard strong");
const hero = (p: Page) =>
  p.getByRole("textbox", { name: "角色名", exact: true });
const queue = (p: Page) => p.getByRole("textbox", { name: "待用抽牌位置" });
const odds = (p: Page) =>
  editor(p).getByRole("table", { name: "下一张牌的抽取概率" });
async function startEditing(p: Page) {
  await openStarter(p, "加权抽取");
  await panel(p, "规则数据");
  await btn(p, "无放回抽取").click();
  await editor(p).getByRole("button", { name: "初探" }).click();
  await btn(p, "编辑抽牌").click();
}

test("interactive odds follow changing intervals on phone and desktop without consuming cards or changing the project", async ({
  page: p,
}) => {
  await startEditing(p);
  const box = editor(p);
  await expect(box.getByLabel("抽牌筛选列")).toHaveValue("open");
  await expect(box.getByLabel("抽牌权重列")).toHaveValue("chance");
  const summary = box.locator(".deckOdds summary");
  await expect(summary).toContainText("满堆 3 张 · 总权重 10");
  await expect(summary).toContainText("筛除 1 条 · 零权重 1 条");
  await summary.click();
  const position = box.getByLabel("试算抽牌位置");
  const result = box.locator(".oddsResult b");
  await expect(odds(p).locator("tbody tr")).toHaveText([
    /贝壳\s*1–5\s*50%/,
    /海玻璃\s*6–8\s*30%/,
    /琥珀\s*9–10\s*20%/,
  ]);
  await position.fill("11");
  await expect(btn(p, "取走此牌")).toBeDisabled();
  await position.fill("6");
  await expect(result).toHaveText("命中 · 海玻璃");
  for (const [width, height] of [
    [320, 568],
    [390, 830],
    [720, 380],
    [1360, 1280],
  ]) {
    await p.setViewportSize({ width, height });
    await box
      .locator(".deckOdds")
      .evaluate((n) => n.scrollIntoView({ block: "center" }));
    for (const elem of [
      box,
      box.locator(".rollSetBody"),
      box.locator(".deckOdds"),
      box.locator(".oddsList"),
    ]) {
      expect(
        await elem.evaluate((n) => n.scrollWidth - n.clientWidth),
      ).toBeLessThanOrEqual(1);
    }
    if (width === 390 || width === 1360)
      await p.screenshot({
        path:
          "output/studio/weighted-editor" +
          (width === 390 ? "-mobile" : "") +
          ".png",
      });
  }
  await btn(p, "取走此牌").click();
  await expect(position).toHaveAttribute("max", "7");
  await expect(odds(p).locator("tbody tr")).toHaveText([
    /贝壳\s*1–5\s*71.43%/,
    /琥珀\s*6–7\s*28.57%/,
  ]);
  await btn(p, "试选琥珀，位置 6").click();
  await expect(position).toHaveValue("6");
  await expect(result).toHaveText("命中 · 琥珀");
  await btn(p, "取走此牌").click();
  await expect(result).toContainText("自动取走最后一张 · 贝壳");
  await expect(position).toHaveCount(0);
  await expect(odds(p)).toContainText("100%");
  await btn(p, "取走此牌").click();
  await expect(result).toContainText("没有可抽取的牌");
  await expect(box.getByLabel("已取牌的固定序列")).toHaveValue("6 6");
  await btn(p, "全部放回").click();
  await expect(box.getByLabel("已取牌的固定序列")).toHaveCount(0);
  await expect(position).toHaveAttribute("max", "10");
  await box.getByRole("button", { name: "取消" }).click();
  await btn(p, "试跑").click();
  await expect(p.locator(".deckHeading")).toContainText("剩余 3 / 3 张");
});

test("long numeric tables keep the matching interval visible and display tiny chances on a narrow screen", async ({
  page: p,
}) => {
  await p.goto("/#/studio");
  await btn(p, "新建空白工程").click();
  await panel(p, "规则数据");
  await table(p, "事件", true);
  await btn(p, "自定义列 0").click();
  await p.getByLabel("新列名称").fill("机会");
  await p.getByLabel("列类型").selectOption("integer");
  await btn(p, "添加列").click();
  const text = Array.from(
    { length: 500 },
    (_, i) => "事件" + (i + 1) + "\t7\t地点\t" + (i === 499 ? 1 : 1000000),
  );
  await paste(p, text.join("\n"));
  await btn(p, "无放回抽取").click();
  const box = editor(p);
  await box.getByLabel("抽牌权重列").selectOption({ label: "机会" });
  await p.setViewportSize({ width: 320, height: 670 });
  await box.locator(".deckOdds summary").click();
  const input = box.getByLabel("试算抽牌位置");
  await expect(input).toHaveAttribute("max", "499000001");
  await input.fill("499000001");
  await expect(box.locator(".oddsResult b")).toHaveText("命中 · 事件500");
  const row = box.locator(".oddsList [data-hit=true]");
  await expect(row).toContainText("<0.01%");
  const fits = () =>
    box.locator(".oddsList").evaluate((n) => {
      const r = n.querySelector("tr[data-hit=true]")!.getBoundingClientRect();
      return (
        r.top >= n.querySelector("th")!.getBoundingClientRect().bottom - 1 &&
        r.bottom <= n.getBoundingClientRect().bottom + 1 &&
        n.scrollWidth <= n.clientWidth + 1
      );
    });
  await expect.poll(fits).toBe(true);
  await btn(p, "取走此牌").click();
  await expect(box.getByLabel("已取牌的固定序列")).toHaveValue("499000001");
  await expect(input).toHaveAttribute("max", "499000000");
  await expect.poll(fits).toBe(true);
  await expect(row).toContainText("事件1");
  expect(
    await box
      .locator(".rollSetBody")
      .evaluate((n) => n.scrollWidth - n.clientWidth),
  ).toBeLessThanOrEqual(1);
});

test("shared changes need an explicit confirmation, preserve peer settings, undo together, and can be isolated", async ({
  page: p,
}, info) => {
  const click = (label: string) => btn(p, label).click();
  await startEditing(p);
  const box = editor(p),
    weight = box.getByLabel("抽牌权重列");
  await weight.selectOption("");
  await expect(btn(p, "应用抽牌")).toBeDisabled();
  await expect(box.getByRole("alert")).toContainText("确认同步");
  const sync = box.getByRole("checkbox", { name: /同步修改另外 1 个共用项/ });
  await sync.check();
  await box.getByLabel("抽牌筛选列").selectOption("");
  await expect(sync).not.toBeChecked();
  await box.getByLabel("抽牌筛选列").selectOption("open");
  await sync.check();
  await click("应用抽牌");
  const snapshot = async () => {
    const file = info.outputPath("snapshot.trpgproject");
    await download(p, "备份工程", file);
    return deckFields(unpackProject(readFileSync(file)).def).map((f) => f.deck);
  };
  const shared = { scope: "table", empty: "stop", includeColumn: "open" };
  expect(await snapshot()).toEqual([{ ...shared, redraws: 1 }, shared]);
  await click("撤销");
  const prior = { ...shared, weightColumn: "chance" };
  expect(await snapshot()).toEqual([{ ...prior, redraws: 1 }, prior]);
  await click("编辑抽牌");
  await box.getByLabel("牌堆范围").selectOption("field");
  await weight.selectOption("");
  await expect(sync).toHaveCount(0);
  await click("应用抽牌");
  expect(await snapshot()).toEqual([
    { ...shared, scope: "field", redraws: 1 },
    prior,
  ]);
});

test("create both columns from scratch, bulk paste records, then diagnose and fix a hidden weight in its exact row", async ({
  page: p,
}, info) => {
  const click = (label: string) => btn(p, label).click();
  await p.goto("/#/studio");
  await click("新建空白工程");
  await panel(p, "规则数据");
  await table(p, "风向");
  await click("自定义列 0");
  for (const [name, type] of [
    ["当季", "boolean"],
    ["频率", "integer"],
  ]) {
    await p.getByLabel("新列名称").fill(name);
    await p.getByLabel("列类型").selectOption(type);
    await click("添加列");
  }
  await paste(
    p,
    "北风\t寒潮\t是\t2\n南风\t新绿\t是\t7\n西风\t故乡\t否\n东风\t暖意\t是\t0",
  );
  await click("无放回抽取");
  const box = editor(p);
  await box.getByLabel("抽牌筛选列").selectOption({ label: "当季 为是" });
  await box.getByLabel("抽牌权重列").selectOption({ label: "频率" });
  await expect(box).toContainText("满堆 2 张 · 总权重 9");
  await click("创建抽牌");
  const file = info.outputPath("winds.trpgproject");
  await download(p, "备份工程", file);
  const { def } = unpackProject(readFileSync(file));
  expect(def.manifest.specVersion).toBe("0.2.18");
  const [a, b] = def.tables.collections![0].columns;
  expect(deckFields(def)[0].deck).toMatchObject({
    includeColumn: a.id,
    weightColumn: b.id,
  });
  await panel(p, "规则数据");
  await click("自定义列 2");
  for (const label of ["当季", "频率"])
    await expect(btn(p, "删除列" + label)).toBeDisabled();
  const check = p.getByRole("checkbox", { name: "展示", exact: true });
  await check.last().uncheck();
  await click("记录 4");
  await click("南风");
  await p.getByLabel("频率").fill("-1");
  await click("北风");
  await expect(btn(p, "试跑")).toBeDisabled();
  await click("制作清单");
  await expect(p.getByRole("dialog", { name: "制作清单" })).toContainText(
    "「南风」的「频率」",
  );
  await click("定位到规则数据");
  await expect(p.getByLabel("记录名称")).toHaveValue("南风");
  await p.getByLabel("频率").fill("7");
  await click("试跑");
  await p.getByLabel("试跑抽牌").selectOption("fixed");
  await queue(p).fill("3");
  await click("抽取 1 张");
  await expect(cards(p)).toHaveText(["南风"]);
  await expect(p.locator(".deckCard")).not.toContainText("频率");
});

test("the example follows the simulated draw through weighted history, trial replay, the character card and all PDF widget types", async ({
  page: p,
}) => {
  const click = (label: string) => btn(p, label).click();
  await openStarter(p, "加权抽取");
  await panel(p, "PDF 映射");
  await p
    .getByLabel("添加 PDF 模板")
    .setInputFiles("examples/journey/record.pdf");
  for (const [id, key] of Object.entries({
    "Hero.Name": "name",
    "Hero.Story": "first",
    "Hero.Observer": "first:glass",
    "Skill.Observe": "points",
    "Skill.Note": "second",
    "Hero.Inspiration": "points",
  }))
    await p.getByLabel("绑定 " + id).selectOption(key);
  await click("试跑");
  await hero(p).fill("海青");
  await p.getByLabel("试跑抽牌").selectOption("fixed");
  await queue(p).fill("6 8");
  await click("抽取 2 张");
  await expect(p.getByText(/本次第 2 张需要 1 至 7 的权重位置/)).toBeVisible();
  await expect(queue(p)).toHaveValue("6 8");
  await expect(cards(p)).toHaveCount(0);
  await queue(p).fill("6 6 9");
  await click("抽取 2 张");
  await expect(cards(p)).toHaveText(["海玻璃", "琥珀"]);
  await p.locator(".handHistory summary").click();
  await expect(p.locator(".handHistory")).toContainText(/权重位置\s*·\s*6、6/);
  await p.setViewportSize({ width: 1360, height: 1000 });
  await p.screenshot({
    path: "output/studio/weighted-trial.png",
    fullPage: true,
  });
  await click("下一步");
  await p.setViewportSize({ width: 320, height: 760 });
  await expect(p.locator(".deckHeading")).toContainText("剩余 1 / 3 张");
  await click("抽取 1 张");
  await expect(cards(p)).toHaveText(["贝壳"]);
  await p.locator(".handHistory summary").click();
  await expect(p.locator(".handHistory")).toContainText(/权重位置\s*·\s*自动/);
  await expect(queue(p)).toHaveValue("9");
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1);
  await click("下一步");
  await click("完成试跑");
  await p.setViewportSize({ width: 1280, height: 900 });
  const card = p.locator(".characterCard");
  await expect(card).toContainText(/发现值\s*8/);
  await expect(card).not.toContainText(/古币|星砂/);
  await click("返回编辑器");
  await click("试跑");
  await click("复测上次试跑");
  await expect(card).toContainText("海玻璃、琥珀");
  await click("测试导出 PDF");
  const file = "output/studio/weighted.pdf";
  await download(p, "下载 PDF", file);
  const form = (await PDFDocument.load(readFileSync(file))).getForm();
  for (const [id, value] of Object.entries({
    "Hero.Name": "海青",
    "Hero.Story": "海玻璃、琥珀",
    "Hero.Inspiration": "8",
    "Skill.Observe": "8",
    "Skill.Note": "贝壳",
  }))
    expect(form.getTextField(id).getText()).toBe(value);
  expect(form.getCheckBox("Hero.Observer").isChecked()).toBe(true);
});

test("formal random hands persist across refresh, full backup, a separate profile and jump editing", async ({
  page: p,
  browser,
}, info) => {
  const click = (label: string) => btn(p, label).click();
  await openStarter(p, "加权抽取");
  await panel(p, "工程信息");
  await p.getByLabel("许可").fill("Apache-2.0");
  const modPath = info.outputPath("shore.trpgmod");
  await download(p, "导出 MOD", modPath);
  expect((await loadMod(readFileSync(modPath))).manifest.specVersion).toBe(
    "0.2.18",
  );
  for (const key of ["安装到本机", "确认安装", "开始车卡"]) await click(key);
  await hero(p).fill("岚舟");
  await expect(queue(p)).toHaveCount(0);
  await click("抽取 2 张");
  await expect(cards(p)).toHaveCount(2);
  const drawn = await cards(p).allTextContents();
  await p.reload();
  await expect(cards(p)).toHaveText(drawn);
  await click("下一步");
  await click("抽取 1 张");
  await expect(cards(p)).toHaveCount(1);
  const last = await cards(p).innerText();
  expect(new Set([...drawn, last])).toEqual(
    new Set(["贝壳", "海玻璃", "琥珀"]),
  );
  await click("下一步");
  await click("保存角色");
  await expect(p.locator(".characterCard")).toContainText(/发现值\s*8/);
  await click("返回工作区");
  await click("角色仓库");
  await click("备份角色");
  const path = info.outputPath("shore.trpgchar");
  await download(p, "完整备份（含规则包）", path);
  const saved = unpackCharacter(readFileSync(path));
  await verifyBackup(saved, readFileSync(modPath));
  expect(saved.draft.draws![0].tickets).toHaveLength(2);
  expect(saved.draft.draws![1].tickets).toEqual([]);
  const fresh = await browser.newPage({
    viewport: { width: 390, height: 820 },
  });
  try {
    await fresh.goto(new URL("/", p.url()).href);
    await expect(btn(fresh, "导入角色")).toBeEnabled();
    await fresh.getByLabel("角色档文件").setInputFiles(path);
    await btn(fresh, "确认导入副本").click();
    await fresh.getByRole("button", { name: /岚舟/ }).first().click();
    const card = fresh.locator(".characterCard");
    await expect(card).toContainText(drawn.join("、"));
    await expect(card).toContainText(last);
    await btn(fresh, "编辑角色").click();
    const steps = fresh.getByRole("navigation", { name: "跳转到编辑步骤" });
    await steps.getByRole("button", { name: /涨潮/ }).click();
    await expect(cards(fresh)).toHaveText([last]);
    await steps.getByRole("button", { name: /退潮/ }).click();
    await expect(cards(fresh)).toHaveText(drawn);
    await expect(fresh.locator(".deckPanel")).toContainText(
      "正式角色的抽牌结果已锁定",
    );
    await expect(btn(fresh, "重抽")).toHaveCount(0);
  } finally {
    await fresh.close();
  }
});
