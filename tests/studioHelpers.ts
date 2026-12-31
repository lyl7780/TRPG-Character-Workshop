import { test, expect, type Page } from "@playwright/test";
import { preview, type PreviewServer } from "vite";
import { mkdirSync } from "node:fs";
export function studioServer() {
  let server: PreviewServer | undefined;
  const previewURL = (path = "/") => {
    const base = server?.resolvedUrls?.local[0];
    if (!base) throw Error("本机测试站点未就绪");
    return new URL(path, base).href;
  };
  // Let Windows pick a free port outside its reserved ranges. The test
  // fixture and any new browser profiles must visit the same origin.
  test.use({
    baseURL: async ({ browser }, use) => {
      if (!server) {
        mkdirSync("output/studio", { recursive: true });
        // Windows may assign a port that Edge blocks (observed 1719).
        // Check the browser before any test creates state on this origin.
        const probe = await browser.newPage();
        try {
          for (let attempt = 1; attempt <= 5; attempt++) {
            server = await preview({
              preview: { host: "127.0.0.1", port: 0, strictPort: true },
            });
            try {
              await probe.goto(previewURL("/catalog.json"), {
                waitUntil: "commit",
              });
              break;
            } catch (error) {
              await server.close();
              server = undefined;
              if (
                attempt === 5 ||
                !(error instanceof Error) ||
                !error.message.includes("net::ERR_UNSAFE_PORT")
              )
                throw error;
            }
          }
        } finally {
          await probe.close();
        }
      }
      await use(previewURL());
    },
  });
  test.afterAll(async () => {
    await server?.close();
    server = undefined;
  });
  return previewURL;
}
export const btn = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
export async function start(p: Page) {
  p.on("pageerror", (e) => console.error(e.message));
  await p.goto("/");
  await btn(p, "Studio").click();
  await btn(p, "从模板新建").click();
  await btn(p, "选择站点预设 · 星灯档案").click();
  await btn(p, "用此模板创建").click();
  await expect(btn(p, "节点 基本资料")).toBeVisible();
}
export const panel = (p: Page, name: string) =>
  p.locator(".studioRail").getByRole("button", { name, exact: true }).click();
export async function openStarter(p: Page, name: string) {
  await p.route("**/catalog.json", (route) => route.fulfill({ json: [] }));
  await p.goto("/#/studio");
  await btn(p, "从模板新建").click();
  await btn(p, "选择通用 · " + name).click();
  await btn(p, "用此模板创建").click();
  await expect(p.locator(".studioRail")).toBeVisible();
}
export async function download(p: Page, name: string, file: string) {
  const result = p.waitForEvent("download", { timeout: 12000 });
  await btn(p, name).click();
  await (await result).saveAs(file);
}
export async function table(p: Page, name: string, numeric = false) {
  await btn(p, "新建数据表").click();
  const dialog = p.getByRole("dialog");
  await dialog.getByLabel("数据表名称").fill(name);
  if (numeric) await dialog.getByRole("button", { name: /数值表/ }).click();
  await btn(p, "创建数据表").click();
  await expect(p.getByLabel("数据表名称")).toHaveValue(name);
}
export async function paste(p: Page, source: string) {
  await btn(p, "批量添加").click();
  await p.getByLabel("粘贴记录").fill(source);
  await btn(p, "确认添加").click();
}
