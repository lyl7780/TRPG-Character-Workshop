import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { loadMod } from "../src/loader";
import { packProject } from "../src/studio/project";
import { starterProject, starters } from "../src/studio/start";
import { selection } from "../src/data";
import { newTable } from "../src/studio/records";
import { btn, panel, download, start, studioServer } from "./studioHelpers";

const previewURL = studioServer();

test("A checklist locates duplicate names by ID and lets the author fix a draft across panels", async ({
  page: p,
}) => {
  const project = starterProject(starters[1]);
  const d = project.def;
  d.manifest.version = "draft";
  const n = d.flows.nodes[1];
  if (n.type !== "page") throw Error();
  n.out.confirm = "";
  d.pages[1].title = d.pages[0].title;
  d.pages[1].components.unshift(d.pages[0].components.pop()!);
  const first = selection(d, "first")!;
  const other = selection(d, "other")!;
  other.label = first.label = "路线选择";
  delete other.table;
  const second = newTable(d, "行李");
  second.columns = [
    { id: "weight", type: "integer", label: "重量" },
    { id: "price", type: "integer", label: "重量" },
  ];
  second.rows = [
    { id: "river", name: "沿河", description: "第一条" },
    { id: "second", name: "", description: "需要定位的记录" },
  ];
  await p.goto("/#/studio");
  await p.getByLabel("选择工程或 MOD").setInputFiles({
    name: "checks.trpgproject",
    mimeType: "application/zip",
    buffer: Buffer.from(packProject(project)),
  });
  const checks = async (pattern: RegExp) => {
    await btn(p, "工程检查").click();
    await p.getByRole("dialog").getByRole("button", { name: pattern }).click();
  };
  await expect(btn(p, "试跑")).toBeDisabled();
  await btn(p, "工程检查").click();
  await expect(p.locator(".checkList button")).toHaveCount(4);
  await p.screenshot({ path: "output/studio/editor-checks.png" });
  await p.setViewportSize({ width: 360, height: 840 });
  expect(
    await p
      .getByRole("dialog")
      .evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBe(0);
  await p.keyboard.press("Escape");
  await expect(p.getByRole("dialog")).toHaveCount(0);
  await p.setViewportSize({ width: 1280, height: 900 });
  await checks(/三段版本号/);
  await expect(p.getByLabel("版本号")).toBeFocused();
  await p.getByLabel("版本号").fill("1.0.0");
  await checks(/确认出口未连接/);
  await expect(p.locator('.graphNode[data-node="step1"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await p.getByLabel("确认目标").selectOption("finish");
  await checks(/选择数据表并添加/);
  await expect(p.locator('[data-anchor="field:other"]')).toBeFocused();
  await p.getByLabel("来源数据表").selectOption({ label: "路线" });
  await checks(/列名缺失或重复/);
  await expect(p.locator('[data-anchor="column:price"]')).toBeFocused();
  await expect(p.getByLabel("数据表名称")).toHaveValue("行李");
  await p.locator('[data-anchor="column:price"] input').first().fill("价格");
  await checks(/未命名的记录/);
  await expect(p.getByLabel("记录说明")).toHaveValue("需要定位的记录");
  await p.getByLabel("记录名称").fill("沿河");
  await expect(btn(p, "试跑")).toBeEnabled();
  await btn(p, "工程检查").click();
  await expect(p.getByRole("dialog")).toContainText("结构与引用检查通过");
  await p
    .getByRole("dialog")
    .getByRole("button", { name: /车卡流程/ })
    .click();
  await expect(btn(p, "导出 MOD")).toBeEnabled();
});

test("A broken bonus and a broken die point to their own editors", async ({
  page: p,
}) => {
  await start(p);
  await panel(p, "计算与条件");
  await btn(p, "添加条件加值").click();
  await p.getByLabel("加值名称").fill("同名条件");
  await btn(p, "添加条件加值").click();
  await p.getByLabel("加值名称").last().fill("同名条件");
  await btn(p, "手写公式").last().click();
  await p.getByLabel("加值公式").last().fill("floor(spent / 0)");
  await p.getByLabel("骰点公式").fill("4d6kh0");
  await panel(p, "车卡流程");
  await btn(p, "工程检查").click();
  await expect(p.locator(".checkList button")).toHaveCount(2);
  await p.locator(".checkList button").filter({ hasText: "除数" }).click();
  await expect(p.locator(".formulaCard").last()).toBeFocused();
  await p.getByLabel("加值公式").last().fill("1");
  await btn(p, "工程检查").click();
  await p.locator(".checkList button").filter({ hasText: "骰点公式" }).click();
  await expect(p.locator('[data-anchor="roll:inspiration"]')).toBeFocused();
  await p.getByLabel("骰点公式").fill("4d6kh3");
  await expect(btn(p, "试跑")).toBeEnabled();
});

test("Reimported backups share version reservations, suggest the next free number and allow byte-identical downloads", async ({
  page: p,
  browser,
}, info) => {
  await p.goto("/#/studio");
  await btn(p, "从模板新建").click();
  await btn(p, "选择通用 · 基础资料页").click();
  await btn(p, "用此模板创建").click();
  await panel(p, "工程信息");
  await p.getByLabel("规则包名称").fill("漫游记录");
  const backup = info.outputPath("source.trpgproject");
  const old = info.outputPath("v1.trpgmod");
  await download(p, "备份工程", backup);
  await download(p, "导出 MOD", old);
  await btn(p, "递增版本").click();
  await download(p, "导出 MOD", info.outputPath("v2.trpgmod"));
  await btn(p, "返回工程列表").click();
  await p.getByLabel("选择工程或 MOD").setInputFiles(backup);
  const same = info.outputPath("same.trpgmod");
  await download(p, "导出 MOD", same);
  expect(readFileSync(same).equals(readFileSync(old))).toBe(true);
  await btn(p, "返回工程列表").click();
  await p.getByLabel("选择工程或 MOD").setInputFiles(backup);
  await panel(p, "工程信息");
  await p.getByLabel("规则包简介").fill("修订后的说明。");
  await panel(p, "车卡流程");
  let count = 0;
  p.on("download", () => count++);
  await btn(p, "导出 MOD").click();
  await expect(p.getByRole("status")).toContainText("递增版本");
  await btn(p, "改用 v1.0.2").click();
  await expect(p.getByLabel("版本号")).toHaveValue("1.0.2");
  expect(count).toBe(0);
  await btn(p, "撤销").click();
  await expect(p.getByLabel("版本号")).toHaveValue("1.0.0");
  await btn(p, "重做").click();
  const update = info.outputPath("v3.trpgmod");
  await download(p, "导出 MOD", update);
  const a = await loadMod(readFileSync(old)),
    c = await loadMod(readFileSync(update));
  expect(c.lock.id).toBe(a.lock.id);
  expect(c.lock.version).toBe("1.0.2");
  expect(c.manifest.description).toBe("修订后的说明。");
  const user = await browser.newPage();
  await user.goto(previewURL("/#/rules"));
  await expect(btn(user, "导入规则包")).toBeEnabled();
  for (const path of [old, update]) {
    await user.getByLabel("规则包文件").setInputFiles(path);
    await btn(user, "确认安装").click();
    await expect(btn(user, "开始车卡").first()).toBeVisible();
  }
  await expect(btn(user, "开始车卡")).toHaveCount(2);
  await user.close();
});
