import { defineConfig, devices } from "@playwright/test";
import { E2E_PORT } from "./tests/e2e/fixtures.mjs";

/*
 * End-to-end tests for the thesis black-box test cases (TC-CUS-01 to
 * TC-ADM-10). They run in order against a local copy of the app that uses a
 * throwaway in-memory database (see tests/e2e/start-server.mjs), never the live
 * site or the real database.
 */
const baseURL = `http://localhost:${E2E_PORT}`;

export default defineConfig({
  testDir: "./tests/e2e",
  // The cases follow one booking from start to finish, so they run in order.
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { outputFolder: "tests/e2e/report", open: "never" }]],
  outputDir: "tests/e2e/results",
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "node tests/e2e/start-server.mjs",
    url: `${baseURL}/api/health`,
    reuseExistingServer: false,
    timeout: 180_000,
    stdout: "pipe",
    stderr: "pipe",
  },
});
