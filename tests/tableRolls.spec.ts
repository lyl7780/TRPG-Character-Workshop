import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import {
  btn,
  download,
  panel,
  paste,
  studioServer,
  table,
} from "./studioHelpers";
import { unpackProject } from "../src/studio/project";
import { loadMod } from "../src/loader";
import { rollRules } from "../src/mechanics";

studioServer();
const phone = { width: 360, height: 800 };
const desktop = { width: 1320, height: 900 };

async function open(p: Page) {
  await p.route("**/catalog.json", (route) => route.fulfill({ json: [] }));
  await p.goto("/#/studio");
}
async function start(p: Page) {
  await open(p);
  await btn(p, "从模板新建").click();
  await btn(p, "选择通用 · 数值表掷骰").click();
  await btn(p, "用此模板创建").click();
}
async function noOverflow(p: Page) {
  expect(
    await p.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBe(0);
}

test("From a numeric table a blank project can add a whole page, skip archived entries, edit individual formulas and reveal existing bindings", async ({
  page: p,
}, info) => {
  const click = (name: string) => btn(p, name).click();
  await open(p);
  await click("新建空白工程");
  await panel(p, "规则数据");
  await table(p, "场景");
  await expect(btn(p, "数值表掷骰")).toHaveCount(0);
  await table(p, "航行能力", true);
  await click("数值表掷骰");
  const d = p.getByRole("dialog", { name: "数值表掷骰" });
  await expect(d).toContainText("还没有可用记录");
  await click("关闭");
  await paste(
    p,
    "瞭望\t2\n修补\t4\n导航\t0\n泅水\t0\n瞄准\t0\n缆绳\t0\n备用\t1",
  );
  await p.locator(".recordList button").filter({ hasText: "备用" }).click();
  await click("归档记录");
  await p.getByLabel("允许点数分配").uncheck();
  await p.screenshot({ path: "output/studio/roll-table-entry.png" });
  await click("数值表掷骰");
  await expect(d).toContainText("跳过归档 1 项");
  await expect(btn(p, "添加 6 项掷骰")).toBeEnabled();
  await d.getByLabel("新页面标题").fill("船员本领");
  await d.getByLabel("骰点公式").fill("4d6kh3");
  await d.getByLabel("重掷时保留最高结果").check();
  await d.getByLabel("逐项设置公式").check();
  const individual = d.getByLabel("瞭望单项公式");
  await individual.fill("2d6+");
  await expect(d.getByRole("alert")).toContainText("瞭望");
  await expect(btn(p, "添加 6 项掷骰")).toBeDisabled();
  await individual.fill("(2d6+6)*5");
  await expect(d).toContainText("基础 2 → 42 – 92");
  await d.getByLabel("缆绳", { exact: true }).uncheck();
  await p.screenshot({ path: "output/studio/roll-table-formulas.png" });
  for (const width of [720, 360, 320]) {
    await p.setViewportSize({ width, height: 720 });
    await individual.scrollIntoViewIfNeeded();
    for (const loc of [d, d.locator(".rollSetBody"), p.locator(".panelBody")])
      expect(await loc.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
    await expect(btn(p, "添加 5 项掷骰")).toBeInViewport();
  }
  await p.screenshot({ path: "output/studio/roll-table-phone.png" });
  await click("添加 5 项掷骰");
  const cards = p.locator('[data-control="roll"]');
  await expect(cards).toHaveCount(5);
  await expect(cards.first()).toBeFocused();
  await p.setViewportSize(desktop);
  await expect(p.getByLabel("页面标题")).toHaveValue("船员本领");
  await click("撤销");
  await expect(p.getByText("先在流程画布添加一个展示页面。")).toBeVisible();
  await click("重做");
  await expect(cards).toHaveCount(5);
  await panel(p, "规则数据");
  await p.locator(".tableRail button").filter({ hasText: "航行能力" }).click();
  await click("数值表掷骰");
  await expect(btn(p, "添加 1 项掷骰")).toBeEnabled();
  await expect(
    d.getByRole("checkbox", { name: "瞭望", exact: true }),
  ).toHaveCount(0);
  await d.locator(".rollSetBound summary").click();
  await click("定位修补骰点");
  await expect(cards.nth(1)).toBeFocused();
  await expect(cards.first().getByLabel("骰点公式")).toHaveValue("(2d6+6)*5");
  await expect(cards.nth(1).getByLabel("重掷取值")).toHaveValue("highest");
  await panel(p, "规则数据");
  await p.locator(".tableRail button").filter({ hasText: "航行能力" }).click();
  await click("数值表掷骰");
  await expect(d.getByLabel("添加到页面").locator("option:checked")).toHaveText(
    "船员本领",
  );
  await click("添加 1 项掷骰");
  await expect(cards).toHaveCount(6);
  await expect(cards.last()).toBeFocused();
  await expect(p.locator(".saveState")).toHaveText("已保存");
  await p.reload();
  const file = info.outputPath("blank.trpgproject");
  await download(p, "备份工程", file);
  const project = unpackProject(readFileSync(file));
  const rules = rollRules(project.def.rules);
  expect(rules).toHaveLength(6);
  expect(new Set(rules.map((r) => r.skill)).size).toBe(6);
  expect(project.def.flows.nodes).toHaveLength(2);
  expect(project.def.manifest.specVersion).toBe("0.2.6");
  await click("试跑");
  await p.getByLabel("试跑骰点").selectOption("low");
  await expect(p.locator(".batchRoll")).toContainText("航行能力");
  await click("一键掷骰");
  await expect(p.locator(".rollPanel").first()).toContainText("当前合计 42");
  await click("完成试跑");
  await expect(p.getByText("试跑完成")).toBeVisible();
});

test("Layout batch filters by table, search preserves picks, capacity is enforced and new pages can be inserted in the middle", async ({
  page: p,
}) => {
  const click = (name: string) => btn(p, name).click();
  await start(p);
  await panel(p, "规则数据");
  await table(p, "行囊", true);
  await paste(
    p,
    Array.from(
      { length: 121 },
      (_, i) => "装备" + (i + 1) + "\t0\t" + (i < 3 ? "手持" : "背负"),
    ).join("\n"),
  );
  await click("数值表掷骰");
  const dialog = p.getByRole("dialog");
  await expect(dialog.getByRole("alert")).toContainText("还可放置 115 项");
  await expect(btn(p, "添加 121 项掷骰")).toBeDisabled();
  await click("取消全选");
  const query = dialog.getByLabel("搜索待掷数值项");
  await query.fill("手持");
  await click("全选匹配项");
  await expect(btn(p, "添加 3 项掷骰")).toBeEnabled();
  await query.fill("装备121");
  await expect(dialog).toContainText("另有 3 项");
  await dialog.getByLabel("装备121", { exact: true }).check();
  await dialog.getByLabel("添加到页面").selectOption("");
  await dialog.getByLabel("新页面标题").fill("装备投掷");
  await dialog
    .getByLabel("插入到以下节点之后")
    .selectOption({ label: "旅人和行装" });
  await click("添加 4 项掷骰");
  await expect(p.locator(".pageTabs button")).toHaveText([
    "旅人和行装",
    "装备投掷",
    "分配历练点",
    "核对数据",
  ]);
  await click("批量添加掷骰");
  await dialog.getByLabel("选择数值表").selectOption({ label: "行路本领" });
  await expect(dialog.locator(".rollSetRow")).toHaveCount(2);
  await click("全选数值项");
  await expect(btn(p, "添加 2 项掷骰")).toBeEnabled();
  await dialog.getByLabel("选择数值表").selectOption({ label: "旅人特质" });
  await expect(dialog).toContainText("已全部绑定");
  await expect(btn(p, "添加 0 项掷骰")).toBeDisabled();
  await p.keyboard.press("Escape");
  await expect(p.locator('[data-control="roll"]')).toHaveCount(4);
  await click("撤销");
  await expect(p.locator(".pageTabs button")).toHaveCount(3);
});

test("Budget editor checks actual dice outcomes, prevents dangling sources, and keeps trial values and cost previews in sync", async ({
  page: p,
}) => {
  await start(p);
  const click = (name: string) => btn(p, name).click();
  await panel(p, "页面布局");
  const source = p.getByRole("group", { name: "掷骰 · 补给骰点", exact: true });
  await source.getByLabel("骰点公式").fill("(1d3+1)*5");
  await click("分配历练点");
  const budget = p.getByLabel("预算骰点来源");
  await expect(budget).toHaveValue("suppliesRoll");
  await budget.selectOption("");
  await expect(p.getByLabel("骰点倍率")).toHaveCount(0);
  await p.getByLabel("可分配点数").fill("0");
  await budget.selectOption("suppliesRoll");
  await expect(p.locator(".budgetTrace")).toContainText("10 – 20 点");
  await click("设置购点价格");
  const editor = p.getByRole("dialog");
  await editor.getByLabel("每级花费").fill("10");
  await expect(editor).toContainText("预算为 15 点时无法用完");
  await click("应用价格");
  await expect(btn(p, "试跑")).toBeDisabled();
  await expect(p.locator(".diagnostics")).toContainText(
    "预算为 15 点时无法用完",
  );
  await click("设置购点价格");
  await editor.getByLabel("每级花费").fill("5");
  await expect(editor.locator(".priceShort")).toHaveCount(0);
  await click("应用价格");
  await expect(btn(p, "试跑")).toBeEnabled();
  await click("试分配");
  const slider = p.getByRole("slider", { name: /模拟预算骰点/ });
  await expect(slider).toHaveAttribute("max", "2");
  await slider.press("ArrowRight");
  await expect(p.locator(".poolPreview")).toContainText("剩余 15 / 15");
  await p.locator(".poolPreview .pointsInput input").first().fill("2");
  await expect(p.locator(".poolPreview")).toContainText("剩余 5 / 15");
  await slider.press("End");
  await expect(p.locator(".poolPreview")).toContainText("剩余 20 / 20");
  await p.getByLabel("骰点倍率").fill("1000");
  await expect(p.locator(".diagnostics")).toContainText("超过 10000 点");
  await expect(btn(p, "导出 MOD")).toBeDisabled();
  await p.getByLabel("骰点倍率").fill("1");
  await p.setViewportSize(phone);
  const longName = "历练点" + "x".repeat(95);
  await p.getByLabel("点数池名称").fill(longName);
  await slider.scrollIntoViewIfNeeded();
  expect(
    await p
      .locator(".panelBody")
      .evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBe(0);
  await click("旅人和行装");
  await click("移除补给骰点");
  await expect(btn(p, "彻底删除补给骰点")).toBeDisabled();
  await expect(p.locator(".unplaced")).toContainText(longName);
  await expect(p.locator(".unplaced > .row > small")).toHaveCSS(
    "max-width",
    "none",
  );
  await expect(p.locator(".diagnostics .issueText")).toHaveCSS(
    "-webkit-line-clamp",
    "3",
  );
  await click("工程检查");
  await expect(p.locator(".checkList")).toContainText(longName);
  await click("关闭工程检查");
  await p.setViewportSize(desktop);
  await click("放到本页");
  await expect(btn(p, "试跑")).toBeEnabled();
  await click("试跑");
  await p.getByLabel("试跑骰点").selectOption("high");
  await p.getByLabel("角色名").fill("晴离");
  await click("一键掷骰");
  await click("下一步");
  await expect(p.locator(".allocation")).toContainText("20 / 20");
  await p.locator(".allocation .pointsInput input").first().fill("4");
  await click("上一步");
  await expect(p.locator(".refundNotice")).toContainText("至少退回 10 点");
  await click("下一步");
  await p.locator(".allocation .pointsInput input").first().fill("2");
  await click("上一步");
  await p.getByLabel("试跑骰点").selectOption("low");
  await p
    .getByRole("group", { name: "补给骰点", exact: true })
    .getByRole("button", { name: "重掷", exact: true })
    .click();
  await click("确认重掷");
  await click("下一步");
  await expect(p.locator(".allocation")).toContainText("0 / 10");
  await click("下一步");
  await click("完成试跑");
  await click("返回编辑器");
  await click("试跑");
  await click("复测上次试跑");
  await expect(p.locator(".trialResult")).toContainText("保持一致");
});

test("Installed MOD saves per-table draws across reload, reuses chosen results for budgets and fills numeric and calculated PDF fields", async ({
  page: p,
  browser,
}, info) => {
  await start(p);
  await panel(p, "PDF 映射");
  await p
    .getByLabel("添加 PDF 模板")
    .setInputFiles("examples/journey/record.pdf");
  await p.getByLabel("绑定 Hero.Name").selectOption("name");
  await p.getByLabel("绑定 Hero.Inspiration").selectOption("suppliesRoll");
  await p.getByLabel("绑定 Skill.Observe").selectOption("rations");
  await p.getByLabel("绑定 Skill.Note").selectOption("climb");
  const file = info.outputPath("table.trpgmod");
  await download(p, "导出 MOD", file);
  const mod = await loadMod(readFileSync(file));
  expect(mod.rules.pool.budgetRoll).toEqual({
    target: "suppliesRoll",
    multiplier: 2,
  });
  const player = await browser.newPage({ viewport: phone });
  const errors: string[] = [];
  player.on("pageerror", (e) => errors.push(e.message));
  await player.addInitScript(() => {
    const base = crypto.getRandomValues.bind(crypto);
    const faces = [6, 5, 2, 5, 3, 4, 2, 6, 1];
    Object.defineProperty(crypto, "getRandomValues", {
      value: (arr: Uint32Array) => {
        if (arr instanceof Uint32Array && arr.length === 1 && faces.length) {
          arr[0] = faces.shift()! - 1;
          return arr;
        }
        return base(arr);
      },
    });
  });
  const click = (name: string) => btn(player, name).click();
  await player.goto(new URL("/#/rules", p.url()).href);
  await expect(btn(player, "导入规则包")).toBeEnabled();
  await player.getByLabel("规则包文件").setInputFiles(file);
  await click("确认安装");
  await click("开始车卡");
  await player.getByLabel("角色名").fill("白舟");
  const groups = player.getByRole("group", { name: "按数值表掷骰" });
  const supplies = groups.getByRole("button", { name: /随行物资/ });
  await supplies.click();
  await expect(supplies).toBeDisabled();
  await expect(supplies).toContainText("已掷完");
  await expect(groups.getByRole("button", { name: /旅人特质/ })).toContainText(
    "剩 2 项",
  );
  await expect(player.locator(".rollPanel").nth(2)).toContainText("当前合计 7");
  await noOverflow(player);
  await player.screenshot({ path: "output/studio/roll-by-table-phone.png" });
  await player.reload();
  await expect(player.getByText("掷骰记录 · 2 次")).toBeVisible();
  await expect(supplies).toBeDisabled();
  await expect(player.locator(".rollPanel").nth(2)).toContainText("当前合计 7");
  // The fresh page receives its own sequence; the existing two rolls remain locked.
  await click("一键掷骰");
  await expect(player.getByText("掷骰记录 · 4 次")).toBeVisible();
  await expect(player.locator(".rollPanel").nth(2)).toContainText("当前合计 7");
  await click("下一步");
  await expect(player.locator(".budgetTrace")).toContainText("预算 14");
  await player.locator(".allocation .pointsInput input").first().fill("14");
  await expect(player.locator(".allocation")).toContainText("0 / 14");
  await click("上一步");
  await expect(player.locator(".refundNotice")).toContainText("至少退回 10 点");
  await click("下一步");
  await click("下一步");
  await click("保存角色");
  await expect(player.locator(".rollOverview")).toContainText("4 次");
  await expect(player.locator("main")).toContainText("历练点 14 / 14");
  await player.reload();
  await expect(player.locator(".rollOverview")).toContainText("4 次");
  await player.setViewportSize(desktop);
  await click("导出可填 PDF");
  const pdf = "output/studio/table-rolls.pdf";
  await download(player, "下载 PDF", pdf);
  const form = (await PDFDocument.load(readFileSync(pdf))).getForm();
  expect(form.getTextField("Hero.Name").getText()).toBe("白舟");
  expect(form.getTextField("Hero.Inspiration").getText()).toBe("6");
  expect(form.getTextField("Skill.Observe").getText()).toBe("7");
  expect(form.getTextField("Skill.Note").getText()).toBe("17");
  expect(errors).toEqual([]);
  await player.close();
});
