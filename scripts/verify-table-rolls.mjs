import { expect } from "@playwright/test";

// Used from the empty-catalog build and both real release archives.
export async function checkTableRolls(p) {
  const press = (name) => p.getByRole("button", { name, exact: true }).click();
  await press("从模板新建");
  await press("选择通用 · 数值表掷骰");
  await press("用此模板创建");
  await p
    .locator(".studioRail")
    .getByRole("button", { name: "规则数据" })
    .click();
  await press("数值表掷骰");
  await expect(p.getByRole("dialog")).toContainText("已绑定 2 项");
  await press("定位耐力骰点");
  await expect(
    p.getByRole("group", { name: "掷骰 · 耐力骰点", exact: true }),
  ).toBeFocused();
  await press("试跑");
  await p.getByLabel("试跑骰点").selectOption("fixed");
  await p.getByLabel("待用骰面").fill("6 7 1 2 3 4 5 6");
  await p.getByLabel("角色名").fill("白舟");
  await p.getByRole("button", { name: /掷「随行物资」/ }).click();
  await expect(p.getByLabel("待用骰面")).toHaveValue("1 2 3 4 5 6");
  await press("一键掷骰");
  await expect(p.getByText("掷骰记录 · 4 次")).toBeVisible();
  await press("下一步");
  await expect(p.locator(".allocation")).toContainText("14 / 14");
  await press("给行路本领 · 攀登分配至上限");
  await expect(p.locator(".allocation")).toContainText("0 / 14");
  await press("下一步");
  await press("完成试跑");
  await expect(p.getByText("试跑完成")).toBeVisible();
  await press("返回编辑器");
  await press("返回工程列表");

  await press("从模板新建");
  await press("选择通用 · 最终值预算与动态上下限");
  await press("用此模板创建");
  await press("试跑");
  await p.getByLabel("试跑骰点").selectOption("fixed");
  await p.getByLabel("待用骰面").fill("5 4");
  await p.getByRole("textbox", { name: "姓名", exact: true }).fill("闻潮");
  await p.getByRole("button", { name: /^观星员/ }).click();
  await press("掷骰");
  await press("下一步");
  await expect(p.locator(".allocation")).toContainText("44 / 44");
  await press("给研习项目 · 调查分配至上限");
  await press("给研习项目 · 记录分配至上限");
  await press("上一步");
  await p.getByRole("button", { name: /^抄录员/ }).click();
  await press("下一步");
  const pool = p.locator(".allocation");
  await expect(pool).toContainText("-8 / 36");
  await expect(pool).toContainText("超出上限 3 点");
  await press("研习项目 · 调查退至上限");
  await p.getByLabel("给研习项目 · 记录分配点数").fill("34");
  await expect(pool).toContainText("0 / 36");
  await press("下一步");
  await press("完成试跑");
  await expect(p.getByText("试跑完成")).toBeVisible();
  await press("返回编辑器");
  await press("返回工程列表");
  await checkConditionalPools(p, press);
  await checkSubflows(p, press);
  await checkGrowth(p, press);
  await checkGrowthRoll(p, press);
  await checkInstances(p, press);
}

async function checkInstances(p, press) {
  await press("从模板新建");
  await press("选择通用 · 同一流程分开填写");
  await press("用此模板创建");
  await p
    .locator(".studioRail")
    .getByRole("button", { name: "规则数据" })
    .click();
  await p.locator(".tablePermissions summary").click();
  await expect(p.getByLabel("允许新增完整记录")).not.toBeChecked();
  await p.getByLabel("允许新增完整记录").check();
  await expect(p.locator(".tablePermissions summary")).toContainText(
    "新增记录",
  );
  await p
    .locator(".studioRail")
    .getByRole("button", { name: "工程信息" })
    .click();
  await press("制作数据扩展");
  await expect(p.getByRole("dialog").getByRole("status")).toContainText(
    "原版规则包",
  );
  await expect(
    p.getByRole("button", { name: "导出扩展", exact: true }),
  ).toBeDisabled();
  await press("关闭扩展制作");
  await press("试跑");
  await p.getByRole("textbox", { name: "姓名", exact: true }).fill("青屿");
  for (const [station, note, task, record, amount] of [
    ["晨湾", "浅滩", "踏勘", "测绘", "2"],
    ["暮港", "东风", "领航", "航行", "3"],
  ]) {
    await press("打开子流程 · " + station + "登记");
    const text = p.getByRole("textbox", { name: new RegExp(station + "手记") });
    await expect(text).toHaveValue("");
    await text.fill(note);
    await press("下一步");
    await p.getByRole("button", { name: new RegExp("^" + task) }).click();
    await press("下一步");
    await p.getByLabel("给" + record + "分配点数").fill(amount);
    await press("确认并返回");
  }
  await expect(p.locator(".callEntry").first()).toContainText("浅滩");
  await expect(p.locator(".callEntry").last()).toContainText("东风");
  await press("下一步");
  await press("打开子流程 · 两站核对");
  await press("跳到子流程步骤 · 暮港登记");
  await press("打开子流程 · 暮港登记");
  await expect(p.getByRole("textbox", { name: /暮港手记/ })).toHaveValue(
    "东风",
  );
  await press("跳到子流程步骤 · 暮港研习点");
  await expect(p.getByLabel("给航行分配点数")).toHaveValue("3");
  await press("确认并返回");
  await press("确认并返回");
  await press("完成试跑");
  await expect(p.getByText("试跑完成")).toBeVisible();
  await press("返回编辑器");
  await press("返回工程列表");
}

async function checkGrowthRoll(p, press) {
  await press("从模板新建");
  await press("选择通用 · 成长检定与奖励");
  await press("用此模板创建");
  await press("试跑");
  await p.getByRole("textbox", { name: "姓名", exact: true }).fill("星槎");
  await press("完成试跑");
  await press("试算成长");
  await p.getByLabel("指定试算骰面").check();
  await p.getByLabel("试算骰面序列").fill("78 5 10");
  await press("检定 · 观察");
  await press("检定 · 攀登");
  await expect(p.locator(".growthReceipt")).toContainText(
    /观察 通过 \+5.*攀登 未通过/,
  );
  await expect(p.getByLabel("试算骰面序列")).toHaveValue("");
  await press("预览成长后角色卡");
  await expect(p.getByRole("dialog", { name: "成长后角色卡" })).toContainText(
    /观察\s*50/,
  );
  await press("关闭大图");
  await press("结束试算");
  await expect(p.locator(".trialCard .characterCard")).toContainText(
    /观察\s*45/,
  );
  await press("返回编辑器");
  await press("返回工程列表");
}

async function checkGrowth(p, press) {
  await press("从模板新建");
  await press("选择通用 · 角色成长与补分");
  await press("用此模板创建");
  await press("试跑");
  await p.getByRole("textbox", { name: "姓名", exact: true }).fill("星槎");
  await press("给技能 · 测绘分配至上限");
  await press("下一步");
  await press("完成试跑");
  const sheet = p.locator(".trialCard .characterCard");
  await expect(sheet).toContainText(/领悟\s*3/);
  await press("试算成长");
  await press("给素质 · 领悟分配至上限");
  const review = p.locator(".growthReview");
  await expect(review).toContainText("请分配剩余的 2 点研习点");
  await press("给技能 · 观察分配至上限");
  await expect(review).toContainText("补分 +2");
  await expect(review.getByRole("alert")).toHaveCount(0);
  await press("预览成长后角色卡");
  const popup = p.getByRole("dialog", { name: "成长后角色卡" });
  await expect(popup.locator(".characterCard")).toContainText(/领悟\s*4/);
  await expect(popup.locator(".characterCard")).toContainText(/观察\s*4/);
  await press("关闭大图");
  await press("结束试算");
  await expect(sheet).toContainText(/观察\s*2/);
  await press("返回编辑器");
  await press("返回工程列表");
}

async function checkConditionalPools(p, press) {
  const group = (name) => p.getByRole("group", { name, exact: true });
  const common = group("通用点");
  const special = group("专修点");
  const hours = group("工时");
  const office = group("文书点").getByLabel("给记录分配点数");
  const switchTo = async (job) => {
    await press("上一步");
    await p.getByRole("button", { name: job }).click();
    await press("下一步");
  };

  await press("从模板新建");
  await press("选择通用 · 按选择启用点数池");
  await press("用此模板创建");
  await press("试跑");
  await p.getByRole("textbox", { name: "姓名", exact: true }).fill("归舟");
  await p.getByRole("button", { name: /^勘察员/ }).click();
  await press("下一步");
  await common.getByLabel("给勘察分配点数").fill("2");
  await special.getByLabel("给勘察分配点数").fill("2");
  await special.getByLabel("给记录分配点数").fill("1");
  await expect(hours).toContainText("0 / 4");
  await switchTo(/^记录员/);
  await expect(special).toContainText("暂留「工时」4 点");
  await expect(special).toContainText("当前值 12");
  await expect(office).toHaveAttribute("max", "0");
  await switchTo(/^勘察员/);
  await expect(special.getByLabel("给勘察分配点数")).toHaveValue("2");
  await expect(special.getByLabel("给记录分配点数")).toHaveValue("1");
  await switchTo(/^记录员/);

  let review;
  p.once("dialog", async (dialog) => {
    review = dialog.message();
    await dialog.accept();
  });
  await press("退回「专修点」全部投入");
  expect(review).toMatch(/共 3 点.*释放「工时」4 点/);
  await expect(hours).toContainText("4 / 4");
  await expect(common.getByLabel("给勘察分配点数")).toHaveValue("2");
  await office.fill("1");
  await expect(hours).toContainText("2 / 4");
  await press("下一步");
  await press("完成试跑");
  await expect(p.getByText("试跑完成")).toBeVisible();
  await press("返回编辑器");
  await press("返回工程列表");
}

async function checkSubflows(p, press) {
  const open = "打开子流程 · 行前准备";
  const done = "确认并返回";
  const points = p.getByLabel("给传译分配点数");
  await press("从模板新建");
  await press("选择通用 · 可复用子流程");
  await press("用此模板创建");
  await press("试跑");
  await p.getByRole("textbox", { name: "姓名", exact: true }).fill("潮生");
  await press(open);
  await p.getByRole("textbox", { name: /旅途代号/ }).fill("青鹭");
  await press("下一步");
  await press("打开子流程 · 沿途交流");
  await p.getByRole("button", { name: /^海湾语/ }).click();
  await p.getByRole("button", { name: /^河谷语/ }).click();
  await expect(
    p.getByRole("button", { name: done, exact: true }),
  ).toBeDisabled();
  await p.getByRole("button", { name: /^山岭语/ }).click();
  await press(done);
  await press("下一步");
  await points.fill("3");
  await press(done);
  await press("下一步");
  await expect(p.locator(".allocation")).toContainText("0 / 6");
  await press(open);
  await expect(p.locator(".callTrail")).toContainText("核对行程");
  await press("跳到子流程步骤 · 研习点");
  await expect(points).toHaveValue("3");
  await points.fill("1");
  await expect(p.locator(".allocation")).toContainText("2 / 3");
  p.once("dialog", (dialog) => dialog.accept());
  await press("取消子流程 · 行前准备");
  await expect(p.locator(".allocation")).toContainText("0 / 6");
  await expect(p.locator(".callEntry")).toContainText("青鹭");
  await press("完成试跑");
  await expect(p.getByText("试跑完成")).toBeVisible();
  await press("返回编辑器");
  await press("返回工程列表");
}
