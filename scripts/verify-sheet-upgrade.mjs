import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";
import { expect } from "@playwright/test";

// The old browser opens a supported kit, refuses its successor, then
// reopens a known-good project on exactly the same disposable origin.
export const sheetUpgrades = {
  "0.3.0-alpha.13": {
    name: "雾港航海证",
    dir: "01-自动分栏/",
    reject: ["雾港航海证", "02-自由画布/"],
    previousSpec: "0.2.29",
    async exercise({ click, p, project, old }) {
      const left = p.getByRole("spinbutton", { name: "横坐标" });
      await click("自由画布", "取消排版");
      assert.deepEqual(await project(), old);
      await click("自由画布");
      await left.fill("25");
      await left.press("Enter");
      await click("移到最上层", "应用画布");
    },
    check(old, next) {
      assert.equal(next.manifest.specVersion, "0.2.30");
      assert.deepEqual(next.model.sheet.sections, old.model.sheet.sections);
      assert.equal(next.model.sheet.canvas.frames.at(-1).x, 25);
    },
    async recheck({ click, p }) {
      await click("编辑自由画布");
      await expect(p.getByRole("spinbutton", { name: "横坐标" })).toHaveValue(
        "25",
      );
      await click("取消排版");
    },
    result:
      "M3 拒绝不兼容的自由画布，M4 取消时保留旧工程，应用后层级、坐标和三条路线通过升级与回读。",
  },
  "0.4.0-alpha.1": {
    name: "雾港航海证",
    dir: "02-自由画布/",
    reject: ["灯塔印记", "01-原版/"],
    previousSpec: "0.2.30",
    async exercise({ click, p, project, old }) {
      await click("分组样式");
      await p.getByLabel("临时试排文字").fill("未存档的试排文字");
      await click("取消样式修改");
      assert.deepEqual(await project(), old);
      await click("分组样式", "新建样式模板");
      await p.getByLabel("模板名称").fill("从雾港升级");
      await click(
        "使用配色海松",
        "设为全卡默认",
        "本组样式",
        "使用配色羊皮纸",
        "应用样式",
      );
    },
    check(old, def) {
      const sheet = def.model.sheet,
        before = old.model.sheet;
      assert.equal(def.manifest.specVersion, "0.2.31");
      assert.deepEqual(sheet.canvas, before.canvas);
      assert.deepEqual(
        sheet.sections.map(({ appearance, ...s }) => s),
        before.sections,
      );
      assert.equal(sheet.styles.length, 1);
      assert.equal(sheet.styles[0].settings.background, "#123337");
      assert.equal(sheet.defaultStyle, sheet.styles[0].id);
      assert.equal(
        sheet.sections[0].appearance.overrides.background,
        "#f7ebd4",
      );
    },
    async recheck({ click, p }) {
      await click("分组样式");
      await expect(p.getByLabel("底色", { exact: true })).toHaveValue(
        "#f7ebd4",
      );
      await click("编辑模板");
      await expect(p.getByLabel("模板名称")).toHaveValue("从雾港升级");
      await click("取消样式修改");
    },
    result:
      "旧版拒绝样式模板，新版保留自由画布、单独设置和三条路线，重新打开结果一致。",
  },
  "0.4.0-alpha.2": {
    name: "潮声手札",
    dir: "01-原版/",
    reject: ["潮声手札", "02-窄屏版/"],
    previousSpec: "0.2.31",
    async exercise({ click, p, project, old }) {
      await click("窄屏排版", "启用手机排版", "取消窄屏修改");
      assert.deepEqual(await project(), old);
      await click(
        "窄屏排版",
        "启用手机排版",
        "上移航行本领",
        "设置分组随身行装",
      );
      await p.getByRole("checkbox", { name: "初始收起", exact: true }).check();
      await click("编辑平板排版", "从手机复制");
      await p.getByLabel("窄屏栏数", { exact: true }).selectOption("2");
      await click("应用排版");
    },
    check(old, def) {
      const { responsive, ...rest } = def.model.sheet;
      assert.equal(def.manifest.specVersion, "0.2.32");
      assert.deepEqual(rest, old.model.sheet);
      assert.deepEqual(responsive.phone.groups, responsive.tablet.groups);
      assert.equal(responsive.phone.groups[2].section, "skills");
      assert.deepEqual(responsive.phone.groups[3], {
        section: "cargo",
        folded: true,
      });
      assert.equal(responsive.tablet.columns, 2);
      assert.equal(responsive.phone.columns, 1);
    },
    async recheck({ click, p }) {
      await click("窄屏排版");
      const dialog = p.getByRole("dialog", { name: "窄屏排版" });
      await expect(dialog.locator('[data-group="cargo"]')).toHaveAttribute(
        "data-folded",
        "true",
      );
      await click("编辑平板排版");
      await expect(dialog.getByLabel("窄屏栏数", { exact: true })).toHaveValue(
        "2",
      );
      await click("取消窄屏修改");
    },
    result:
      "旧版拒绝陌生的屏幕排版，原工程正常。新版的手机顺序、平板双栏、折叠、旧样式和三条路线均通过回读。",
  },
  "0.4.0-alpha.3": {
    name: "远潮测绘",
    dir: "01-原版/",
    reject: ["远潮测绘", "02-表格版/"],
    previousSpec: "0.2.32",
    async exercise({ click, p, project, old }) {
      await click("选择分组航行本领", "表格", "取消表格编辑");
      assert.deepEqual(await project(), old);
      await click("表格", "移除列成长");
      await p.getByLabel("每页行数", { exact: true }).selectOption("5");
      await p
        .getByLabel("可添加的列", { exact: true })
        .selectOption("property:area");
      await p.getByLabel("最终值列标题", { exact: true }).fill("合计");
      await click("添加列", "上移列领域", "应用表格");
    },
    check(old, def) {
      const expected = structuredClone(old.model);
      const s = expected.sheet.sections[3];
      s.layout = "table";
      s.grid = {
        pageSize: 5,
        columns: [
          { kind: "base" },
          { kind: "adjustment" },
          { kind: "invested" },
          { kind: "property", column: "area" },
          { kind: "total", label: "合计" },
        ],
      };
      assert.equal(def.manifest.specVersion, "0.2.33");
      assert.deepEqual(def.model, expected);
      assert.deepEqual(def.tables, old.tables);
      assert.deepEqual(def.rules, old.rules);
    },
    async recheck({ click, p }) {
      await click("选择分组航行本领", "编辑表格");
      const dialog = p.getByRole("dialog", { name: "成卡数值表格" });
      await expect(
        dialog.getByLabel("最终值列标题", { exact: true }),
      ).toHaveValue("合计");
      await dialog.getByLabel("表格页码", { exact: true }).selectOption("4");
      await expect(dialog.locator('[data-table-row="22"]')).toContainText(
        "潮门航道",
      );
      await click("取消表格编辑");
    },
    result:
      "旧版拒绝表格版并保留原工程。新版的表格、画布、窄屏设置与三条路线在往返后相同，末页记录可定位。",
  },
  "0.4.0-alpha.4": {
    name: "航迹手册",
    dir: "01-原版/",
    reject: ["航迹手册", "02-附页版/"],
    previousSpec: "0.2.33",
    panel: "PDF 映射",
    async exercise({ click, p, project, old }) {
      const control = p.getByLabel("长文附页 Notes");
      await expect(control).not.toBeChecked();
      await control.check();
      await expect(control).toBeChecked();
      await click("撤销");
      await expect(control).not.toBeChecked();
      assert.deepEqual(await project(), old);
      await click("重做");
      await expect(control).toBeChecked();
    },
    check(old, def) {
      const expected = structuredClone(old);
      expected.manifest.specVersion = "0.2.34";
      expected.pdf.bindings.find((b) => b.field === "Notes").overflow =
        "appendix";
      assert.deepEqual(def, expected);
    },
    async recheck({ p }) {
      await p.getByLabel("筛选字段").selectOption("appendix");
      await expect(p.locator(".mappingLine")).toHaveCount(1);
      await expect(p.getByLabel("长文附页 Notes")).toBeChecked();
      await expect(p.locator(".mapAppendix")).toContainText("最多 48 字符");
    },
    result:
      "旧版拒绝附页版且原工程仍可恢复。新版撤销和重做后仅 Notes 增加附页设置，映射、表格、三条路线及模板通过回读。",
  },
};
export async function checkSheetUpgrade({
  original,
  previous,
  version,
  channel,
  errors,
  p,
  button,
  click,
  rows,
  back,
  project,
  exportCases,
  serve,
}) {
  const plan = sheetUpgrades[previous];
  const load = (name) =>
    unzipSync(readFileSync("output/studio/" + name + "-" + version + ".zip"));
  const files = load(plan.name);
  const [other, folder] = plan.reject;
  const unsupported = other === plan.name ? files : load(other);
  await back();
  const send = async (label, key, source = files) => {
    assert.ok(source[key], key);
    await p.getByLabel(label).setInputFiles({
      name: key.split("/").at(-1),
      mimeType: "application/zip",
      buffer: Buffer.from(source[key]),
    });
  };
  const openCard = async () => {
    await expect(p.locator(".projectOpen")).toHaveCount(2);
    await p.locator(".projectOpen").filter({ hasText: plan.name }).click();
    await p
      .locator(".studioRail")
      .getByRole("button", { name: plan.panel ?? "成卡展示", exact: true })
      .click();
  };
  const replay = async () => {
    await expect(rows).toHaveCount(3);
    await click("全部复测");
    await expect(p.locator(".caseCounts")).toContainText("一致 3");
    return exportCases();
  };
  const refuse = async () => {
    await send("选择工程或 MOD", folder + "工程.trpgproject", unsupported);
    const notice = p.locator(".importNotice");
    await expect(notice).toContainText("规约版本");
    await expect(notice).toContainText("本版最高支持 " + plan.previousSpec);
    await expect(button("导入修复副本")).toHaveCount(0);
  };
  await refuse();
  await p.reload();
  const dir = plan.dir;
  await send("选择工程或 MOD", dir + "工程.trpgproject");
  const old = await project();
  await click("试跑", "试跑案例");
  await expect(button("导入案例")).toBeEnabled();
  await send("选择案例文件", dir + "三条路线.trpgtests");
  const cases = await replay();
  await click("关闭试跑案例", "返回编辑器", "返回工程列表");
  await serve(version);
  await openCard();
  await plan.exercise({ click, p, project, old });
  await expect(p.locator(".saveState")).toHaveText("已保存");
  const edited = await project();
  plan.check(old["project.json"].def, edited["project.json"].def);
  await click("试跑", "试跑案例");
  assert.deepEqual(await replay(), cases);
  await click("关闭试跑案例", "返回编辑器", "返回工程列表");
  await serve(version);
  await openCard();
  assert.deepEqual(await project(), edited);
  await click("返回工程列表");
  await serve(previous);
  await refuse();
  await expect(p.locator(".projectOpen")).toHaveCount(2);
  await p.locator(".projectOpen").filter({ hasNotText: plan.name }).click();
  assert.deepEqual(await project(), original);
  await click("返回工程列表");
  await serve(version);
  await openCard();
  assert.deepEqual(await project(), edited);
  await plan.recheck({ click, p });
  assert.deepEqual(errors, []);
  console.log(channel, plan.result);
}
