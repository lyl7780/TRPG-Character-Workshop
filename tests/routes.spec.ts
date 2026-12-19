import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { btn, panel, download, studioServer } from "./studioHelpers";

studioServer();
async function open(p: Page) {
  await p.route("**/catalog.json", (route) => route.fulfill({ json: [] }));
  await p.goto("/#/studio");
  await btn(p, "从模板新建").click();
  await btn(p, "选择通用 · 条件分支").click();
  await btn(p, "用此模板创建").click();
  await expect(btn(p, "节点 是否走山路")).toBeVisible();
}
const select = (p: Page, choice: string) =>
  p.locator(".option").filter({ hasText: choice }).click();
async function tryBoth(p: Page) {
  const click = (name: string) => btn(p, name).click();
  await click("试跑");
  await p.getByLabel("试跑骰点").selectOption("fixed");
  await p.getByLabel("待用骰面").fill("4 6 7");
  await p.getByLabel("角色名", { exact: true }).fill("溪桥");
  await select(p, "山路");
  await click("下一步");
  await p.getByLabel("山路标记").fill("旧松");
  await select(p, "绳索");
  await click("掷骰");
  await expect(p.locator(".flowSteps")).not.toContainText("沿河而行");
  await click("上一步");
  await select(p, "水路");
  await expect(p.locator(".flowSteps")).not.toContainText("翻越山岭");
  await click("下一步");
  await p.getByLabel("渡口名称").fill("云渡");
  await click("掷骰");
  await click("下一步");
  await expect(btn(p, "完成试跑")).toBeDisabled();
  await expect(p.locator(".checkReview")).toContainText("剩余的 2 点训练点");
  await click("返回调整 · 沿河而行");
  await p.locator(".pointsInput input").fill("2");
  await expect(p.getByLabel("待用骰面")).toHaveValue("");
  await click("下一步");
  await click("上一步");
  await expect(p.getByLabel("渡口名称")).toHaveValue("云渡");
}

test("Branch editor checks its condition and both exits, then replays the exact route with retained rolls", async ({
  page: p,
}) => {
  await open(p);
  const click = (name: string) => btn(p, name).click();
  await click("节点 是否走山路");
  const choice = p.getByRole("combobox", { name: "分支条件", exact: true });
  await expect(choice).toHaveValue("option");
  await choice.selectOption("");
  await expect(p.locator(".diagnostics")).toContainText("请选择分支条件");
  await expect(btn(p, "试跑")).toBeDisabled();
  await click("撤销");
  const yes = p.getByLabel("满足目标", { exact: true });
  await expect(yes).toHaveValue("high");
  await yes.selectOption("low");
  await expect(p.locator(".diagnostics")).toContainText("需要不同的目标");
  await click("撤销");
  await yes.selectOption("begin");
  await expect(btn(p, "导出 MOD")).toBeDisabled();
  await click("撤销");
  await expect(btn(p, "试跑")).toBeEnabled();
  await tryBoth(p);
  await click("上一步");
  await select(p, "山路");
  await click("下一步");
  await expect(p.getByLabel("山路标记")).toHaveValue("旧松");
  await click("下一步");
  await click("完成试跑");
  const card = p.locator(".characterCard");
  await expect(card).toContainText("绳索");
  await expect(card).not.toContainText("云渡");
  await expect(card).toContainText(/攀登\s*13/);
  await expect(card).toContainText(/操舟\s*1$/);
  await click("返回编辑器");
  await click("试跑");
  await click("复测上次试跑");
  await expect(p.locator(".trialResult")).toContainText("保持一致");
  await expect(card).toContainText("旧松");
});

test("Dormant branch text and checkbox stay empty in the PDF, with only active totals and rolls written", async ({
  page: p,
}) => {
  await open(p);
  await panel(p, "PDF 映射");
  await p
    .getByLabel("添加 PDF 模板")
    .setInputFiles("examples/journey/record.pdf");
  for (const [name, value] of Object.entries({
    "Hero.Name": "name",
    "Hero.Inspiration": "waterDie",
    "Skill.Observe": "climb",
    "Skill.Note": "rowBoat",
    "Hero.Story": "hillNote",
    "Hero.Observer": "tools:rope",
  }))
    await p.getByLabel("绑定 " + name).selectOption(value);
  await tryBoth(p);
  await btn(p, "下一步").click();
  await btn(p, "完成试跑").click();
  const card = p.locator(".characterCard");
  await expect(card).toContainText("云渡");
  await expect(card).toContainText(/操舟\s*10/);
  await expect(card).not.toContainText("绳索");
  await btn(p, "测试导出 PDF").click();
  await p.getByRole("button", { name: /导出选项 · 4\/6/ }).click();
  const skipped = p.locator(".pdfItem").filter({ hasText: "当前分支未使用" });
  await expect(skipped).toHaveCount(2);
  for (const key of ["Hero.Observer", "Hero.Story"]) {
    const input = skipped.filter({ hasText: key }).getByRole("checkbox");
    await expect(input).toBeDisabled();
    await expect(input).not.toBeChecked();
  }
  const file = "output/studio/branches.pdf";
  await download(p, "下载 PDF", file);
  const form = (await PDFDocument.load(readFileSync(file))).getForm();
  expect(form.getTextField("Hero.Name").getText()).toBe("溪桥");
  expect(form.getTextField("Hero.Story").getText() ?? "").toBe("");
  expect(form.getCheckBox("Hero.Observer").isChecked()).toBe(false);
  expect(form.getTextField("Hero.Inspiration").getText()).toBe("7");
  expect(form.getTextField("Skill.Observe").getText()).toBe("1");
  expect(form.getTextField("Skill.Note").getText()).toBe("10");
});

test("A required form control must have a source on each route and points the author to the exact binding", async ({
  page: p,
}) => {
  const pdf = await PDFDocument.load(
    readFileSync("examples/journey/record.pdf"),
  );
  pdf.getForm().getTextField("Hero.Story").enableRequired();
  await open(p);
  await panel(p, "PDF 映射");
  await p.getByLabel("添加 PDF 模板").setInputFiles({
    name: "required.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await pdf.save({ updateFieldAppearances: false })),
  });
  await p.getByLabel("绑定 Hero.Name").selectOption("name");
  const story = p.getByLabel("绑定 Hero.Story");
  await story.selectOption("hillNote");
  await expect(p.locator(".diagnostics")).toContainText(
    "PDF 必填字段「Hero.Story」的来源仅在部分路线出现",
  );
  await expect(btn(p, "导出 MOD")).toBeDisabled();
  await expect(btn(p, "试跑")).toBeEnabled();
  await p.getByLabel("筛选字段").selectOption("checkbox");
  await btn(p, "1 项必填只覆盖部分路线").click();
  await expect(story).toBeFocused();
  await story.selectOption("path");
  await expect(btn(p, "导出 MOD")).toBeEnabled();
  await p.getByLabel("绑定 Hero.Observer").selectOption("tools:rope");
  await expect(btn(p, "导出 MOD")).toBeEnabled();
});
test("A saved character can change routes between versions and return to the earlier roll without drawing again", async ({
  page: p,
}, info) => {
  await open(p);
  const file = info.outputPath("routes.trpgmod");
  const click = (name: string) => btn(p, name).click();
  await download(p, "导出 MOD", file);
  await p.goto("/#/rules");
  await expect(btn(p, "导入规则包")).toBeEnabled();
  await p.getByLabel("规则包文件").setInputFiles(file);
  await click("确认安装");
  await click("开始车卡");
  await p.getByLabel("角色名", { exact: true }).fill("溪桥");
  await select(p, "山路");
  await click("下一步");
  await p.getByLabel("山路标记").fill("旧松");
  await select(p, "绳索");
  await click("掷骰");
  await click("下一步");
  await click("保存角色");
  const card = p.locator(".characterCard");
  await expect(card).toContainText("旧松");
  const hill = await card.innerText();
  await click("编辑角色");
  const steps = p.locator(".editSteps");
  await expect(steps).not.toContainText("沿河而行");
  await select(p, "水路");
  await expect(steps).not.toContainText("翻越山岭");
  await steps.getByRole("button", { name: /沿河而行/ }).click();
  await p.getByLabel("渡口名称").fill("云渡");
  await click("掷骰");
  await p.locator(".pointsInput input").fill("2");
  await click("下一步");
  await click("保存为 V2");
  await expect(card).toContainText("云渡");
  await expect(card).not.toContainText("旧松");
  await p.reload();
  await expect(card).toContainText("云渡");
  await click("角色资料");
  await expect(p.locator("main")).not.toContainText("旧松");
  await click("编辑角色");
  await select(p, "山路");
  await steps.getByRole("button", { name: /翻越山岭/ }).click();
  await expect(p.getByLabel("山路标记")).toHaveValue("旧松");
  await expect(btn(p, "掷骰")).toHaveCount(0);
  await click("下一步");
  await click("保存为 V3");
  await expect(card).toContainText("旧松");
  expect(await card.innerText()).toBe(hill);
});
