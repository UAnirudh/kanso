import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { PINNED_NOW } from "./pinned-time";

/**
 * A shared workspace reads as people, not device ids. One browser names itself
 * from the Members dialog; a second browser in the same workspace loads the same
 * application and sees the chosen name in the roster. The name is a label on the
 * caller's own row, so this also pins that the second browser's row is not
 * touched by it.
 */

const PROMPT =
  "Create a project management application with team workspaces, a kanban board, a calendar and delivery analytics";

async function openDashboard(page: Page) {
  await page.clock.setFixedTime(new Date(PINNED_NOW));
  await page.goto("/");
  await expect(page).toHaveURL(/\/dashboard/);
}

test("a member names themselves and a teammate sees the name", async ({ browser }) => {
  const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pageA = await contextA.newPage();
  await openDashboard(pageA);
  await pageA.fill("#app-prompt", PROMPT);
  await pageA.getByRole("button", { name: "Generate", exact: true }).click();
  await expect(pageA).toHaveURL(/\/apps\/app_/, { timeout: 40_000 });
  const appPath = new URL(pageA.url()).pathname;

  // The generated label comes from the device id, and it is what the picker and
  // the feed would otherwise show the team.
  await expect(pageA.getByTestId("guest-name")).toContainText("Guest ");

  await pageA.getByRole("button", { name: "Members" }).click();
  const dialogA = pageA.getByRole("dialog", { name: "Workspace members" });
  await expect(dialogA.getByLabel("Your name")).toHaveValue(/^Guest /);
  await dialogA.getByLabel("Your name").fill("Ari Chen");
  await dialogA.getByRole("button", { name: "Save name" }).click();
  await expect(pageA.getByText("Your name is now Ari Chen")).toBeVisible();
  // The shell reads the server's name, so the sidebar updating proves the save
  // reached the row rather than only the field.
  await expect(pageA.getByTestId("guest-name")).toHaveText("Ari Chen");
  await expect(
    dialogA.getByRole("list", { name: "Workspace members" }).getByText("You", { exact: true }),
  ).toBeVisible();
  await pageA.getByRole("button", { name: "Close", exact: true }).click();

  // A second browser is a second member of the same workspace.
  const contextB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pageB = await contextB.newPage();
  await openDashboard(pageB);
  await pageB.goto(appPath);
  await expect(pageB.getByRole("heading", { name: "Overview", level: 1 })).toBeVisible();
  await pageB.getByRole("button", { name: "Members" }).click();
  const dialogB = pageB.getByRole("dialog", { name: "Workspace members" });
  await expect(dialogB.getByText("Ari Chen", { exact: true })).toBeVisible();
  // The reader kept the generated name: renaming is scoped to the caller.
  await expect(pageB.getByTestId("guest-name")).toContainText("Guest ");

  await contextA.close();
  await contextB.close();
});
