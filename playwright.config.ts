import { defineConfig, devices } from "@playwright/test";
import { PINNED_NOW } from "./e2e/pinned-time";

const PORT = 3100;
const baseURL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: "./e2e",
  timeout: 120_000,
  expect: {
    timeout: 20_000,
    // ADR-19: the budget is an absolute count, not a share. ADR-17 allowed
    // 0.2 % of a 1440×900 page, which is 2,592 pixels — more than the 2,234 the
    // whole personal calendar moved when its chips gained an ellipsis, and nine
    // times the project calendar's 277, so a text change could land green. 32
    // pixels absorbs a stray antialiased edge and nothing wider than one glyph
    // cluster; an unchanged page now renders to exactly 0 (the random guest
    // name in the activity feed is pinned in `e2e/visual.spec.ts`).
    toHaveScreenshot: { maxDiffPixels: 32 },
  },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    // The generated calendar reads local dates from the browser clock, so the
    // day of a screenshot must not depend on the machine's timezone.
    timezoneId: "UTC",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: {
    command: "npm run e2e:server",
    url: `${baseURL}/api/health`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      DATABASE_PATH: ".data/e2e.db",
      NEXT_PUBLIC_APP_URL: baseURL,
      GROQ_API_KEY: "",
      // Pins seed due dates and record timestamps to the browser clock the
      // visual spec freezes (ADR-17); ignored in production.
      KANSO_TEST_NOW: PINNED_NOW,
    },
  },
});
