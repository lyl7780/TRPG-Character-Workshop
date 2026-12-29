import { expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// A description-only update is offered on the old character without
// changing a single value or switching the stored package.
export async function checkDescriptionUpdate(player: Page, original: string) {
  const page = player.locator(".characterPage");
  const button = player.getByRole("button", {
    name: "预览新版规则",
    exact: true,
  });
  await expect(button).toContainText("v1.0.1");
  const expected = original.replace(
    "规则 v1.0.0",
    "规则 v1.0.0\n预览新版规则\nv1.0.1",
  );
  expect(await page.innerText()).toBe(expected);
  await button.click();
  const dialog = player.getByRole("dialog", { name: "预览新版规则" });
  await expect(dialog).toContainText("可创建正式副本");
  await expect(dialog).toContainText("角色变化 · 0 项");
  await expect(dialog).toContainText(/规则包变化 · [1-9]/);
  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  expect(await page.innerText()).toBe(expected);
}

let url: string | undefined;
export function practiceURL() {
  if (!url) {
    const version = JSON.parse(readFileSync("package.json", "utf8")).version;
    execFileSync(process.execPath, ["scripts/author-kit.mjs"], {
      windowsHide: true,
    });
    url = pathToFileURL(
      "output/studio/Studio-作者试用-" + version + ".html",
    ).href;
  }
  return url;
}
