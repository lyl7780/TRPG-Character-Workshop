import { test, expect } from "@playwright/test";
import { existsSync } from "node:fs";
test("PDF.js standalone viewer edits, saves, closes and reopens Chinese text", async ({
  browser,
}) => {
  const open = async (file: string) => {
    const page = await browser.newPage();
    page.on("pageerror", (e) => console.log(e.message));
    await page.route("http://reader.local/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      const asset =
        path === "/"
          ? "tests/reader.html"
          : path === "/card.pdf"
            ? "output/pdf/" + file
            : "node_modules/pdfjs-dist" + path;
      if (!existsSync(asset)) return route.abort();
      return route.fulfill({
        path: asset,
        ...(asset.endsWith(".mjs") ? { contentType: "text/javascript" } : {}),
      });
    });
    await page.goto("http://reader.local/");
    await page.locator('input[name="Hero.Name"]').waitFor({ timeout: 8000 });
    await expect(page.locator('input[name="Hero.Observer"]')).toBeChecked();
    for (const [field, value] of [
      ["Skill.Observe", "7"],
      ["Skill.Note", "3"],
      ["Hero.Inspiration", "12"],
    ])
      await expect(page.locator('input[name="' + field + '"]')).toHaveValue(
        value,
      );
    return page;
  };
  const a = await open("browser.pdf");
  const name = a.locator('input[name="Hero.Name"]');
  await expect(name).toHaveValue("林澈");
  await name.fill("苏遥");
  await name.press("Tab");
  const download = a.waitForEvent("download");
  await a.getByText("另存").click();
  await (await download).saveAs("output/pdf/edited.pdf");
  await a.close();
  const b = await open("edited.pdf");
  const edited = b.locator('input[name="Hero.Name"]');
  await expect(edited).toHaveValue("苏遥");
  await expect(edited).toBeEditable();
  await b.screenshot({ path: "output/pdf/reopened.png" });
  await edited.fill("林澈");
  await expect(edited).toHaveValue("林澈");
  await b.close();
});
