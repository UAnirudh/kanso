import { test as base } from "@playwright/test";
import { PINNED_NOW } from "./pinned-time";

/**
 * Every page in the suite runs at the instant the e2e server is pinned to
 * (ADR-17). The server's clock is fixed by `KANSO_TEST_NOW`; without this the
 * browser's real clock makes the first render disagree with the HTML the server
 * sent. The notes panel formats a timestamp absolutely once it is old enough,
 * and the calendar's "today" comes from `Date.now()`, so React logs a hydration
 * mismatch and regenerates the whole tree — which is also how a filled-in
 * assistant prompt can vanish before Enter reaches it.
 *
 * Tests that create their own context with `browser.newContext()` get no `page`
 * fixture, so they pin the page themselves (see `openDashboard` in the
 * acceptance spec).
 */
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.clock.setFixedTime(new Date(PINNED_NOW));
    await use(page);
  },
});

export { expect } from "@playwright/test";
