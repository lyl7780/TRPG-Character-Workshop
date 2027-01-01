import { expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

export async function checkCharacterCard(p) {
  const press = (name) => p.getByRole("button", { name, exact: true }).click();
  await press("从模板新建");
  await press("选择通用 · 成卡展示");
  await press("用此模板创建");
  await p
    .locator(".studioRail")
    .getByRole("button", { name: "成卡展示" })
    .click();
  await press("开始试跑");
  await p.getByLabel("试跑骰点").selectOption("high");
  await p.getByLabel("角色名", { exact: true }).fill("沈青");
  await p.locator(".option").filter({ hasText: "领航员" }).click();
  await press("掷骰");
  await press("下一步");
  const ranks = p.locator(".allocation .pointsInput input");
  await ranks.nth(1).fill("4");
  await press("下一步");
  await press("返回调整 · 航行训练");
  await ranks.nth(1).fill("2");
  await ranks.first().fill("2");
  await press("下一步");
  await press("完成试跑");
  await expect(p.locator(".characterCard")).toContainText("领航手记");
  await press("编辑成卡展示");
  await expect(p.getByLabel("使用上次试跑结果")).toBeChecked();
  await expect(p.locator(".sheetPreview")).toContainText("沈青");
  await press("返回工程列表");
  await press("从模板新建");
  await press("选择通用 · 条件分支");
  await press("用此模板创建");
  await press("试跑");
  await p.getByLabel("角色名", { exact: true }).fill("溪桥");
  await p.locator(".option").filter({ hasText: "山路" }).click();
  await press("下一步");
  await expect(p.getByLabel("山路标记")).toBeVisible();
  await press("上一步");
  await p.locator(".option").filter({ hasText: "水路" }).click();
  await press("下一步");
  await expect(p.getByLabel("渡口名称")).toBeVisible();
  await press("返回编辑器");
  await press("返回工程列表");
  await press("从模板新建");
  await press("选择通用 · 掷骰查表");
  await press("用此模板创建");
  await press("试跑");
  await p.getByLabel("试跑骰点").selectOption("fixed");
  await p.getByLabel("待用骰面").fill("2 6");
  await p.getByLabel("角色名", { exact: true }).fill("行舟");
  await press("掷骰");
  await expect(p.locator(".lookupResult")).toContainText("渡船");
  await press("重掷");
  await press("确认重掷");
  await expect(p.locator(".lookupResult")).toContainText("一枚罗盘");
  await press("下一步");
  await press("完成试跑");
  await expect(p.locator(".cardSpotlight")).toHaveText("行舟");
  await expect(p.locator(".characterCard")).toContainText("石径");
  await press("编辑成卡展示");
  await expect(p.locator(".sheetPreview .cardSpotlight")).toHaveText("行舟");
  await press("返回工程列表");
  await press("从模板新建");
  await press("选择通用 · 联合购点");
  await press("用此模板创建");
  await press("试跑");
  await p.getByLabel("试跑骰点").selectOption("fixed");
  await p.getByLabel("待用骰面").fill("2 5 1");
  await p.getByLabel("角色名", { exact: true }).fill("澄霁");
  await press("一键掷骰");
  await press("下一步");
  const materials = p.getByRole("group", { name: "材料", exact: true });
  await press("给修补分配至上限");
  await expect(materials).toContainText("0 / 5");
  await press("减少修补");
  await expect(materials).toContainText("1 / 5");
  await press("上一步");
  await p
    .getByRole("group", { name: "练习骰点", exact: true })
    .getByRole("button", { name: "重掷", exact: true })
    .click();
  await press("确认重掷");
  await press("下一步");
  await press("下一步");
  await press("完成试跑");
  await expect(p.locator(".characterCard")).toContainText("剩余 0 / 6");
  await expect(p.locator(".characterCard")).toContainText("剩余 1 / 5");
  await press("编辑成卡展示");
  await press("返回工程列表");
  await press("从模板新建");
  await press("选择通用 · 按组换算");
  await press("用此模板创建");
  await press("试跑");
  await p.getByLabel("角色名", { exact: true }).fill("云石");
  const carving = p.getByLabel("给雕刻购买等级");
  const hours = p.getByRole("group", { name: "工时", exact: true });
  await press("给雕刻分配至上限");
  await expect(carving).toHaveValue("7");
  await expect(materials).toContainText("0 / 4");
  await expect(hours).toContainText("0 / 3");
  await carving.fill("3");
  await expect(materials).toContainText("2 / 4");
  await expect(hours).toContainText("2 / 3");
  await press("下一步");
  await press("完成试跑");
  await expect(p.locator(".characterCard")).toContainText(/雕刻\s*4/);
  await press("编辑成卡展示");
  await press("返回工程列表");
  await press("从模板新建");
  await press("选择通用 · 联动选择");
  await press("用此模板创建");
  await press("试跑");
  await p.getByLabel("角色名", { exact: true }).fill("晴川");
  const pick = (item) =>
    p
      .locator("button.option")
      .filter({ hasText: new RegExp("^" + item) })
      .click();
  await pick("攀登");
  await pick("照明");
  await press("下一步");
  await pick("绳索");
  await pick("岩钉");
  await expect(
    p.locator("button.option").filter({ hasText: /^滑轮/ }),
  ).toBeDisabled();
  await pick("风灯");
  await press("上一步");
  await pick("攀登");
  await pick("救护");
  await press("下一步");
  await press("移除全部暂停项");
  await pick("绷带");
  await pick("夹板");
  await press("下一步");
  await press("完成试跑");
  await expect(p.locator(".characterCard")).toContainText("风灯、绷带、夹板");
  await expect(p.locator(".characterCard")).toContainText(/攀越\s*1/);
  await press("安装到本机");
  await press("确认安装");
  await expect(p.getByRole("dialog")).toHaveAccessibleName("已安装到本机");
  await press("返回试跑");
  await expect(p.locator(".characterCard")).toContainText("晴川");
  await press("编辑成卡展示");
  await p
    .locator(".studioRail")
    .getByRole("button", { name: "工程信息" })
    .click();
  await p.getByLabel("规则包简介").fill("更新行囊说明");
  await press("安装到本机");
  await expect(p.locator(".releaseRows")).toContainText("更新行囊说明");
  await press("改用 v1.0.1");
  await press("安装到本机");
  await expect(
    p.getByRole("button", { name: "确认安装", exact: true }),
  ).toBeEnabled();
  await press("取消");
  await press("返回工程列表");
  await press("从模板新建");
  await press("选择通用 · 互斥选择");
  await press("用此模板创建");
  await press("试跑");
  await p.getByLabel("角色名", { exact: true }).fill("南星");
  await pick("长杖");
  const torch = p.locator("button.option").filter({ hasText: /^火把/ });
  await expect(torch).toBeDisabled();
  await expect(torch).toContainText("已选「长杖」");
  await pick("绳梯");
  await pick("头灯");
  await press("下一步");
  await press("完成试跑");
  await expect(p.locator(".characterCard")).toContainText("长杖、绳梯、头灯");
  await expect(p.locator(".characterCard")).toContainText(/行进\s*4/);
  await press("编辑成卡展示");
  await press("返回工程列表");
  await press("从模板新建");
  await press("选择通用 · 前置条件");
  await press("用此模板创建");
  await press("试跑");
  await p.getByLabel("角色名", { exact: true }).fill("小满");
  await pick("寻迹");
  await pick("结绳");
  await press("下一步");
  await expect(
    p.locator("button.option").filter({ hasText: /^听雷/ }),
  ).toBeDisabled();
  await pick("合围");
  await pick("藏息");
  await press("上一步");
  await pick("结绳");
  await pick("听风");
  await press("下一步");
  await expect(p.locator(".pausedPicks")).toContainText("已暂停 2 项");
  await press("移除全部暂停项");
  await pick("夜行");
  await pick("听雷");
  await press("下一步");
  await press("完成试跑");
  await expect(p.locator(".characterCard")).toContainText("夜行、听雷");
  await expect(p.locator(".characterCard")).toContainText(/察觉\s*4/);
  await press("编辑成卡展示");
  await press("返回工程列表");
  await press("从模板新建");
  await press("选择通用 · 数值门槛");
  await press("用此模板创建");
  await press("试跑");
  await p.getByLabel("角色名", { exact: true }).fill("清野");
  await p.getByLabel("试跑骰点").selectOption("fixed");
  await p.getByLabel("待用骰面").fill("5 2");
  await press("掷骰");
  await p.getByLabel("给力量分配点数").fill("3");
  await press("下一步");
  await pick("负重");
  await pick("远望");
  await press("上一步");
  await press("重掷");
  await press("确认重掷");
  await press("减少力量");
  await press("下一步");
  await expect(p.locator(".pausedPicks")).toContainText("选前 12");
  await press("移除暂停项负重");
  await pick("留力");
  await press("下一步");
  await press("完成试跑");
  await expect(p.locator(".characterCard")).toContainText("远望、留力");
  await expect(p.locator(".characterCard")).toContainText(/力量\s*12/);
  await expect(p.locator(".characterCard")).toContainText(/察觉\s*4/);
  await press("编辑成卡展示");
  await press("返回工程列表");
  await press("从模板新建");
  await press("选择通用 · 标签双骰");
  await press("用此模板创建");
  await press("试跑");
  await p.getByLabel("角色名", { exact: true }).fill("星禾");
  await p.getByLabel("试跑骰点").selectOption("fixed");
  await p.getByLabel("待用骰面").fill("7 7 11 3");
  await press("掷骰");
  await press("重掷");
  await press("确认重掷");
  await expect(p.locator(".pairDisplay")).toContainText("点数相同 · 合计 14");
  await p.locator(".rollHistory summary").click();
  await expect(p.locator(".pairedHistory")).toHaveText([
    "晨光 7 · 暮色 7 · 点数相同",
    "晨光 11 · 暮色 3 · 晨光较高",
  ]);
  await press("下一步");
  await press("完成试跑");
  await expect(p.locator(".characterCard")).toContainText(/天象\s*交辉/);
  await expect(p.locator(".characterCard")).toContainText(/专注\s*3/);
  await press("编辑成卡展示");
  await press("返回工程列表");
  await press("从模板新建");
  await press("选择通用 · 加权抽取");
  await press("用此模板创建");
  await press("试跑");
  await p.getByLabel("角色名", { exact: true }).fill("海青");
  await p.getByLabel("试跑抽牌").selectOption("fixed");
  await p.getByLabel("待用抽牌位置").fill("6 6");
  await press("抽取 2 张");
  await expect(p.locator(".deckCard strong")).toHaveText(["海玻璃", "琥珀"]);
  await press("下一步");
  await expect(p.locator(".deckHeading")).toContainText("剩余 1 / 3 张");
  await press("抽取 1 张");
  await expect(p.locator(".deckCard strong")).toHaveText(["贝壳"]);
  await press("下一步");
  await press("完成试跑");
  await expect(p.locator(".characterCard")).toContainText(/发现值\s*8/);
  await press("试跑案例");
  await p.getByLabel("案例名称", { exact: true }).fill("原路拾遗");
  await press("保存为案例");
  await expect(p.locator(".caseList")).toContainText("原路拾遗");
  await press("全部复测");
  await expect(p.locator(".caseCounts")).toContainText("一致 1");
  await press("关闭试跑案例");
  await expect(p.locator(".characterCard")).toContainText(/发现值\s*8/);
  await press("编辑成卡展示");
  await press("返回工程列表");
  await press("从模板新建");
  await press("选择通用 · 单张换牌");
  await press("用此模板创建");
  await press("试跑");
  await p.getByLabel("角色名", { exact: true }).fill("玉衡");
  await p.getByLabel("试跑抽牌").selectOption("fixed");
  await p.getByLabel("待用抽牌位置").fill("1 1 4 1");
  await press("抽取 2 张");
  await press("换掉这张 · 第 1 张 · 紫晶");
  await press("确认换牌");
  await expect(p.locator(".deckCard strong")).toHaveText(["黑曜", "月石"]);
  await press("换掉这张 · 第 2 张 · 月石");
  await press("确认换牌");
  await expect(p.locator(".deckCard strong")).toHaveText(["黑曜", "白玉"]);
  await press("下一步");
  await press("抽取 1 张");
  await expect(p.locator(".deckCard strong")).toHaveText(["青金"]);
  await press("下一步");
  await press("完成试跑");
  await expect(p.locator(".characterCard")).toContainText(/光泽\s*12/);
  await press("编辑成卡展示");
  await press("返回工程列表");
  await press("从模板新建");
  await press("选择通用 · 无放回抽取");
  await press("用此模板创建");
  await press("试跑");
  await p.getByLabel("角色名", { exact: true }).fill("夏林");
  await p.getByLabel("试跑抽牌").selectOption("fixed");
  await p.getByLabel("待用抽牌位置").fill("1 1 1");
  await press("抽取 2 张");
  await expect(p.locator(".deckCard strong")).toHaveText(["风灯", "绳索"]);
  await press("重抽");
  await press("确认重抽");
  await expect(p.locator(".deckCard strong")).toHaveText(["水壶", "毯子"]);
  await press("下一步");
  await expect(p.locator(".deckHeading")).toContainText("剩余 0 / 4 张");
  await press("确认空堆");
  await press("下一步");
  await expect(p.getByText("驿站已空").first()).toBeVisible();
  await press("下一步");
  await press("完成试跑");
  await expect(p.locator(".characterCard")).toContainText("水壶、毯子");
  await expect(p.locator(".characterCard")).not.toContainText("风灯");
  await expect(p.locator(".characterCard")).toContainText(/行装\s*7/);
  await press("编辑成卡展示");
  // Start with a real downloaded backup to cover both the current wire format
  // and the two paths that need an author's attention before creating a copy.
  const [backup] = await Promise.all([
    p.waitForEvent("download"),
    press("备份工程"),
  ]);
  const files = unzipSync(readFileSync(await backup.path()));
  const raw = JSON.parse(strFromU8(files["project.json"]));
  await press("返回工程列表");
  const project = p.getByLabel("选择工程或 MOD");
  const review = () =>
    project.setInputFiles({
      name: "studio.TRPGPROJECT",
      mimeType: "application/octet-stream",
      buffer: Buffer.from(
        zipSync({ ...files, "project.json": strToU8(JSON.stringify(raw)) }),
      ),
    });
  raw.def.model.sheet.sections[2].wide = false;
  const field = raw.def.model.fields.find((f) => f.id === "kit");
  field.deck.redraws = 26;
  await review();
  await expect(p.getByRole("alert")).toContainText("行前装备");
  await expect(p.getByRole("alert")).toContainText("重抽次数");
  await expect(p.getByRole("button", { name: "导入修复副本" })).toHaveCount(0);
  field.deck.redraws = 1;
  await review();
  await expect(p.locator(".importNotice")).toContainText("整行显示");
  await press("导入修复副本");
  await expect(
    p.getByRole("button", { name: "节点 出发准备", exact: true }),
  ).toBeVisible();
  await press("返回工程列表");
  await press("从模板新建");
  await press("选择通用 · 成卡自由画布");
  await press("用此模板创建");
  await p
    .locator(".studioRail")
    .getByRole("button", { name: "成卡展示", exact: true })
    .click();
  await press("编辑自由画布");
  const modal = p.getByRole("dialog", { name: "成卡自由画布" });
  await expect(modal.locator(".ceLayer")).toHaveCount(6);
  await modal
    .getByRole("button", { name: "移动分组角色名" })
    .press("Shift+ArrowRight");
  await expect(modal.getByLabel("横坐标", { exact: true })).toHaveValue("26");
  await press("应用画布");
  await press("分组样式");
  const styles = p.getByRole("dialog", { name: "成卡样式" });
  await styles.getByLabel("临时试排文字").fill("本地试排");
  await press("新建样式模板");
  await press("使用配色浅瓷");
  await press("设为全卡默认");
  await press("本组样式");
  await press("使用配色羊皮纸");
  await press("应用样式");
  await press("窄屏排版");
  await press("启用手机排版");
  await press("上移航行本领");
  await press("设置分组随身行装");
  await p.getByRole("checkbox", { name: "初始收起", exact: true }).check();
  await press("应用排版");
  await press("选择分组航行本领");
  await press("表格");
  const grid = p.getByRole("dialog", { name: "成卡数值表格" });
  await grid.getByLabel("最终值列标题", { exact: true }).fill("当前值");
  await press("手机试读");
  await expect(grid.locator(".ctGrid")).toHaveAttribute("data-stacked", "true");
  await press("应用表格");
  await press("放大预览");
  const view = p.getByRole("dialog", { name: "成卡大图预览" });
  await view.getByRole("button", { name: "自由画布", exact: true }).click();
  await expect(view.locator('[data-frame="heading"]')).toHaveCSS(
    "left",
    "26px",
  );
  await press("模拟手机宽度");
  await expect(view.locator(".cardSection")).toHaveCount(6);
  await expect(view.locator(".ccFrame")).toHaveCount(0);
  await expect(view.locator(".cardSection[data-binding]")).toHaveCount(6);
  await expect(view.locator(".cardSpotlight").first()).toHaveCSS(
    "background-color",
    "rgb(247, 235, 212)",
  );
  await expect(view.locator(".cardSection").nth(2)).toHaveCSS(
    "background-color",
    "rgb(224, 238, 233)",
  );
  await expect(view).not.toContainText("本地试排");
  const skills = view.locator('[data-group="skills"] .ctGrid');
  await expect(skills).toHaveAttribute("data-stacked", "true");
  await expect(skills.locator("tbody tr")).toHaveCount(3);
  await skills.getByLabel("筛选航行本领表格").fill("聆听");
  await expect(skills.locator("tbody tr")).toHaveCount(1);
  await expect(skills.locator("tbody tr")).toContainText("当前值");
  await expect(view.locator(".cardSections")).toHaveAttribute(
    "data-device",
    "phone",
  );
  await expect(view.locator(".cardSection").nth(2)).toHaveAttribute(
    "data-group",
    "skills",
  );
  await expect(view.locator('[data-group="cargo"]')).toHaveAttribute(
    "data-folded",
    "true",
  );
  await view.getByRole("button", { name: "展开分组随身行装" }).click();
  await expect(view.locator('[data-group="cargo"]')).toHaveAttribute(
    "data-folded",
    "false",
  );
  await press("关闭大图");
  await p
    .locator(".studioRail")
    .getByRole("button", { name: "PDF 映射", exact: true })
    .click();
  await p
    .getByLabel("添加 PDF 模板")
    .setInputFiles("examples/cases/voyage.pdf");
  await p.getByLabel("绑定 Notes", { exact: true }).selectOption("notes");
  await p.getByLabel("长文附页 Notes").check();
  await p.getByLabel("筛选字段").selectOption("appendix");
  await expect(p.locator(".mappingLine")).toHaveCount(1);
  await expect(p.locator(".mapAppendix")).toContainText("最多 48 字符");
  await press("返回工程列表");
}
