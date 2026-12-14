import { test, expect, type Page } from "@playwright/test";
import { preview, type PreviewServer } from "vite";
import { mkdirSync, readFileSync } from "node:fs";
import { loadMod } from "../src/loader";
import { unpackProject } from "../src/studio/project";
import { PDFDocument } from "pdf-lib";
import { unzipSync } from "fflate";
let server: PreviewServer;
test.beforeAll(async () => {
  mkdirSync("output/studio", { recursive: true });
  server = await preview({
    preview: { host: "127.0.0.1", port: 4173, strictPort: true },
  });
});
test.afterAll(async () => {
  await server?.close();
});
const btn = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
async function start(p: Page) {
  p.on("pageerror", (e) => console.error(e.message));
  await p.goto("/");
  await btn(p, "Studio").click();
  await btn(p, "从星灯模板新建").click();
  await expect(btn(p, "节点 基本资料")).toBeVisible();
}
const panel = (p: Page, name: string) =>
  p.locator(".studioRail").getByRole("button", { name, exact: true }).click();
async function download(p: Page, name: string, file: string) {
  const result = p.waitForEvent("download", { timeout: 12000 });
  await btn(p, name).click();
  await (await result).saveAs(file);
}
test("Studio flow, data, playtest, backup and install published version in a clean workspace", async ({
  page: p,
  browser,
}) => {
  await start(p);
  await btn(p, "节点 完成校验").click();
  await p.screenshot({ path: "output/studio/flow.png" });
  await btn(p, "节点 基本资料").click();
  await btn(p, "连接确认").click();
  await btn(p, "节点 核对角色").click();
  await expect(btn(p, "试跑")).toBeDisabled();
  await btn(p, "撤销").click();
  await expect(btn(p, "试跑")).toBeEnabled();
  await btn(p, "在此后插入页面").click();
  await p.getByLabel("页面标题").fill("核实资料");
  await btn(p, "编辑页面内容").click();
  await btn(p, "新建文本字段").click();
  await p.getByLabel("字段名称").fill("故乡");
  await btn(p, "上移故乡").click();
  await panel(p, "工程信息");
  await p.getByLabel("规则包名称").fill("远行手记");
  await p.getByLabel("包标识").fill("demo.journey");
  await p
    .getByLabel("规则包简介")
    .fill("循着山路上的线索，寻找一条失落的古道。");
  await panel(p, "规则数据");
  await p.getByLabel("技能名称").first().fill("调查");
  await p.getByLabel("基础值").first().fill("5");
  await p.getByLabel("技能说明").first().fill("寻找遗失的路标。");
  await p.screenshot({ path: "output/studio/data.png" });
  await p.getByRole("button", { name: /身份表/ }).click();
  await p
    .getByLabel("身份说明")
    .first()
    .fill("善于辨别路标，调查获得 3 点加成。");
  await panel(p, "计算与条件");
  await p.getByLabel("可分配点数").fill("2");
  await p.getByLabel("骰点公式").fill("2d6");
  await p.getByLabel("加值", { exact: true }).fill("3");
  await panel(p, "PDF 映射");
  await expect(p.getByLabel("绑定 Hero.Story")).toHaveValue("story");
  p.once("dialog", (dialog) => dialog.accept());
  await p.getByLabel("更换模板").setInputFiles("examples/journey/record.pdf");
  await expect(p.getByLabel("绑定 Hero.Story")).toHaveValue("");
  for (const [field, key] of Object.entries({
    "Hero.Name": "name",
    "Hero.Inspiration": "inspiration",
    "Hero.Observer": "identity.observer",
    "Skill.Observe": "skill.observe",
    "Skill.Note": "skill.note",
  })) {
    await p.getByLabel("绑定 " + field).selectOption(key);
    if (field.startsWith("Skill."))
      await p
        .locator(".mappingLine")
        .filter({ has: p.getByLabel("绑定 " + field, { exact: true }) })
        .getByRole("checkbox")
        .check();
  }
  const field = p.getByLabel("绑定 Hero.Story");
  const id = await field
    .locator("option")
    .filter({ hasText: "故乡" })
    .getAttribute("value");
  await field.selectOption(id!);
  await p.screenshot({ path: "output/studio/mapping.png" });
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await p.reload();
  await expect(btn(p, "节点 核实资料")).toBeVisible();
  await btn(p, "试跑").click();
  await p.getByLabel("姓名").fill("苏遥");
  await btn(p, "掷骰").click();
  await btn(p, "下一步").click();
  await p.getByLabel("故乡").fill("山城");
  await btn(p, "下一步").click();
  await p.getByRole("button", { name: /观星员/ }).click();
  await btn(p, "下一步").click();
  await btn(p, "下一步").click();
  await btn(p, "返回调整").click();
  await btn(p, "增加调查").click();
  await btn(p, "增加调查").click();
  await expect(p.locator(".skill").first()).toContainText("＝ 10");
  await btn(p, "下一步").click();
  await btn(p, "完成试跑").click();
  await btn(p, "测试导出 PDF").click();
  await download(p, "下载 PDF", "output/studio/journey.pdf");
  const form = (
    await PDFDocument.load(readFileSync("output/studio/journey.pdf"))
  ).getForm();
  expect(form.getTextField("Hero.Story").getText()).toBe("山城");
  expect(form.getTextField("Skill.Observe").getText()).toBe("10");
  await btn(p, "返回编辑器").click();
  const project = "output/studio/journey.trpgproject",
    pkg = "output/studio/journey.trpgmod";
  await download(p, "备份工程", project);
  await download(p, "导出 MOD", pkg);
  const m = await loadMod(readFileSync(pkg));
  expect(m.tables.skills[0].base).toBe(5);
  expect(m.flows.nodes).toHaveLength(8);
  expect(Object.keys(unzipSync(readFileSync(pkg)))).toHaveLength(8);
  expect(unpackProject(readFileSync(project)).def.tables).toEqual(m.tables);
  await panel(p, "规则数据");
  await p.getByLabel("技能说明").first().fill("沿山路寻找路标。");
  await btn(p, "导出 MOD").click();
  await expect(p.getByRole("status")).toContainText("递增版本");
  await panel(p, "工程信息");
  await btn(p, "递增版本").click();
  await download(p, "导出 MOD", "output/studio/journey-v2.trpgmod");
  expect(
    (await loadMod(readFileSync("output/studio/journey-v2.trpgmod"))).lock
      .version,
  ).toBe("1.0.1");
  await btn(p, "返回工程列表").click();
  await btn(p, "返回工坊").click();
  await expect(p.getByText(/还没有角色/)).toBeVisible();
  const fresh = await browser.newPage();
  await fresh.goto("http://127.0.0.1:4173/#/rules");
  await expect(btn(fresh, "导入规则包")).toBeEnabled();
  await fresh.getByLabel("规则包文件").setInputFiles(pkg);
  await btn(fresh, "确认安装").click();
  await btn(fresh, "开始车卡").click();
  await expect(fresh.getByText("2d6")).toBeVisible();
  await expect(fresh.getByRole("heading", { name: "远行手记" })).toBeVisible();
  await fresh.close();
});
test("Studio drag, reload, independent project import and stale writer", async ({
  page: p,
  context,
}, info) => {
  await start(p);
  const node = btn(p, "节点 基本资料");
  const box = (await node.boundingBox())!;
  await p.mouse.move(box.x + 30, box.y + 25);
  await p.mouse.down();
  await p.mouse.move(box.x + 61, box.y + 55, { steps: 8 });
  await p.mouse.up();
  await expect(p.locator(".saveState")).toHaveText("已保存");
  const left = await node.evaluate((el) => el.style.left);
  expect(left).not.toBe("54px");
  await p.reload();
  await expect(node).toBeVisible();
  expect(await node.evaluate((el) => el.style.left)).toBe(left);
  const stale = await context.newPage();
  await stale.goto(p.url());
  await expect(btn(stale, "节点 基本资料")).toBeVisible();
  await p.getByLabel("页面标题").fill("初始信息");
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await stale.getByLabel("页面标题").fill("旧窗口改动");
  await expect(stale.getByRole("status")).toContainText("其他窗口");
  const file = info.outputPath("draft.trpgproject");
  await download(stale, "备份工程", file);
  await stale.close();
  await p.reload();
  await expect(btn(p, "节点 初始信息")).toBeVisible();
  await btn(p, "返回工程列表").click();
  await p.getByLabel("选择工程或 MOD").setInputFiles(file);
  await expect(btn(p, "节点 旧窗口改动")).toBeVisible();
  await btn(p, "返回工程列表").click();
  await expect(p.locator(".projectOpen")).toHaveCount(2);
  await p.screenshot({ path: "output/studio/projects.png" });
});
test("Studio creates a minimal project from an AcroForm and imports MODs under a new version", async ({
  page: p,
}, info) => {
  await p.goto("/#/studio");
  await p
    .getByLabel("选择空白 PDF")
    .setInputFiles("examples/starlight/pdf/standard.pdf");
  await expect(btn(p, "导出 MOD")).toBeDisabled();
  await p.getByLabel("绑定 Hero.Name").selectOption("name");
  const file = info.outputPath("new.trpgmod");
  await download(p, "导出 MOD", file);
  const mod = await loadMod(readFileSync(file));
  expect(mod.pdf.bindings).toHaveLength(1);
  expect(mod.tables.skills[0].name).toBe("技能一");
  await btn(p, "返回工程列表").click();
  await p.getByLabel("选择工程或 MOD").setInputFiles(file);
  await panel(p, "工程信息");
  await expect(p.getByLabel("包标识")).toHaveValue(mod.manifest.id);
  await expect(p.getByLabel("版本号")).toHaveValue("1.0.1");
  await p.getByLabel("规则包名称").fill("");
  await expect(btn(p, "试跑")).toBeDisabled();
  const unfinished = info.outputPath("unfinished.trpgproject");
  await download(p, "备份工程", unfinished);
  expect(unpackProject(readFileSync(unfinished)).def.manifest.name).toBe("");
});
test("Studio authors conditional bonuses, moves inputs across pages and previews two columns", async ({
  page: p,
  browser,
}) => {
  await start(p);
  await btn(p, "节点 基本资料").click();
  await btn(p, "在此后插入说明").click();
  await p.getByLabel("说明标题").fill("观测须知");
  await p.getByLabel("说明正文").fill("优先投入两点观测可以触发专注。");
  await p.screenshot({ path: "output/studio/notice.png" });
  await panel(p, "页面布局");
  await btn(p, "基本资料").click();
  await btn(p, "新建文本字段").click();
  await p.getByLabel("字段名称").last().fill("故乡");
  const handle = p.locator(".formCard").last().locator(".grip");
  await handle.hover();
  const from = (await handle.boundingBox())!,
    to = (await btn(p, "选择身份").boundingBox())!;
  await p.screenshot({ path: "output/studio/layout.png" });
  await p.mouse.down();
  await p.mouse.move(from.x + 15, from.y + 3, { steps: 5 });
  await p.mouse.move(to.x + 30, to.y + 20, { steps: 14 });
  await p.mouse.up();
  await expect(btn(p, "选择身份")).toHaveAttribute("aria-pressed", "true", {
    timeout: 1000,
  });
  await expect(p.getByLabel("移动故乡到页面")).toBeVisible();
  await p.getByLabel("移动故乡到页面").selectOption({ label: "基本资料" });
  await btn(p, "上移故乡").click();
  await btn(p, "上移故乡").click();
  await p.getByLabel("相邻文本字段分两栏显示").check();
  await panel(p, "计算与条件");
  await btn(p, "添加条件加值").click();
  await p.getByLabel("触发条件").fill("roll >= 1 and spent >= 2");
  await p.getByLabel("加值公式").fill("floor(spent / 0)");
  await expect(p.locator(".formulaTest")).toContainText("除数");
  await expect(btn(p, "导出 MOD")).toBeDisabled();
  await p.getByLabel("加值公式").fill("min(3, floor(spent / 2))");
  await p.getByLabel("模拟投入").fill("1");
  await expect(p.locator(".formulaTest")).toContainText("未触发");
  await p.getByLabel("模拟投入").fill("4");
  await expect(p.locator(".formulaTest")).toContainText("触发 +2");
  await p.locator(".formulaTest").scrollIntoViewIfNeeded();
  await p.screenshot({ path: "output/studio/conditions.png" });
  await download(p, "备份工程", "output/studio/conditions.trpgproject");
  await download(p, "导出 MOD", "output/studio/conditions.trpgmod");
  const mod = await loadMod(readFileSync("output/studio/conditions.trpgmod"));
  expect(mod.manifest.specVersion).toBe("0.2.0");
  expect(mod.rules.modifiers?.[0].label).toBe("专注");
  await btn(p, "试跑").click();
  const positions = () =>
    p
      .locator(".pageColumns label")
      .evaluateAll((els) => els.map((x) => x.getBoundingClientRect().y));
  const desktop = await positions();
  expect(desktop).toHaveLength(3);
  expect(desktop[0]).toBe(desktop[1]);
  await p.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(async () => {
      const [a, b] = await positions();
      return b - a;
    })
    .toBeGreaterThan(30);
  await p.setViewportSize({ width: 1280, height: 900 });
  await p.getByLabel("姓名").fill("岑岚");
  await btn(p, "掷骰").click();
  await btn(p, "下一步").click();
  await expect(p.getByText("优先投入两点观测可以触发专注。")).toBeVisible();
  await btn(p, "下一步").click();
  await btn(p, "上一步").click();
  await expect(p.getByRole("heading", { name: "观测须知" })).toBeVisible();
  await btn(p, "下一步").click();
  await p.getByRole("button", { name: /观星员/ }).click();
  await btn(p, "下一步").click();
  await btn(p, "增加观测").click();
  await expect(p.locator(".skill").first()).not.toContainText("专注");
  await btn(p, "增加观测").click();
  await expect(p.locator(".skill").first()).toContainText("专注 1");
  await btn(p, "减少观测").click();
  await expect(p.locator(".skill").first()).not.toContainText("专注");

  const fresh = await browser.newPage();
  await fresh.goto("http://127.0.0.1:4173/#/rules");
  await expect(btn(fresh, "导入规则包")).toBeEnabled();
  await fresh
    .getByLabel("规则包文件")
    .setInputFiles("output/studio/conditions.trpgmod");
  await btn(fresh, "确认安装").click();
  await btn(fresh, "开始车卡").click();
  await fresh.getByLabel("姓名").fill("苏遥");
  await btn(fresh, "掷骰").click();
  await btn(fresh, "下一步").click();
  await expect(fresh.locator(".stepNotice")).toBeVisible();
  await fresh.reload();
  await expect(fresh.locator(".stepNotice")).toBeVisible();
  await btn(fresh, "下一步").click();
  await fresh.getByRole("button", { name: /观星员/ }).click();
  await btn(fresh, "下一步").click();
  for (let i = 0; i < 6; i++) await btn(fresh, "增加观测").click();
  await btn(fresh, "下一步").click();
  await btn(fresh, "保存角色").click();
  await expect(fresh.locator(".breakdown")).toContainText("专注 · 条件加值");
  await expect(fresh.locator(".breakdown dd").last()).toHaveText("12");
  await btn(fresh, "导出可填 PDF").click();
  await download(fresh, "下载 PDF", "output/studio/conditions.pdf");
  const form = (
    await PDFDocument.load(readFileSync("output/studio/conditions.pdf"))
  ).getForm();
  expect(form.getTextField("Skill.Observe").getText()).toBe("12");
  await btn(fresh, "编辑角色").click();
  await fresh.getByRole("button", { name: /观测须知/ }).click();
  await expect(fresh.locator(".stepNotice")).toBeVisible();
  await fresh.close();
});
test("Studio page navigation and full-row fields survive export, mobile and real play", async ({
  page: p,
  browser,
}) => {
  await start(p);
  await panel(p, "页面布局");
  await btn(p, "基本资料").click();
  await p.getByLabel("相邻文本字段分两栏显示").check();
  await p.getByLabel("背景独占一行").check();
  const expand = () => p.locator(".layoutEditor summary").click();
  await expand();
  await p.getByLabel("前进按钮文字").fill("选择我的身份");
  await p.getByLabel("按钮位置").selectOption("top");
  await p.getByLabel("按钮对齐").selectOption("center");
  await btn(p, "手机布局").click();
  await expect(p.locator(".demoFields")).toHaveAttribute("data-columns", "1");
  await btn(p, "桌面布局").click();
  await expect(p.locator(".demoFields")).toHaveAttribute("data-columns", "2");
  await btn(p, "恢复默认按钮").click();
  await expect(p.getByLabel("前进按钮文字")).toHaveValue("");
  await btn(p, "撤销").click();
  await expect(p.getByLabel("前进按钮文字")).toHaveValue("选择我的身份");
  await btn(p, "选择身份").click();
  await expand();
  await p.getByLabel("返回按钮文字").fill("修改资料");
  await p.getByLabel("前进按钮文字").fill("分配研习点");
  await p.getByLabel("按钮对齐").selectOption("end");
  await p.locator(".layoutEditor").scrollIntoViewIfNeeded();
  await p.screenshot({ path: "output/studio/buttons.png" });
  await btn(p, "核对角色").click();
  await expand();
  await expect(p.getByLabel("前进按钮文字")).toHaveCount(0);
  await expect(p.locator(".layoutActions")).toContainText("保存角色");
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await p.reload();
  await expect(btn(p, "节点 基本资料")).toBeVisible();
  await download(p, "备份工程", "output/studio/buttons.trpgproject");
  await download(p, "导出 MOD", "output/studio/buttons.trpgmod");
  await btn(p, "试跑").click();
  await expect(btn(p, "选择我的身份")).toBeVisible();
  const fresh = await browser.newPage();
  await fresh.goto("http://127.0.0.1:4173/#/rules");
  await expect(btn(fresh, "导入规则包")).toBeEnabled();
  await fresh
    .getByLabel("规则包文件")
    .setInputFiles("output/studio/buttons.trpgmod");
  await btn(fresh, "确认安装").click();
  await btn(fresh, "开始车卡").click();
  const next = btn(fresh, "选择我的身份");
  await expect(next).toBeEnabled();
  const pos = await fresh
    .locator(".pageColumns label")
    .evaluateAll((labels) =>
      labels.map((l) => l.getBoundingClientRect().width),
    );
  expect(pos[1]).toBeGreaterThan(pos[0] * 1.8);
  expect((await next.boundingBox())!.y).toBeLessThan(
    (await fresh.getByLabel("姓名").boundingBox())!.y,
  );
  await next.click();
  await expect(fresh.getByRole("alert")).toContainText("姓名");
  await fresh.getByLabel("姓名").fill("黎星");
  await btn(fresh, "掷骰").click();
  await next.click();
  await expect(btn(fresh, "修改资料")).toBeVisible();
  const bar = (await fresh.locator(".actions").boundingBox())!;
  const forward = (await btn(fresh, "分配研习点").boundingBox())!;
  const back = (await btn(fresh, "修改资料").boundingBox())!;
  expect(forward.x + forward.width).toBeCloseTo(bar.x + bar.width, 0);
  expect(forward.x - back.x - back.width).toBeLessThan(20);
  await fresh.setViewportSize({ width: 360, height: 800 });
  await expect(btn(fresh, "修改资料")).toBeVisible();
  await fresh.screenshot({
    path: "output/studio/buttons-mobile.png",
    fullPage: true,
  });
  expect(await fresh.evaluate(() => document.documentElement.scrollWidth)).toBe(
    360,
  );
  await btn(fresh, "修改资料").click();
  await expect(fresh.getByLabel("姓名")).toHaveValue("黎星");
  await expect(fresh.getByText("掷骰记录 · 1 次")).toBeVisible();
  await fresh.close();
});
test("Blank canvas supports independent nodes, free wiring and a text-only player MOD", async ({
  page: p,
  browser,
}, info) => {
  await p.route("**/starlight.trpgmod", (route) => route.abort());
  await p.goto("/#/studio");
  await btn(p, "新建空白工程").click();
  await expect(p.locator(".graphNode")).toHaveCount(0);
  await expect(btn(p, "展示页面")).toBeEnabled();
  await p.screenshot({ path: "output/studio/blank-canvas.png" });
  await download(p, "备份工程", info.outputPath("empty.trpgproject"));
  const empty = unpackProject(
    readFileSync(info.outputPath("empty.trpgproject")),
  );
  expect(empty.def.pages).toHaveLength(0);
  expect(empty.def.model.fields).toHaveLength(0);
  expect(empty.def.tables.skills).toHaveLength(0);
  await btn(p, "创建完成").click();
  await btn(p, "添加节点").click();
  await btn(p, "展示页面").click();
  await p.getByLabel("页面标题").fill("角色信息");
  await expect(p.getByLabel("确认目标")).toHaveValue("");
  await btn(p, "编辑页面内容").click();
  await btn(p, "新建文本字段").click();
  await panel(p, "车卡流程");
  await btn(p, "节点 角色信息").click();
  await btn(p, "连接确认").click();
  await btn(p, "节点 创建完成").click();
  await expect(btn(p, "试跑")).toBeEnabled();
  await btn(p, "节点 创建完成").click();
  await btn(p, "删除节点并断开连线").click();
  await btn(p, "节点 角色信息").click();
  await btn(p, "连接确认").click();
  await btn(p, "添加节点").click();
  await btn(p, "创建完成").click();
  await expect(btn(p, "试跑")).toBeEnabled();
  await btn(p, "添加节点").click();
  await btn(p, "完成校验").click();
  await expect(btn(p, "试跑")).toBeDisabled();
  await btn(p, "删除节点并断开连线").click();
  await expect(btn(p, "试跑")).toBeEnabled();
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await p.reload();
  await expect(btn(p, "节点 角色信息")).toBeVisible();
  await btn(p, "试跑").click();
  await p.getByLabel("角色名").fill("黎星");
  await btn(p, "完成试跑").click();
  await expect(p.getByText("试跑完成")).toBeVisible();
  await expect(btn(p, "测试导出 PDF")).toHaveCount(0);
  await btn(p, "返回编辑器").click();
  const file = info.outputPath("scratch.trpgmod");
  await download(p, "导出 MOD", file);
  expect(
    Object.keys(unzipSync(readFileSync(file))).some((x) => x.endsWith(".pdf")),
  ).toBe(false);
  const fresh = await browser.newPage();
  await fresh.goto("http://127.0.0.1:4173/#/rules");
  await expect(btn(fresh, "导入规则包")).toBeEnabled();
  await fresh.getByLabel("规则包文件").setInputFiles(file);
  await btn(fresh, "确认安装").click();
  await btn(fresh, "开始车卡").click();
  await fresh.getByLabel("角色名").fill("黎星");
  await btn(fresh, "保存角色").click();
  await expect(btn(fresh, "编辑角色")).toBeEnabled();
  await fresh.reload();
  await expect(fresh.getByRole("heading", { name: "黎星" })).toBeVisible();
  await expect(btn(fresh, "导出可填 PDF")).toHaveCount(0);
  await fresh.close();
  await panel(p, "PDF 映射");
  await p
    .getByLabel("添加 PDF 模板")
    .setInputFiles("examples/starlight/pdf/standard.pdf");
  await expect(p.getByLabel("绑定 Hero.Name")).toBeVisible();
  await p.getByLabel("绑定 Hero.Name").selectOption({ index: 1 });
  await btn(p, "试跑").click();
  await p.getByLabel("角色名").fill("林澈");
  await btn(p, "完成试跑").click();
  await expect(btn(p, "测试导出 PDF")).toBeVisible();
});

test("Canvas menu overlays the paper and ports support drag, click, cancel and undo", async ({
  page: p,
}) => {
  await p.goto("/#/studio");
  await btn(p, "新建空白工程").click();
  await btn(p, "展示页面").click();
  const first = btn(p, "节点 页面 1");
  const before = await first.boundingBox();
  await btn(p, "添加节点").click();
  await expect(btn(p, "流程说明")).toBeVisible();
  expect(await first.boundingBox()).toEqual(before);
  await p.screenshot({ path: "output/studio/node-picker.png" });
  await p.keyboard.press("Escape");
  await expect(btn(p, "流程说明")).toHaveCount(0);
  await btn(p, "添加节点").click();
  await btn(p, "展示页面").click();
  const second = btn(p, "节点 页面 2");
  await btn(p, "放大画布").click();
  const confirm = btn(p, "从「页面 1」的确认出口连线");
  const back = btn(p, "从「页面 2」的返回出口连线");
  await confirm.dragTo(second);
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await expect(confirm).toHaveClass(/connected/);
  await expect(p.getByLabel("确认目标")).not.toHaveValue("");
  const target = await p.getByLabel("确认目标").inputValue();
  await back.click();
  await first.click();
  await expect(back).toHaveClass(/connected/);
  await confirm.click();
  await btn(p, "断开连线").click();
  await expect(p.getByLabel("确认目标")).toHaveValue("");
  await btn(p, "撤销").click();
  await expect(p.getByLabel("确认目标")).toHaveValue(target);
  await confirm.click();
  await p.keyboard.press("Escape");
  await expect(confirm).toHaveAttribute("aria-pressed", "false");
  await expect(p.getByLabel("确认目标")).toHaveValue(target);
  await confirm.click();
  await p.locator(".graphPaper").click({ position: { x: 15, y: 15 } });
  await expect(confirm).toHaveAttribute("aria-pressed", "false");
  await expect(first).toHaveCSS("left", "54px");
  await btn(p, "添加节点").click();
  await btn(p, "创建完成").click();
  const end = btn(p, "节点 创建完成");
  await back.dragTo(end);
  await expect(back).toHaveClass(/connected/);
  await expect(p.getByLabel("返回目标")).not.toHaveValue("");
  await confirm.dragTo(end);
  await expect(p.getByLabel("确认目标")).not.toHaveValue(target);
  await expect(p.getByLabel("确认目标")).not.toHaveValue("");
  await btn(p, "撤销").click();
  await expect(p.getByLabel("确认目标")).toHaveValue(target);
  await btn(p, "从「页面 2」的确认出口连线").click();
  await end.click();
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await p.reload();
  await expect(confirm).toHaveClass(/connected/);
  await second.click();
  await panel(p, "页面布局");
  await expect(p.getByLabel("页面标题")).toHaveValue("页面 2");
  await btn(p, "页面 1").click();
  await panel(p, "车卡流程");
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await p.setViewportSize({ width: 360, height: 800 });
  await btn(p, "添加节点").click();
  await expect(btn(p, "流程说明")).toBeInViewport();
  await p.screenshot({ path: "output/studio/ports-mobile.png" });
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(
    360,
  );
});
test("Blank Studio configures points in place, builds multiple roll and pool cards and exports their effective values", async ({
  page: p,
  browser,
}, info) => {
  await p.goto("/#/studio");
  await btn(p, "新建空白工程").click();
  await btn(p, "展示页面").click();
  await p.getByLabel("页面标题").fill("角色生成");
  await btn(p, "从「角色生成」的确认出口连线").click();
  await btn(p, "添加节点").click();
  await btn(p, "创建完成").click();
  await panel(p, "页面布局");
  await btn(p, "新建文本字段").click();
  await btn(p, "点数分配").click();
  const pools = p.locator('[data-control="pool"]');
  const first = pools.first();
  const budget = first.getByLabel("可分配点数");
  await budget.fill("40");
  await first.getByLabel("点数池名称").fill("职业点");
  for (const name of ["观察", "洞察"]) {
    await first.getByLabel("新技能名称").fill(name);
    await first.getByRole("button", { name: "添加技能" }).click();
  }
  await first.getByLabel("观察投入上限").fill("30");
  await first.getByLabel("允许分配给洞察").uncheck();
  await expect(btn(p, "试跑")).toBeDisabled();
  await expect(first.getByRole("alert")).toContainText("30");
  await first.getByLabel("允许分配给洞察").check();
  await first.getByRole("button", { name: "试分配" }).click();
  await first.getByLabel("给观察分配点数").fill("20");
  await expect(first).toContainText("剩余 20 / 40");
  await first.getByRole("button", { name: "给洞察分配至上限" }).click();
  await expect(first).toContainText("剩余 0 / 40");
  await first.getByRole("button", { name: "清零洞察的投入" }).click();
  await expect(first).toContainText("剩余 20 / 40");
  await first.evaluate((e) => e.scrollIntoView({ block: "start" }));
  await p.screenshot({ path: "output/studio/pool-settings.png" });
  await first.getByRole("button", { name: "收起试分配" }).click();
  await btn(p, "点数分配").click();
  await expect(pools).toHaveCount(2);
  await pools.last().getByLabel("点数池名称").fill("兴趣点");
  await pools.last().getByLabel("可分配点数").fill("8");
  await pools.last().getByLabel("允许分配给洞察").uncheck();
  const rolls = p.locator('[data-control="roll"]');
  await btn(p, "掷骰").dragTo(first);
  await expect(rolls).toHaveCount(1);
  await expect(p.locator(".componentCard").nth(1)).toHaveAttribute(
    "data-control",
    "roll",
  );
  await rolls.first().getByLabel("字段名称").fill("力量");
  await rolls.first().getByLabel("骰点公式").fill("4d6kh3");
  await expect(rolls.first().getByLabel("允许重掷次数")).toHaveValue("1");
  await rolls
    .first()
    .getByLabel("结果加到技能")
    .selectOption({ label: "观察" });
  await btn(p, "掷骰").dragTo(first);
  await expect(rolls).toHaveCount(2);
  await rolls.last().getByLabel("字段名称").fill("敏捷");
  await rolls.last().getByLabel("骰点公式").fill("2d6+6");
  await rolls.last().getByLabel("重掷取值").selectOption("highest");
  await rolls.last().getByLabel("允许重掷次数").fill("2");
  await expect(p.locator(".controlTypes button")).toHaveCount(5);
  await expect(btn(p, "试跑")).toBeEnabled();
  await panel(p, "计算与条件");
  await expect(p.getByLabel("可分配点数").first()).toHaveValue("40");
  await p.getByLabel("可分配点数").last().fill("9");
  await expect(p.getByLabel("骰点公式").last()).toHaveValue("2d6+6");
  await panel(p, "PDF 映射");
  await p
    .getByLabel("添加 PDF 模板")
    .setInputFiles("examples/starlight/pdf/standard.pdf");
  for (const [field, match] of Object.entries({
    "Hero.Name": "角色名",
    "Hero.Inspiration": "力量",
    "Hero.Story": "敏捷",
    "Skill.Observe": "观察",
    "Skill.Note": "洞察",
  })) {
    const box = p.getByLabel("绑定 " + field);
    const id = await box
      .locator("option")
      .filter({ hasText: match })
      .getAttribute("value");
    await box.selectOption(id!);
  }
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await p.reload();
  await panel(p, "页面布局");
  await expect(pools.last().getByLabel("可分配点数")).toHaveValue("9");
  await expect(pools.first().getByLabel("观察投入上限")).toHaveValue("30");
  await expect(rolls.first().getByLabel("骰点公式")).toHaveValue("4d6kh3");
  await expect(rolls.last().getByLabel("重掷取值")).toHaveValue("highest");
  await p.setViewportSize({ width: 360, height: 800 });
  await first.getByRole("button", { name: "试分配" }).click();
  await expect(first).toContainText("剩余 40 / 40");
  await first.evaluate((e) => e.scrollIntoView({ block: "start" }));
  await p.screenshot({ path: "output/studio/pool-settings-mobile.png" });
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(
    360,
  );
  expect(
    await p
      .locator(".panelBody")
      .evaluate((e) => e.scrollWidth - e.clientWidth),
  ).toBe(0);
  await p.setViewportSize({ width: 1280, height: 900 });
  await btn(p, "试跑").click();
  await p.getByLabel("角色名").fill("月白");
  await btn(p, "一键掷骰").click();
  await expect(p.getByText("掷骰记录 · 2 次")).toBeVisible();
  await expect(p.getByLabel("给观察分配点数").first()).toHaveValue("0");
  await btn(p, "返回编辑器").click();
  const file = info.outputPath("multiple.trpgmod");
  const backup = info.outputPath("multiple.trpgproject");
  await download(p, "备份工程", backup);
  await download(p, "导出 MOD", file);
  const mod = await loadMod(readFileSync(file));
  expect(mod.rules.extraPools).toHaveLength(1);
  expect(mod.rules.extraRolls).toHaveLength(1);
  expect(unpackProject(readFileSync(backup)).def.rules).toEqual(mod.rules);

  const fresh = await browser.newPage({
    viewport: { width: 1280, height: 900 },
  });
  await fresh.addInitScript(() => {
    const source = crypto.getRandomValues.bind(crypto);
    const faces = [6, 2, 5, 3, 6, 6, 1, 1, 1, 1, 1, 2];
    Object.defineProperty(crypto, "getRandomValues", {
      value: (arr: Uint32Array) => {
        if (arr instanceof Uint32Array && arr.length === 1 && faces.length) {
          arr[0] = faces.shift()! - 1;
          return arr;
        }
        return source(arr);
      },
    });
  });
  await fresh.goto("http://127.0.0.1:4173/#/rules");
  await expect(btn(fresh, "导入规则包")).toBeEnabled();
  await fresh.getByLabel("规则包文件").setInputFiles(file);
  await btn(fresh, "确认安装").click();
  await btn(fresh, "开始车卡").click();
  await fresh.getByLabel("角色名").fill("月白");
  const strength = fresh.getByRole("group", { name: "力量", exact: true });
  const dex = fresh.getByRole("group", { name: "敏捷", exact: true });
  await strength.getByRole("button", { name: "掷骰" }).click();
  await btn(fresh, "一键掷骰").click();
  await expect(strength.locator(".row strong").last()).toHaveText("14");
  await expect(dex.locator(".row strong").last()).toHaveText("18");
  await strength.getByRole("button", { name: "重掷" }).click();
  await btn(fresh, "取消").click();
  await expect(fresh.getByText("掷骰记录 · 2 次")).toBeVisible();
  await strength.getByRole("button", { name: "重掷" }).click();
  await btn(fresh, "确认重掷").click();
  await expect(strength).toContainText("重掷次数已用完");
  await expect(strength.locator(".row strong").last()).toHaveText("3");
  await dex.getByRole("button", { name: "重掷" }).click();
  await btn(fresh, "确认重掷").click();
  await expect(dex).toContainText("可重掷 1 次");
  await expect(dex.locator(".row strong").last()).toHaveText("18");
  await strength.locator(".rollHistory summary").click();
  await expect(strength.locator("del")).toHaveCount(2);
  await fresh.screenshot({ path: "output/studio/roll-history.png" });
  const career = fresh.getByRole("group", { name: "职业点", exact: true });
  const interest = fresh.getByRole("group", { name: "兴趣点", exact: true });
  await career.getByLabel("给观察分配点数").fill("35");
  await expect(career.getByRole("alert")).toContainText("0 至 30");
  await career.getByLabel("给观察分配点数").fill("28");
  await expect(career).toContainText("12 / 40");
  await career.getByRole("button", { name: "给洞察分配至上限" }).click();
  await expect(career).toContainText("0 / 40");
  await expect(interest.getByLabel("给洞察分配点数")).toHaveCount(0);
  await btn(fresh, "保存角色").click();
  await expect(fresh.getByRole("alert")).toContainText("兴趣点");
  await interest.getByLabel("给观察分配点数").fill("9");
  await expect(interest).toContainText("0 / 9");
  await expect(interest).toContainText("＝ 40");
  await fresh.reload();
  await expect(fresh.getByText("掷骰记录 · 4 次")).toBeVisible();
  await expect(career.getByLabel("给观察分配点数")).toHaveValue("28");
  await expect(interest.getByLabel("给观察分配点数")).toHaveValue("9");
  await fresh.setViewportSize({ width: 360, height: 800 });
  await career.evaluate((e) => e.scrollIntoView({ block: "start" }));
  await fresh.screenshot({ path: "output/studio/multiple-mobile.png" });
  expect(await fresh.evaluate(() => document.documentElement.scrollWidth)).toBe(
    360,
  );
  await fresh.setViewportSize({ width: 1280, height: 900 });
  await btn(fresh, "保存角色").click();
  await expect(fresh.locator(".rollOverview")).toContainText("掷骰记录 · 4 次");
  await expect(fresh.locator(".breakdown")).toContainText("力量 · 骰点");
  await fresh.screenshot({ path: "output/studio/multiple-summary.png" });
  await btn(fresh, "导出可填 PDF").click();
  const out = "output/studio/multiple.pdf";
  await download(fresh, "下载 PDF", out);
  const form = (await PDFDocument.load(readFileSync(out))).getForm();
  expect(form.getTextField("Hero.Inspiration").getText()).toBe("3");
  expect(form.getTextField("Hero.Story").getText()).toBe("18");
  expect(form.getTextField("Skill.Observe").getText()).toBe("40");
  expect(form.getTextField("Skill.Note").getText()).toBe("12");
  await btn(fresh, "编辑角色").click();
  await expect(dex).toContainText("正式角色已锁定");
  await expect(btn(fresh, "重掷")).toHaveCount(0);
  await career.getByRole("button", { name: "减少观察" }).click();
  await career.getByRole("button", { name: "增加洞察" }).click();
  await expect(fresh.locator(".diff")).toContainText("观察 · 职业点投入");
  await expect(interest).toContainText("＝ 39");
  await btn(fresh, "保存为 V2").click();
  await expect(fresh.locator(".rollOverview")).toContainText("掷骰记录 · 4 次");
  await btn(fresh, "版本历史").click();
  await expect(fresh.locator(".diff")).toContainText("洞察 · 职业点投入");
  await expect(fresh.locator(".diff")).not.toContainText("兴趣点投入");
  await fresh.close();
});
test("Reusable library supports linked data across pages, batch skills and independent choice groups", async ({
  page: p,
}, info) => {
  await start(p);
  await panel(p, "页面布局");
  await btn(p, "基本资料").click();
  await btn(p, "批量添加掷骰").click();
  const batch = p.getByRole("dialog", { name: "批量添加掷骰" });
  await batch.getByRole("button", { name: "全选技能" }).click();
  await batch.getByLabel("骰点公式").fill("4d6kh3");
  await batch.getByLabel("允许重掷次数").fill("2");
  await batch.getByLabel("重掷时保留最高结果").check();
  await p.screenshot({ path: "output/studio/batch-rolls.png" });
  await btn(p, "添加 2 项掷骰").click();
  const count = p.locator('[data-control="roll"]');
  await expect(count).toHaveCount(3);
  await btn(p, "撤销").click();
  await expect(count).toHaveCount(1);
  await btn(p, "重做").click();
  await expect(count).toHaveCount(3);
  await btn(p, "批量添加掷骰").click();
  await batch
    .getByRole("textbox", { name: "属性名称" })
    .fill("力量、敏捷、体质、力量");
  await expect(batch.getByRole("alert")).toContainText("重复");
  await batch
    .getByRole("textbox", { name: "属性名称" })
    .fill("力量、敏捷、体质、智力、感知、魅力");
  await batch.getByLabel("骰点公式").fill("4d6kh3");
  await btn(p, "添加 6 项掷骰").click();
  await expect(count).toHaveCount(9);
  await btn(p, "移除魅力").click();
  await expect(count).toHaveCount(8);
  await btn(p, "放到本页").click();
  await expect(count).toHaveCount(9);
  await btn(p, "选择身份").click();
  const reuse = p.getByLabel("复用已有数据");
  await reuse.selectOption({ label: "力量 · 掷骰" });
  await btn(p, "复用到本页").click();
  await expect(count).toHaveCount(1);
  await expect(
    reuse.locator("option").filter({ hasText: "力量" }),
  ).toBeDisabled();
  await btn(p, "身份选择").click();
  const groups = p.locator('[data-control="choice"]');
  await expect(groups).toHaveCount(2);
  await groups.last().getByLabel("字段名称").fill("职业");
  await groups.last().getByLabel("新选项名称").fill("歌者");
  await groups.last().getByRole("button", { name: "添加选项" }).click();
  await panel(p, "规则数据");
  await p.getByRole("button", { name: /身份表/ }).click();
  await p.getByLabel("选择字段").selectOption({ label: "职业" });
  await expect(p.getByLabel("身份名称")).toHaveValue("歌者");
  await panel(p, "计算与条件");
  await btn(p, "添加条件加值").click();
  await p.getByLabel("公式中的 roll").selectOption({ label: "敏捷 · 4d6kh3" });
  await p.getByLabel("触发条件").fill("roll >= 3");
  await p.getByLabel("加值公式").fill("1");
  await panel(p, "PDF 映射");
  const observer = p.getByLabel("绑定 Hero.Observer");
  const option = await observer
    .locator("option")
    .filter({ hasText: "职业 · 歌者" })
    .getAttribute("value");
  await observer.selectOption(option!);
  const file = info.outputPath("batch.trpgmod");
  await download(p, "导出 MOD", file);
  const m = await loadMod(readFileSync(file));
  const first = m.rules.extraRolls![0];
  expect(first).toMatchObject({
    skill: m.tables.skills[0].id,
    rerolls: 2,
    keep: "highest",
    expression: "4d6kh3",
  });
  expect(m.rules.extraRolls).toHaveLength(8);
  expect(m.pdf.bindings.find((v) => v.type === "checkbox")!.source).toBe(
    m.model.fields.find((f) => f.label === "职业")!.id,
  );
  expect(m.rules.modifiers![0].rollTarget).toBe(
    m.model.fields.find((f) => f.label === "敏捷")!.id,
  );
  await btn(p, "试跑").click();
  await p.getByLabel("姓名").fill("苏遥");
  await btn(p, "一键掷骰").click();
  await expect(p.getByText("掷骰记录 · 9 次")).toBeVisible();
  const strength = p.getByRole("group", { name: "力量", exact: true });
  const result = await strength.locator(".row strong").last().innerText();
  await btn(p, "下一步").click();
  await expect(strength.locator(".row strong").last()).toHaveText(result);
  await expect(btn(p, "一键掷骰")).toHaveCount(0);
  const primary = p.getByRole("button", { name: /观星员/ }),
    second = p.getByRole("button", { name: /歌者/ });
  await primary.click();
  await second.click();
  await expect(primary).toHaveAttribute("aria-pressed", "true");
  await expect(second).toHaveAttribute("aria-pressed", "true");
  await strength.getByRole("button", { name: "重掷" }).click();
  await btn(p, "确认重掷").click();
  await btn(p, "上一步").click();
  await expect(strength).toContainText("次数已用完");
  await expect(p.getByText("掷骰记录 · 10 次")).toBeVisible();
});
