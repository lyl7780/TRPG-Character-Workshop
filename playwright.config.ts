import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests",
  testMatch: "*.spec.ts",
  workers: 1,
  timeout: 45000,
  use: {
    channel: process.env.TCW_BROWSER ?? "chrome",
    viewport: { width: 1280, height: 900 },
  },
});
