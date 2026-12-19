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
}
