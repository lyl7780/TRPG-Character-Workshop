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
