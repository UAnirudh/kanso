import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { PINNED_NOW } from "./pinned-time";

/**
 * Layout sharing, in a real browser: two guest identities in the one shared
 * workspace, one of them arranging the application, the other starting from that
 * arrangement. The data is shared and the interface is not, so the copy has to
 * move the layout and nothing else — and it has to be a saved version, not a
 * preview that disappears on reload.
 */

const PROMPT =
  "Create a project management application with team workspaces, a kanban board, a calendar and delivery analytics";

async function openDashboard(page: Page) {
  await page.clock.setFixedTime(new Date(PINNED_NOW));
  await page.goto("/");
  await expect(page).toHaveURL(/\/dashboard/);
  return (await page.getByTestId("guest-name").first().innerText()).trim();
}

test.describe.configure({ mode: "serial" });

test("a teammate's layout can be the starting point", async ({ browser }) => {
  // 1. One browser generates the application and switches it to the dark theme,
  //    which is the arrangement the other browser will inherit.
  const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pageA = await contextA.newPage();
  const authorName = await openDashboard(pageA);

  await pageA.fill("#app-prompt", PROMPT);
  await pageA.getByRole("button", { name: "Generate", exact: true }).click();
  await expect(pageA).toHaveURL(/\/apps\/app_/, { timeout: 40_000 });

  await pageA.getByRole("button", { name: "Appearance settings" }).click();
  await pageA.getByRole("button", { name: "dark", exact: true }).click();
  await expect(pageA.locator(".surface")).toHaveAttribute("data-theme", "dark");
  // Other specs in this run leave applications in the same shared workspace, so
  // the second browser opens the one under test by URL rather than by picking the
  // first card on the dashboard — which may belong to another test.
  const appPath = new URL(pageA.url()).pathname;

  // 2. A second browser is a second guest in the same workspace: it sees the
  //    shared application with its own, untouched interface.
  const contextB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pageB = await contextB.newPage();
  await openDashboard(pageB);
  await pageB.goto(appPath);
  await expect(pageB.getByRole("heading", { name: "Overview", level: 1 })).toBeVisible();
  await expect(pageB.locator(".surface")).toHaveAttribute("data-theme", "light");

  // 3. The picker offers the teammate who has opened this app, by name.
  await pageB.getByRole("button", { name: "Appearance settings" }).click();
  await pageB.getByRole("button", { name: "Start from a teammate's layout" }).click();
  await expect(pageB.getByRole("dialog", { name: "Start from a teammate's layout" })).toBeVisible();
  const useLayout = pageB.getByRole("button", { name: `Use ${authorName}'s layout` });
  await expect(useLayout).toBeVisible();

  // 4. Adopting it applies the arrangement as the reader's own version, and the
  //    author's interface is unaffected (checked after the reload below).
  await useLayout.click();
  await expect(pageB.getByText(`Started from ${authorName}'s layout`)).toBeVisible();
  await expect(pageB.locator(".surface")).toHaveAttribute("data-theme", "dark");

  // 5. It survives a reload, because it was saved rather than previewed.
  await pageB.reload();
  await expect(pageB.locator(".surface")).toHaveAttribute("data-theme", "dark");
  await expect(pageA.locator(".surface")).toHaveAttribute("data-theme", "dark");

  await contextA.close();
  await contextB.close();
});
