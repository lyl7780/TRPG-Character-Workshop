// Use independent temporary profiles. No existing browser data is read.
import { chromium } from "@playwright/test";
import { strict as assert } from "node:assert";
import { mkdirSync } from "node:fs";
const url = "http://127.0.0.1:5173/";
const path = "output/resume.trpgchar";
const click = (page, name) => page.getByRole("button", { name }).click();
async function profile(channel, fn) {
  const browser = await chromium.launch({ channel });
  try {
    const p = await browser.newPage();
    p.setDefaultTimeout(10000);
    await p.goto(url);
    await p.getByText("还没有角色。", { exact: false }).waitFor();
    return await fn(p);
  } finally {
    await browser.close();
  }
}
mkdirSync("output", { recursive: true });
const roll = await profile("chrome", async (p) => {
  await click(p, "查看可用规则");
  await click(p, "查看并安装");
  await click(p, "确认安装");
  await click(p, "开始车卡");
  await p.getByLabel("姓名").fill("林澈");
  await click(p, "掷骰");
  await p.getByText("掷骰记录 · 1 次").waitFor();
  const faces = await p.locator(".roll strong").last().innerText();
  await click(p, "下一步");
  await click(p, "观星员");
  await click(p, "下一步");
  await click(p, "增加观测");
  await click(p, "返回工作区");
  await click(p, "角色仓库");
  await click(p, "备份角色");
  const pending = p.waitForEvent("download");
  await click(p, "完整备份");
  await (await pending).saveAs(path);
  return faces;
});
await profile("msedge", async (p) => {
  await p.getByLabel("角色档文件").setInputFiles(path);
  await click(p, "确认导入副本");
  await click(p, "林澈");
  await p.getByText("＝ 4", { exact: false }).waitFor();
  await p.getByText("掷骰记录 · 1 次").waitFor();
  await click(p, "上一步");
  await click(p, "上一步");
  assert.equal(await p.locator(".roll strong").last().innerText(), roll);
  assert.equal(await p.getByLabel("姓名").inputValue(), "林澈");
  console.log("Chrome → Edge verified", roll);
});
