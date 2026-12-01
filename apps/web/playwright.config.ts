import { defineConfig } from "@playwright/test";

/**
 * Print checks (CLAUDE.md Phase 11.7): every list, report and chart page in print mode, against a
 * disposable seeded database. Build first (`npm run build`); the test starts `next start` itself.
 *   E2E_DATABASE_URL  default postgres://postgres:postgres@localhost:5433/crossy_e2e (Docker, wiped each run)
 * Locally it uses the installed Google Chrome; CI installs Playwright's Chromium.
 */
const PORT = Number(process.env.E2E_PORT ?? 3100);
export const E2E_DATABASE_URL = process.env.E2E_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5433/crossy_e2e";

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  globalSetup: "./e2e/global-setup.ts",
  use: {
    baseURL: `http://localhost:${PORT}`,
    storageState: "e2e/.auth/state.json",
    channel: process.env.CI ? undefined : "chrome",
    viewport: { width: 1280, height: 900 },
  },
  webServer: {
    command: `npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: { DATABASE_URL: E2E_DATABASE_URL, BETTER_AUTH_URL: `http://localhost:${PORT}` },
  },
});
