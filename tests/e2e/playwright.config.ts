import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  timeout: 90000,
  expect: { timeout: 30000 },
  workers: 1,
  outputDir: "../../data/reports/pw4-results",
  use: {
    channel: process.platform === "win32" ? "chrome" : undefined,
    headless: true,
    viewport: { width: 1440, height: 900 },
  },
});
