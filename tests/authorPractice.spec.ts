import { test, expect, chromium, type Page } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { practiceURL } from "./practicePage";
import { btn, panel, studioServer } from "./studioHelpers";

studioServer();
const home = "output/studio/";
const click = (p: Page, name: string) => btn(p, name).click();
async function collect(p: Page, name: string) {
  const [out] = await Promise.all([p.waitForEvent("download"), click(p, name)]);
  return {
    name: out.suggestedFilename(),
    mimeType: "application/octet-stream",
    buffer: readFileSync(await out.path()),
  };
}
async function install(p: Page, file: Awaited<ReturnType<typeof collect>>) {
  await expect(btn(p, "导入规则包")).toBeEnabled();
  await p.getByLabel("规则包文件").setInputFiles(file);
  await click(p, "确认安装");
}
async function play(p: Page, trial: boolean) {
  const name = p.getByRole("textbox", { name: "角色名", exact: true });
  await expect(name).toHaveValue("");
  if (trial) {
    await p.getByLabel("试跑骰点").selectOption("fixed");
    await p.getByLabel("待用骰面").fill("5 4 1 2");
  } else await expect(p.getByLabel("试跑骰点")).toHaveCount(0);
  await name.fill(trial ? "陆桥" : "芦笙");
  await click(p, "掷骰");
  await click(p, "重掷");
  await click(p, "确认重掷");
  await click(p, "观星员");
  for (const [key, value] of [
    ["调查", "7"],
    ["记录", "3"],
    ["故乡", "雾港"],
  ]) {
    await p.getByRole("textbox", { name: new RegExp(key) }).fill(value);
  }
  await click(p, trial ? "完成试跑" : "保存角色");
}

test("the offline exercise remembers only task answers, supports working without storage and clears only its own notes", async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 360, height: 844 });
  await p.goto(practiceURL());
  await p.locator("nav button").nth(1).click();
  await p.locator("section:visible summary").click();
  await p.locator("#answer").selectOption({ label: "看提示后完成" });
  await p.locator("textarea").fill("在第 2 步找到了姓名格");
  await p.reload();
  await expect(p.locator("textarea")).toHaveValue("在第 2 步找到了姓名格");
  await expect(p.locator("#progress")).toHaveText("1 / 5");
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
  const saved = await collect(p, "导出试用记录");
  expect(saved.buffer.toString()).toContain("看提示后完成　展开过提示");
  const [advanced] = await Promise.all([
    p.context().waitForEvent("page"),
    p.locator("#switch").click(),
  ]);
  await expect(advanced.locator("#progress")).toHaveText("0 / 7");
  await advanced.setViewportSize({ width: 320, height: 740 });
  await advanced.locator("textarea").fill("进阶备注");
  await advanced.locator("#answer").selectOption({ label: "独立完成" });
  for (const step of await advanced.locator("nav button").all()) {
    await step.click();
    await advanced.locator("section:visible summary").click();
    expect(
      await advanced.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320);
  }
  const advancedReport = await collect(advanced, "导出试用记录");
  expect(advancedReport.name).not.toBe(saved.name);
  expect(advancedReport.buffer.toString()).toContain("进阶备注");
  expect(advancedReport.buffer.toString()).not.toContain("姓名格");
  await advanced.close();
  await p.reload();
  await expect(p.locator("textarea")).toHaveValue("在第 2 步找到了姓名格");
  await p.evaluate(() => localStorage.setItem("other", "untouched"));
  p.once("dialog", (d) => d.accept());
  await click(p, "清空本页记录");
  await expect(p.locator("#progress")).toHaveText("0 / 5");
  expect(await p.evaluate(() => localStorage.getItem("other"))).toBe(
    "untouched",
  );
  await p.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw Error("offline");
      },
    });
  });
  await p.reload();
  await expect(p.locator("#status")).toContainText("无法保存");
  await p.locator("textarea").fill("离线备注");
  expect((await collect(p, "导出试用记录")).buffer.toString()).toContain(
    "离线备注",
  );
});

test("exercise handout, Studio, separate player, update and five-file review work offline without exporting player data", async ({
  page: p,
  browser,
}) => {
  test.setTimeout(100000);
  const alt = process.env.TCW_PRACTICE_PLAYER;
  const other = alt ? await chromium.launch({ channel: alt }) : browser;
  const kit = await browser.newPage({ viewport: { width: 1360, height: 960 } });
  const player = await other.newPage({ viewport: { width: 390, height: 844 } });
  const errors: string[] = [];
  for (const page of [p, kit, player])
    page.on("pageerror", (e) => errors.push(e.message));
  kit.on("request", (request) => {
    if (!request.url().startsWith("file:"))
      errors.push(request.url().slice(0, 80));
  });
  try {
    await kit.context().setOffline(true);
    await kit.goto(practiceURL());
    await expect(kit.locator("#progress")).toHaveText("0 / 5");
    await kit.screenshot({ path: home + "practice-home.png", fullPage: true });
    const form = await collect(kit, "下载空白练习表");
    expect(
      form.buffer.equals(readFileSync("examples/journey/record.pdf")),
    ).toBe(true);
    await p.goto("/#/studio");
    await p
      .getByLabel("选择空白 PDF")
      .setInputFiles({ ...form, mimeType: "application/pdf" });
    await expect(p.locator(".mapProgress")).toContainText("0 / 6");
    await click(p, "制作清单");
    await p.screenshot({ path: home + "guide-form.png" });
    await click(p, "从字段批量新建");
    await click(p, "全选匹配 6 项");
    await click(p, "核对与放置");
    await p.getByLabel("角色名写入的 PDF 字段").selectOption("Hero.Name");
    await p.getByLabel("生成类型 Hero.Inspiration").selectOption("roll");
    for (const [id, label] of [
      ["Hero.Inspiration", "灵感"],
      ["Hero.Observer", "观星员"],
      ["Skill.Observe", "调查"],
      ["Skill.Note", "记录"],
      ["Hero.Story", "故乡"],
    ]) {
      await p.getByLabel("显示名称 " + id, { exact: true }).fill(label);
    }
    await p.getByLabel("骰点公式").fill("2d6");
    await p.getByLabel("重掷次数").fill("1");
    await p.getByLabel("保留最高结果").check();
    await p.setViewportSize({ width: 1360, height: 1160 });
    await p.locator(".fbSetup, .fbList").evaluateAll((els) => {
      for (const el of els) el.scrollTop = 0;
    });
    await p.screenshot({ path: home + "guide-name.png" });
    await click(p, "应用 6 个绑定");
    await panel(p, "成卡展示");
    await click(p, "按车卡页面生成");
    await panel(p, "工程信息");
    await p.getByLabel("规则包名称").fill("远行手记");
    await p.getByLabel("规则包简介").fill("向山岭出发。");
    await p.getByLabel("许可").fill("Apache-2.0");
    await click(p, "制作清单");
    await click(p, "开始试跑");
    await play(p, true);
    await expect(p.locator(".cardSection:not(.cardSpotlight)")).toHaveClass(
      /spanCard/,
    );
    await click(p, "测试导出 PDF");
    const pdf = await collect(p, "下载 PDF");
    writeFileSync(home + "journey-form.pdf", pdf.buffer);
    const first = await collect(p, "导出 MOD");
    expect(first.name).toBe("远行手记-v1.0.0.trpgmod");
    await expect(p.locator(".trialRelease")).toContainText(first.name);
    await p.screenshot({ path: home + "guide-done.png", fullPage: true });
    await player.goto(new URL("/#/rules", p.url()).href);
    await install(player, first);
    await click(player, "开始车卡");
    await play(player, false);
    await expect(player.locator(".characterPage")).toContainText("规则 v1.0.0");
    const original = await player.locator(".characterPage").innerText();
    await click(player, "返回工作区");
    await click(player, "角色仓库");
    await click(player, "备份角色");
    const card = await collect(player, "完整备份（含规则包）");

    await click(p, "返回编辑器");
    await p.getByLabel("规则包简介").fill("沿山脊寻找灯塔。");
    await click(p, "制作清单");
    await expect(p.getByRole("dialog")).toContainText("修改后待复测");
    await p.screenshot({ path: home + "guide-update.png" });
    await click(p, "改用 v1.0.1");
    await click(p, "试跑");
    await click(p, "复测上次试跑");
    await expect(p.locator(".trialResult")).toContainText("保持一致");
    const next = await collect(p, "导出 MOD");
    expect(next.name).toBe("远行手记-v1.0.1.trpgmod");
    await click(p, "返回编辑器");
    const project = await collect(p, "备份工程");
    expect(project.name).toContain("远行手记-v1.0.1");
    await click(player, "规则库");
    await install(player, next);
    await expect(btn(player, "开始车卡")).toHaveCount(2);
    await expect(
      player.locator(".ruleBody").filter({ hasText: "v1.0.1" }),
    ).toContainText("沿山脊寻找灯塔。");
    await click(player, "角色仓库");
    await player.getByRole("button", { name: /芦笙.*1\.0\.0/ }).click();
    expect(await player.locator(".characterPage").innerText()).toBe(original);

    await kit.locator("#review").click();
    const summary = kit.locator("#summary");
    const choose = (label: string, file: typeof first) =>
      kit.getByLabel(label, { exact: true }).setInputFiles(file);
    await choose("新版工程备份", project);
    await choose("新版 MOD", next);
    await choose("旧角色完整备份", card);
    await choose("试跑 PDF", form);
    await choose("首版 MOD", next);
    await expect(kit.locator("#slots")).toContainText("请选取 v1.0.0");
    await expect(kit.locator("#slots")).toContainText("请先核对首版");
    await expect(kit.locator("#slots")).toContainText("姓名");
    await choose("试跑 PDF", pdf);
    await choose("首版 MOD", first);
    await expect(summary).toContainText("五份练习文件均通过");
    await kit.screenshot({
      path: home + "practice-review.png",
      fullPage: true,
    });
    const report = (await collect(kit, "导出文字记录")).buffer.toString();
    expect(report.match(/　通过/g)).toHaveLength(5);
    expect(report).not.toMatch(
      /芦笙|陆桥|雾港|\.trpgproject|\.trpgmod|\.trpgchar/,
    );
    expect(report.match(/未尝试/g)).toHaveLength(5);
    await click(kit, "清除首版 MOD");
    await expect(summary).toContainText("已通过 1 项");
    await kit.reload();
    await kit.locator("#review").click();
    await expect(summary).toContainText("已通过 0 项");
    expect(errors).toEqual([]);
  } finally {
    await kit.close();
    await player.close();
    if (alt) await other.close();
  }
});
