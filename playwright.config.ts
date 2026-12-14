import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests",
  testMatch: "*.spec.ts",
  workers: 1,
  timeout: 45000,
  use: {
    channel: process.env.TCW_BROWSER ?? "chrome",
    baseURL: "http://127.0.0.1:4173",
    viewport: { width: 1280, height: 900 },
  },
});
