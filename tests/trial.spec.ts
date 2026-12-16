import { test, expect } from "@playwright/test";
import { addPage, packProject } from "../src/studio/project";
import { starterProject, starters } from "../src/studio/start";
import { readFileSync } from "node:fs";
import { unzipSync, strFromU8 } from "fflate";
import { btn, panel, start, download, studioServer } from "./studioHelpers";

studioServer();

test("A multi-page MOD with long custom field names fits both the phone preview and real narrow layouts", async ({
  page: p,
}) => {
  const project = starterProject(starters[0]);
  const d = project.def;
  d.model.fields[0].label = "CustomDisplayNameForThePrimaryPlayerCharacter";
  d.pages[0].title = "LongPageNameWithNoWhitespaceInBetween";
  let last = "step0";
  for (let i = 1; i <= 9; i++) {
    const id = "part" + i;
    addPage(project, last, id);
    d.pages.at(-1)!.title = "第" + i + "步 · 检查行程与物品";
    last = id;
  }
  await p.goto("/#/studio");
  await p.getByLabel("选择工程或 MOD").setInputFiles({
    name: "flow.trpgproject",
    mimeType: "application/zip",
    buffer: Buffer.from(packProject(project)),
  });
  await btn(p, "试跑").click();
  await btn(p, "手机").click();
  const view = p.locator(".trialViewport");
  expect(await view.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await p.getByLabel(d.model.fields[0].label).fill("长风");
  for (let i = 1; i <= 9; i++) await btn(p, "下一步").click();
  await expect(view.locator('nav [aria-current="step"]')).toContainText(
    "第9步",
  );
  await expect(view).toContainText("长风");
  await p.setViewportSize({ width: 360, height: 840 });
  await btn(p, "桌面").click();
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(
    360,
  );
  await btn(p, "完成试跑").click();
  await expect(p.getByText("试跑完成")).toBeVisible();
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(
    360,
  );
});

test("The same form changes width, retains choices, allocation and rerolls, and replays approved steps under new formulas", async ({
  page: p,
}, info) => {
  await start(p);
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await panel(p, "页面布局");
  await p.getByLabel("相邻文本字段分两栏显示").check();
  await p.getByLabel("允许重掷次数").fill("1");
  await btn(p, "试跑").click();
  const roll = p.getByRole("group", { name: "灵感", exact: true });
  const settings = p.getByLabel("试跑骰点");
  const pending = p.getByLabel("待用骰面");
  await settings.selectOption("fixed");
  await pending.fill("6，2");
  await p.getByLabel("姓名").fill("试跑角色甲");
  await p.getByLabel("背景").fill("仅用于调试的内容");
  await btn(p, "掷骰").click();
  await expect(p.getByRole("alert")).toContainText("固定序列不足");
  await expect(pending).toHaveValue("6，2");
  await expect(p.getByText("掷骰记录 · 0 次")).toBeVisible();
  await pending.fill("6，2 3 4 4 6");
  await btn(p, "掷骰").click();
  await expect(roll).toContainText("= 11");
  await expect(pending).toHaveValue("4 4 6");
  const columns = p.locator(".pageColumns");
  await expect(columns).toHaveCSS("display", "grid");
  await btn(p, "手机").click();
  await expect(p.locator(".trialViewport")).toHaveCSS("width", "390px");
  await expect(columns).not.toHaveCSS("display", "grid");
  await expect(p.getByLabel("背景")).toHaveValue("仅用于调试的内容");
  await expect(roll).toContainText("可重掷 1 次");
  await btn(p, "重掷").click();
  await btn(p, "确认重掷").click();
  await expect(roll).toContainText("= 14");
  await btn(p, "桌面").click();
  await expect(roll).toContainText("重掷次数已用完");
  await btn(p, "下一步").click();
  await p.getByRole("button", { name: /观星员/ }).click();
  await btn(p, "手机").click();
  await expect(p.getByRole("button", { name: /观星员/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await btn(p, "下一步").click();
  await btn(p, "给观测分配至上限").click();
  await expect(p.locator(".skill").first()).toContainText("＝ 9");
  await p.setViewportSize({ width: 360, height: 800 });
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(
    360,
  );
  await p.setViewportSize({ width: 1280, height: 900 });
  await btn(p, "编辑本页").click();
  await expect(btn(p, "分配研习点")).toHaveAttribute("aria-pressed", "true");
  await panel(p, "计算与条件");
  await p.getByLabel("骰点公式").fill("3d6+2");
  await btn(p, "试跑").click();
  await btn(p, "复测上次试跑").click();
  await expect(p.locator(".trialResult")).toContainText("14 → 16");
  await p.screenshot({ path: "output/studio/editor-comparison.png" });
  await expect(p.locator(".skill").first()).toContainText("＝ 9");
  await expect(p.getByText("掷骰记录 · 2 次")).toBeVisible();
  await btn(p, "上一步").click();
  await btn(p, "上一步").click();
  await expect(p.getByLabel("姓名")).toHaveValue("试跑角色甲");
  await expect(roll).toContainText("重掷次数已用完");
  await btn(p, "重新开始").click();
  await expect(pending).toHaveValue("6 2 3 4 4 6");
  await expect(p.getByLabel("姓名")).toHaveValue("");
  await btn(p, "返回编辑器").click();
  for (const [action, name] of [
    ["导出 MOD", "sample.trpgmod"],
    ["备份工程", "studio.trpgproject"],
  ]) {
    const dest = info.outputPath(name);
    await download(p, action, dest);
    const archive = unzipSync(readFileSync(dest));
    const json = Object.entries(archive)
      .filter(([path]) => path.endsWith(".json"))
      .map(([, v]) => strFromU8(v))
      .join("");
    expect(json).not.toContain("试跑角色甲");
    expect(json).not.toContain("仅用于调试的内容");
    expect(json).not.toContain("6 2 3 4 4 6");
  }
  await p.reload();
  await btn(p, "试跑").click();
  await expect(btn(p, "复测上次试跑")).toHaveCount(0);
  await expect(settings).toHaveValue("random");
  expect(errors).toEqual([]);
});

test("A mismatched die stops replay before the bad roll and the original sample survives a repair", async ({
  page: p,
}) => {
  await start(p);
  await btn(p, "试跑").click();
  await p.getByLabel("姓名").fill("逐风");
  await p.getByLabel("试跑骰点").selectOption("high");
  await btn(p, "掷骰").click();
  await expect(p.locator(".rollPanel")).toContainText("= 18");
  await btn(p, "下一步").click();
  await btn(p, "定位节点").click();
  await expect(btn(p, "节点 选择身份")).toHaveAttribute("aria-pressed", "true");
  await panel(p, "计算与条件");
  await p.getByLabel("骰点公式").fill("3d8");
  await btn(p, "试跑").click();
  await btn(p, "复测上次试跑").click();
  await expect(p.getByRole("alert")).toContainText("复测停在第 2 步");
  await expect(p.getByLabel("姓名")).toHaveValue("逐风");
  await expect(btn(p, "掷骰")).toBeEnabled();
  await btn(p, "编辑本页").click();
  await expect(btn(p, "基本资料")).toHaveAttribute("aria-pressed", "true");
  await p.getByLabel("骰点公式").fill("3d6");
  await btn(p, "试跑").click();
  await btn(p, "复测上次试跑").click();
  await expect(p.locator(".trialResult")).toContainText("保持一致");
  await expect(p.getByRole("button", { name: /观星员/ })).toBeVisible();
  await btn(p, "返回编辑器").click();
  await btn(p, "试跑").click();
  await btn(p, "清除上次试跑").click();
  await expect(btn(p, "复测上次试跑")).toHaveCount(0);
  await p.getByLabel("试跑骰点").selectOption("low");
  await btn(p, "掷骰").click();
  await expect(p.locator(".rollPanel")).toContainText("= 3");
});
