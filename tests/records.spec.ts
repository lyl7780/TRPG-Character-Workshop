import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import {
  btn,
  panel,
  studioServer,
  download,
  table,
  paste,
} from "./studioHelpers";
import { loadMod } from "../src/loader";
import { unpackProject } from "../src/studio/project";
import { optionsFor } from "../src/data";

const previewURL = studioServer();

async function choose(p: Page, source: string) {
  await btn(p, "从模板新建").click();
  await btn(p, "选择" + source).click();
  await btn(p, "用此模板创建").click();
  await expect(btn(p, "返回工程列表")).toBeVisible();
}
test("New table descriptions wrap inside both cards at desktop and phone widths", async ({
  page: p,
}) => {
  await p.goto("/#/studio");
  await btn(p, "新建空白工程").click();
  await panel(p, "规则数据");
  await btn(p, "新建数据表").click();
  const dialog = p.getByRole("dialog", { name: "新建数据表" });
  await dialog.getByLabel("数据表名称").fill("旅途见闻");
  const cards = dialog.locator(".tableKinds button");
  await expect(cards).toHaveCount(2);
  for (const width of [1366, 720, 480, 360, 320]) {
    await p.setViewportSize({ width, height: 760 });
    await cards.nth(width < 600 ? 1 : 0).click();
    expect(await dialog.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
    const positions = await cards.evaluateAll((buttons) =>
      buttons.map((b) => {
        const box = b.getBoundingClientRect();
        const text = b.querySelector("small")!;
        const description = text.getBoundingClientRect();
        const title = b.querySelector("b")!.getBoundingClientRect();
        return {
          top: box.top,
          inside:
            description.left >= box.left &&
            description.right <= box.right &&
            description.top >= title.bottom &&
            description.bottom <= box.bottom,
          overflow: Math.max(
            b.scrollWidth - b.clientWidth,
            text.scrollWidth - text.clientWidth,
          ),
        };
      }),
    );
    expect(positions.every((pos) => pos.inside && pos.overflow === 0)).toBe(
      true,
    );
    if (width >= 720) expect(positions[0].top).toBe(positions[1].top);
    if (width <= 360)
      expect(positions[1].top).toBeGreaterThan(positions[0].top);
    await expect(btn(p, "创建数据表")).toBeInViewport();
  }
  await btn(p, "创建数据表").click();
  await expect(p.getByLabel("数据表名称")).toHaveValue("旅途见闻");
  await expect(p.getByLabel("允许点数分配")).toBeChecked();
  const longName = "一段很长的名称" + "A".repeat(90);
  await p.getByLabel("数据表名称").fill(longName);
  await paste(p, longName + "\t8\t说明");
  for (const width of [320, 768, 1280]) {
    await p.setViewportSize({ width, height: 800 });
    for (const selector of [".tableRail button", ".recordList button"]) {
      const entry = p.locator(selector);
      await expect(entry).toHaveAttribute("title", longName);
      await expect(entry).toHaveCSS("white-space", "normal");
      expect(
        await entry.evaluate((b) => {
          const box = b.getBoundingClientRect();
          const count = b.querySelector("small")!.getBoundingClientRect();
          return (
            count.right <= box.right &&
            count.left > box.left &&
            b.scrollWidth === b.clientWidth
          );
        }),
      ).toBe(true);
    }
  }
  await expect(p.getByLabel("记录名称")).toHaveValue(longName);
});
test("The template picker never silently selects a preset, handles unavailable catalogs and clones projects independently", async ({
  page: p,
}, info) => {
  let requests = 0;
  p.on("request", (request) => {
    if (request.url().endsWith(".trpgmod")) requests++;
  });
  await p.route("**/catalog.json", (route) => route.fulfill({ json: [] }));
  await p.goto("/#/studio");
  await btn(p, "从模板新建").click();
  await expect(btn(p, "用此模板创建")).toBeDisabled();
  await p.getByLabel("搜索模板").fill("多选");
  await expect(p.locator(".templateList button")).toHaveCount(1);
  await btn(p, "选择通用 · 共用选项与多选").click();
  await expect(btn(p, "用此模板创建")).toBeEnabled();
  await p.getByLabel("搜索模板").fill("资料页");
  await expect(btn(p, "用此模板创建")).toBeDisabled();
  await btn(p, "取消").click();
  await expect(p.locator(".projectOpen")).toHaveCount(0);
  await p.route("**/catalog.json", (route) => route.abort());
  await choose(p, "通用 · 共用选项与多选");
  await panel(p, "工程信息");
  await p.getByLabel("规则包名称").fill("远游");
  const original = await p.getByLabel("包标识").inputValue();
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await btn(p, "返回工程列表").click();
  await choose(p, "本机工程 · 远游");
  await panel(p, "工程信息");
  await expect(p.getByLabel("包标识")).not.toHaveValue(original);
  await expect(p.getByLabel("规则包名称")).toHaveValue("远游 · 副本");
  await panel(p, "规则数据");
  await p.getByLabel("记录名称").fill("北线");
  const path = info.outputPath("copy.trpgproject");
  await download(p, "备份工程", path);
  const copy = unpackProject(readFileSync(path));
  expect(optionsFor(copy.def, "first")[0].name).toBe("北线");
  await btn(p, "返回工程列表").click();
  await expect(p.locator(".projectOpen")).toHaveCount(2);
  await p.locator(".projectOpen").last().click();
  await panel(p, "规则数据");
  await expect(p.getByLabel("记录名称")).toHaveValue("沿河");
  expect(requests).toBe(0);
});
test("Preset integrity failures never open a project and a separately installed package remains usable offline", async ({
  page: p,
}) => {
  await p.goto("/#/rules");
  await expect(btn(p, "导入规则包")).toBeEnabled();
  await p.getByLabel("规则包文件").setInputFiles("public/starlight.trpgmod");
  await btn(p, "确认安装").click();
  await expect(btn(p, "开始车卡")).toBeVisible();
  await p.goto("/#/studio");
  const original = JSON.parse(readFileSync("public/catalog.json", "utf8"));
  await p.route("**/catalog.json", (route) =>
    route.fulfill({ json: [{ ...original[0], digest: "a".repeat(64) }] }),
  );
  await btn(p, "从模板新建").click();
  await p.getByLabel("模板来源").selectOption("站点预设");
  await btn(p, "选择站点预设 · 星灯档案").click();
  await btn(p, "用此模板创建").click();
  await expect(p.getByRole("dialog").getByRole("alert")).toContainText(
    "不一致",
  );
  await expect(p.locator(".projectOpen")).toHaveCount(0);
  await p.route("**/*.trpgmod", (route) => route.abort());
  await p.getByLabel("模板来源").selectOption("已安装");
  await btn(p, "选择已安装 · 星灯档案").click();
  await btn(p, "用此模板创建").click();
  await expect(btn(p, "节点 基本资料")).toBeVisible();
  await panel(p, "工程信息");
  await expect(p.getByLabel("包标识")).not.toHaveValue(original[0].id);
  await expect(p.getByLabel("版本号")).toHaveValue("1.0.0");
  await panel(p, "规则数据");
  await expect(p.locator(".tableRail button")).toHaveCount(2);
});

test("Long multi-select tables keep search and let players review and remove picks in selection order", async ({
  page: p,
}) => {
  await p.goto("/#/studio");
  await choose(p, "通用 · 共用选项与多选");
  await panel(p, "规则数据");
  await paste(p, "过桥\n入谷\n穿城\n西行\n走水道\n走旧路\n经风塔");
  await btn(p, "试跑").click();
  await p.setViewportSize({ width: 360, height: 800 });
  const list = p.getByRole("group", { name: "备选路线" });
  const find = list.getByRole("searchbox");
  const item = (name: string) =>
    list.getByRole("button", { name, exact: true });
  await find.fill("风塔");
  await item("经风塔").click();
  await find.fill("过桥");
  await item("过桥").click();
  await find.fill("穿城");
  await expect(item("穿城")).toBeDisabled();
  await item("只看已选").click();
  await expect(list.locator(".option")).toHaveText(["经风塔", "过桥"]);
  await item("经风塔").click();
  await item("返回列表").click();
  await expect(find).toHaveValue("穿城");
  await expect(item("穿城")).toBeEnabled();
  await item("只看已选").click();
  await item("过桥").click();
  await expect(find).toHaveValue("穿城");
  await expect(item("只看已选")).toBeDisabled();
  expect(await list.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
});
test("A MOD author can build linked tables, use a shared source twice, change display fields and export typed choices to a real form", async ({
  page: p,
  browser,
}, info) => {
  const mistakes: string[] = [];
  p.on("pageerror", (e) => mistakes.push(e.message));
  await p.goto("/#/studio");
  await choose(p, "通用 · 基础资料页");
  await panel(p, "规则数据");
  await table(p, "学派");
  await paste(p, "云系\n雨系");
  await table(p, "法术");
  await btn(p, "自定义列 0").click();
  for (const [name, type] of [
    ["消耗", "integer"],
    ["范围", "text"],
    ["持续", "boolean"],
    ["所属", "reference"],
  ]) {
    await p.getByLabel("新列名称").fill(name);
    await p.getByLabel("列类型").selectOption(type);
    if (type === "reference")
      await p.getByLabel("关联表").selectOption({ label: "学派" });
    await btn(p, "添加列").click();
  }
  await btn(p, "批量添加").click();
  await p.getByLabel("粘贴记录").fill("流云\t描述\t1\t自身\t是\t错误名称");
  await expect(p.getByRole("alert")).toContainText("关联记录");
  await expect(btn(p, "确认添加")).toBeDisabled();
  await p
    .getByLabel("粘贴记录")
    .fill(
      "流云\t轻风环绕\t1\t自身\t是\t云系\n细雨\t小雨落下\t2\t周围\t否\t雨系\n晨雾\t雾气弥漫\t3\t前方\t是\t云系\n留用",
    );
  await btn(p, "确认添加").click();
  await expect(p.getByLabel("消耗")).toHaveValue("1");
  await expect(p.getByLabel("所属").locator("option:checked")).toHaveText(
    "云系",
  );
  await btn(p, "留用").click();
  await btn(p, "归档记录").click();
  await btn(p, "归档 1").click();
  await expect(p.getByLabel("记录名称")).toHaveValue("留用");
  await btn(p, "恢复记录").click();
  await btn(p, "记录 4").click();
  await btn(p, "留用").click();
  await btn(p, "归档记录").click();
  await p.getByLabel("搜索记录").fill("轻风");
  await expect(p.locator(".recordList button")).toHaveCount(1);
  await p.getByLabel("搜索记录").fill("");
  await p.locator(".tableRail").getByRole("button", { name: /学派/ }).click();
  await expect(btn(p, "删除数据表")).toBeDisabled();
  await expect(btn(p, "归档记录")).toBeDisabled();
  await expect(p.locator(".recordEditor")).toContainText("法术 · 流云 / 所属");
  await p.getByLabel("记录名称").fill("云之学派");
  await table(p, "储备", true);
  await paste(p, "精力\t4\t剩余精力");
  await panel(p, "页面布局");
  await btn(p, "新建文本字段").click();
  await p
    .locator('[data-control="input"]')
    .last()
    .getByLabel("字段名称")
    .fill("代号");
  const choices = p.locator('[data-control="choice"]');
  for (const label of ["专长", "准备列表"]) {
    await btn(p, "选项列表").click();
    await choices.last().getByLabel("字段名称").fill(label);
    await choices
      .last()
      .getByLabel("来源数据表")
      .selectOption({ label: "法术" });
  }
  await choices.last().getByLabel("选择方式").selectOption("many");
  await expect(choices.last().getByLabel("最多可选")).toHaveValue("2");
  await choices.last().getByLabel("最少选择").fill("2");
  await expect(choices.last()).toContainText("2 个字段共用");
  await panel(p, "计算与条件");
  await btn(p, "添加加值").click();
  await p.getByLabel("触发选项").selectOption({ label: "专长 · 流云" });
  await p.getByLabel("加值", { exact: true }).fill("3");
  await btn(p, "添加条件加值").click();
  await p.getByLabel("适用选项").selectOption({ label: "准备列表 · 流云" });
  await btn(p, "手写公式").click();
  await p.getByLabel("触发条件").fill("base >= 4");
  await p.getByLabel("加值公式").fill("2");
  await panel(p, "工程信息");
  await p.getByLabel("规则包名称").fill("云游录");
  await p.getByLabel("角色名称来源").selectOption({ label: "代号" });
  await p.getByLabel("副标题来源").selectOption({ label: "专长" });
  await panel(p, "PDF 映射");
  await p
    .getByLabel("添加 PDF 模板")
    .setInputFiles("examples/starlight/pdf/standard.pdf");
  for (const [field, label] of [
    ["Hero.Name", "文本 · 代号"],
    ["Hero.Story", "选择结果 · 准备列表 · field."],
    ["Hero.Inspiration", "选择结果 · 专长 · 消耗"],
    ["Hero.Observer", "准备列表 · 流云"],
    ["Skill.Observe", "数值项 · 精力"],
  ]) {
    const box = p.getByLabel("绑定 " + field);
    const option = box.locator("option").filter({ hasText: label }).first();
    await expect(option).toHaveCount(1);
    await box.selectOption((await option.getAttribute("value"))!);
  }
  await panel(p, "页面布局");
  p.once("dialog", (e) => e.dismiss());
  await choices.last().getByLabel("来源数据表").selectOption({ label: "学派" });
  await expect(
    choices.last().getByLabel("来源数据表").locator("option:checked"),
  ).toHaveText("法术");
  p.once("dialog", (e) => e.accept());
  await choices.last().getByLabel("来源数据表").selectOption({ label: "学派" });
  await expect(
    choices.last().getByLabel("来源数据表").locator("option:checked"),
  ).toHaveText("学派");
  await btn(p, "撤销").click();
  await expect(
    choices.last().getByLabel("来源数据表").locator("option:checked"),
  ).toHaveText("法术");
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await p.reload();
  await panel(p, "规则数据");
  await p.locator(".tableRail").getByRole("button", { name: /法术/ }).click();
  await expect(p.getByLabel("所属").locator("option:checked")).toHaveText(
    "云之学派",
  );
  await p.screenshot({ path: "output/studio/custom-tables.png" });
  await p.setViewportSize({ width: 360, height: 800 });
  expect(
    await p
      .locator(".panelBody")
      .evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBe(0);
  await p.setViewportSize({ width: 1280, height: 900 });
  const pkg = info.outputPath("shared.trpgmod");
  await download(p, "导出 MOD", pkg);
  const mod = await loadMod(readFileSync(pkg));
  expect(mod.rules.modifiers?.[0].selected).toBeDefined();
  expect(mod.pdf.bindings).toHaveLength(5);
  const fresh = await browser.newPage();
  fresh.on("pageerror", (e) => mistakes.push(e.message));
  await fresh.goto(previewURL("/#/rules"));
  await expect(btn(fresh, "导入规则包")).toBeEnabled();
  await fresh.getByLabel("规则包文件").setInputFiles(pkg);
  await btn(fresh, "确认安装").click();
  await btn(fresh, "开始车卡").click();
  await fresh.getByLabel("角色名").fill("隐藏名");
  await fresh.getByLabel("代号").fill("晴岚");
  const first = fresh.getByRole("group", { name: "专长" });
  const prepared = fresh.getByRole("group", { name: "准备列表" });
  await expect(first).toContainText("所属 · 云之学派");
  await expect(first).not.toContainText("留用");
  await first.getByRole("button", { name: /细雨/ }).click();
  await prepared.getByRole("button", { name: /流云/ }).click();
  await btn(fresh, "保存角色").click();
  await expect(fresh.getByRole("alert")).toContainText("至少选择 2 项");
  await prepared.getByRole("button", { name: /晨雾/ }).click();
  await expect(prepared.getByRole("button", { name: /细雨/ })).toBeDisabled();
  await expect(first.getByRole("button", { name: /流云/ })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await btn(fresh, "保存角色").click();
  await expect(
    fresh.getByRole("heading", { name: "晴岚", exact: true }),
  ).toBeVisible();
  await fresh.reload();
  await expect(
    fresh.getByRole("heading", { name: "晴岚", exact: true }),
  ).toBeVisible();
  await expect(fresh.locator(".skillChoice strong")).toHaveText("6");
  await expect(fresh.locator(".roleTop").locator("..")).toContainText(
    "细雨 · 规则",
  );
  await btn(fresh, "导出可填 PDF").click();
  const event = fresh.waitForEvent("download");
  await btn(fresh, "下载 PDF").click();
  const pdf = await event;
  expect(pdf.suggestedFilename()).toContain("晴岚");
  expect(pdf.suggestedFilename()).not.toContain("隐藏名");
  await pdf.saveAs("output/studio/custom-tables.pdf");
  const form = (
    await PDFDocument.load(readFileSync("output/studio/custom-tables.pdf"))
  ).getForm();
  expect(form.getTextField("Hero.Name").getText()).toBe("晴岚");
  expect(form.getTextField("Hero.Inspiration").getText()).toBe("2");
  expect(form.getTextField("Hero.Story").getText()).toBe("流云、晨雾");
  expect(form.getCheckBox("Hero.Observer").isChecked()).toBe(true);
  expect(form.getTextField("Skill.Observe").getText()).toBe("6");
  await fresh.close();
  expect(mistakes).toEqual([]);
});
test("Authors can convert a bound text field and assign a whole dynamic numeric table to a pool", async ({
  page: p,
}, info) => {
  await p.goto("/#/studio");
  await choose(p, "通用 · 基础资料页");
  await panel(p, "规则数据");
  await table(p, "路线");
  await paste(p, "东线\n西线");
  await table(p, "进度", true);
  await paste(p, "抵达\t1");
  await table(p, "时长", true);
  await paste(p, "总天数\t3");
  await panel(p, "页面布局");
  await btn(p, "新建文本字段").click();
  await p.getByLabel("字段名称").last().fill("行程");
  await panel(p, "PDF 映射");
  await p
    .getByLabel("添加 PDF 模板")
    .setInputFiles("examples/starlight/pdf/standard.pdf");
  await p.getByLabel("绑定 Hero.Name").selectOption("name");
  const input = p.getByLabel("绑定 Hero.Story");
  const source = await input
    .locator("option")
    .filter({ hasText: "行程" })
    .getAttribute("value");
  await input.selectOption(source!);
  await panel(p, "页面布局");
  await p.getByLabel("字段类型 · 行程").selectOption("choice");
  await p.getByLabel("来源数据表").selectOption({ label: "路线" });
  await btn(p, "点数分配").click();
  await p.getByLabel("分配来源").selectOption({ label: "进度" });
  await expect(p.locator(".skillTargets")).not.toContainText("总天数");
  await panel(p, "规则数据");
  await p.locator(".tableRail").getByRole("button", { name: /进度/ }).click();
  await paste(p, "出发\t0");
  await panel(p, "页面布局");
  await expect(p.locator(".skillTargets")).toContainText("出发");
  await panel(p, "PDF 映射");
  await expect(input).toHaveValue(source!);
  const file = info.outputPath("scoped.trpgmod");
  await download(p, "导出 MOD", file);
  const mod = await loadMod(readFileSync(file));
  expect(mod.rules.pool.table).toBe(
    mod.tables.collections!.find((t) => t.name === "进度")!.id,
  );
  await btn(p, "试跑").click();
  await expect(
    p
      .getByRole("group", { name: "行程" })
      .getByRole("button", { name: "东线" }),
  ).toBeVisible();
  const pool = p.getByRole("group", { name: "点数池" });
  await expect(pool).toContainText("出发");
  await expect(pool).not.toContainText("总天数");
});
test("Slow preset files can be cancelled or time out without creating a project", async ({
  page: p,
}) => {
  await p.clock.install();
  await p.goto("/#/studio");
  let release!: () => void;
  const delay = new Promise<void>((resolve) => {
    release = resolve;
  });
  await p.route("**/*.trpgmod", async (route) => {
    await delay;
    await route.fulfill({ body: readFileSync("public/starlight.trpgmod") });
  });
  async function start() {
    await btn(p, "从模板新建").click();
    await btn(p, "选择站点预设 · 星灯档案").click();
    const request = p.waitForRequest("**/*.trpgmod");
    await btn(p, "用此模板创建").click();
    await request;
    await expect(btn(p, "正在读取…")).toBeDisabled();
  }
  try {
    await start();
    await btn(p, "取消").click();
    await expect(p.getByRole("dialog")).toHaveCount(0);
    await start();
    await p.clock.fastForward(31000);
    await expect(p.getByRole("dialog").getByRole("alert")).toContainText(
      "读取模板超时",
    );
    await expect(p.locator(".projectOpen")).toHaveCount(0);
  } finally {
    release();
  }
  await btn(p, "选择通用 · 基础资料页").click();
  await btn(p, "用此模板创建").click();
  await btn(p, "返回工程列表").click();
  await expect(p.locator(".projectOpen")).toHaveCount(1);
  await expect(p.locator(".projectOpen")).toContainText("基础资料页");
});
test("Installed templates load independently while the site catalog is still pending", async ({
  page: p,
}) => {
  await p.goto("/#/rules");
  await expect(btn(p, "导入规则包")).toBeEnabled();
  await p.getByLabel("规则包文件").setInputFiles("public/starlight.trpgmod");
  await btn(p, "确认安装").click();
  await expect(btn(p, "开始车卡")).toBeVisible();
  await p.goto("/#/studio");
  let release!: () => void;
  const delay = new Promise<void>((resolve) => {
    release = resolve;
  });
  await p.route("**/catalog.json", async (route) => {
    await delay;
    await route.abort();
  });
  try {
    await btn(p, "从模板新建").click();
    const item = btn(p, "选择已安装 · 星灯档案");
    await expect(item).toBeVisible({ timeout: 3000 });
    await item.click();
    await btn(p, "用此模板创建").click();
    await expect(btn(p, "节点 基本资料")).toBeVisible();
  } finally {
    release();
  }
});
