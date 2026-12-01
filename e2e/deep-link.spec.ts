import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { generateWorkspace } from "./workspace";

/**
 * A hard load of the workspace URL must paint the HTML the server sent.
 *
 * Regression (2026-12-01): the workspace was rendered inside a `<Suspense>`
 * boundary in `app/apps/[appId]/page.tsx`, so on a hard load React streamed the
 * whole interface into a hidden `<div id="S:0">` and revealed it from an inline
 * `$RC` script — and that reveal is scheduled from inside `requestAnimationFrame`.
 * Chromium does not service rAF in a document it reports as `hidden`: a
 * background tab, an occluded window, an embedded preview panel. The page then
 * kept the fallback on screen ("Loading your interface…") with the complete
 * interface already in the response — no console error, every chunk `200`, and
 * an accessibility tree that showed only the skeleton, which is why the earlier
 * probes recorded it as "not reproducible".
 *
 * These load the route the way a bookmark, a posted link or a reload does: in a
 * tab that can paint, in a browser that cannot run its scripts, and as the raw
 * document.
 */

const PROMPT = "A personal daily tracker with a task list, calendar and progress chart";
const HOME_MARKER = '[data-node-type="StatSummary"]';
// The same component as it appears in the served document, where a selector's
// brackets do not exist.
const HOME_ATTRIBUTE = 'data-node-type="StatSummary"';
const PENDING_TEXT = "Loading your interface";
// Anything React streams during a hard load lands in a hidden div whose id starts
// with "S:"; nothing on this route may be parked in one.
const STREAMED = 'div[hidden][id^="S:"]';

/** Generates a workspace and returns its id, for the hard loads below. */
async function generate(page: Page): Promise<string> {
  await generateWorkspace(page, PROMPT, HOME_MARKER);
  return page.url().split("/apps/")[1]!;
}

test("a hard load of the workspace URL renders the interface", async ({ page }) => {
  const appId = await generate(page);

  await page.goto(`/apps/${appId}`);
  await expect(page.getByRole("heading", { level: 1, name: "Today" })).toBeVisible();
  await expect(page.locator(HOME_MARKER).first()).toBeVisible();
  await expect(page.locator(STREAMED)).toHaveCount(0);
  // The pending state belongs to client transitions; a first paint that keeps it
  // on screen is the regression these tests exist for.
  await expect(page.getByText(PENDING_TEXT)).toHaveCount(0);
});

test("the workspace renders with JavaScript switched off", async ({ browser, page }) => {
  // The reveal script cannot run at all, which is the state the hidden document was
  // stuck in: no script can rescue the first paint, so everything a person needs
  // must already be in the document. A background tab cannot be staged in
  // headless Chromium (every tab reports `visible`), but this is the same rule.
  const appId = await generate(page);

  const context = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 1440, height: 900 },
  });
  // Same guest, so the load is not sent through identity minting first.
  await context.addCookies(await page.context().cookies());
  const noJs = await context.newPage();
  await noJs.goto(`/apps/${appId}`);

  await expect(noJs.getByRole("heading", { level: 1, name: "Today" })).toBeVisible();
  await expect(noJs.locator(HOME_MARKER).first()).toBeVisible();
  await expect(noJs.locator(STREAMED)).toHaveCount(0);
  await expect(noJs.getByText(PENDING_TEXT)).toHaveCount(0);

  await context.close();
});

test("the document the server sends already contains the workspace", async ({ page }) => {
  const appId = await generate(page);

  const response = await page.request.get(`/apps/${appId}`);
  expect(response.status()).toBe(200);
  const html = await response.text();

  // The canvas is in the document, not only in a script that moves it there.
  expect(html).toContain(HOME_ATTRIBUTE);
  expect(html).not.toContain(PENDING_TEXT);
});
