import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { PINNED_NOW } from "./pinned-time";

/**
 * The non-negotiable acceptance scenario, exercised against a real server,
 * a real SQLite database and the real interface pipeline.
 *
 * An account is optional by design: each browser receives a guest identity, and
 * every guest joins the one shared workspace. The interesting property is that
 * shared data and personal interfaces stay independent per browser.
 *
 * No GROQ_API_KEY is configured for this run, so the interface assistant uses
 * its deterministic rule planner. The pipeline under test (schema validation,
 * proposal, preview, apply, revision, restore) is identical either way.
 */

const PROMPT =
  "Create a project management application with team workspaces, a kanban board, a calendar and delivery analytics";

async function openDashboard(page: Page) {
  // These tests create their own contexts, so they get no `page` fixture from
  // `e2e/fixtures.ts` and must pin the clock before the first navigation.
  await page.clock.setFixedTime(new Date(PINNED_NOW));
  await page.goto("/");
  await expect(page).toHaveURL(/\/dashboard/);
  const chip = page.getByTestId("guest-name").first();
  await expect(chip).toBeVisible();
  return (await chip.innerText()).trim();
}

async function openApp(page: Page) {
  await page.getByRole("link", { name: /Project workspace/ }).first().click();
  await expect(page).toHaveURL(/\/apps\/app_/);
  await expect(page.getByRole("heading", { name: "Overview", level: 1 })).toBeVisible();
}

test.describe.configure({ mode: "serial" });

test("per-browser adaptive interface over one shared workspace", async ({ browser }) => {
  const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pageA = await contextA.newPage();

  // 1. Opening Kanso mints a guest identity — no account, no form.
  const guestA = await openDashboard(pageA);
  expect(guestA).toMatch(/^Guest [0-9A-F]{4}$/);

  // 2. Generate a project-management application.
  await pageA.fill("#app-prompt", PROMPT);
  await pageA.getByRole("button", { name: "Generate", exact: true }).click();
  await expect(pageA).toHaveURL(/\/apps\/app_/, { timeout: 40_000 });
  await expect(pageA.getByRole("heading", { name: "Overview", level: 1 })).toBeVisible();
  await expect(pageA.locator('[data-node-type="TaskBoard"]')).toBeVisible();

  // 3. Create a task through the real dialog.
  await pageA.getByRole("button", { name: "New task" }).first().click();
  await pageA.fill("#task-title", "Review the launch checklist");
  await pageA.fill("#task-description", "Created by the acceptance test.");
  await pageA.getByRole("button", { name: "Create task" }).click();
  await expect(
    pageA.getByRole("button", { name: "Open Review the launch checklist" }),
  ).toBeVisible();

  // 4. It survives a refresh.
  await pageA.reload();
  await expect(
    pageA.getByRole("button", { name: "Open Review the launch checklist" }),
  ).toBeVisible();

  // 5. Ask for the signature change in plain language.
  const request =
    "Move my tasks to the left, add a progress chart on the right, and switch to dark mode.";
  await pageA.fill("#ai-prompt", request);
  await pageA.press("#ai-prompt", "Enter");

  // 6. A proposal is generated and previewed without saving.
  await expect(pageA.getByText("Proposed change")).toBeVisible({ timeout: 40_000 });
  await expect(pageA.getByText(/Preview ·/)).toBeVisible();
  // One description of the change: the diff. The raw operation list that used to
  // follow it ("Move component", "Theme → dark") said the same thing twice.
  await expect(pageA.getByRole("list", { name: "What will change" })).toBeVisible();
  await expect(pageA.getByText("Move component", { exact: true })).toHaveCount(0);
  await expect(pageA.getByText("Update component settings", { exact: true })).toHaveCount(0);
  await expect(pageA.locator(".surface")).toHaveAttribute("data-theme", "dark");
  await expect(pageA.locator('[data-node-type="ProgressChart"]')).toBeVisible();

  // 7. Apply it.
  await pageA.getByRole("button", { name: "Apply change" }).click();
  await expect(pageA.getByText("Applied to your interface")).toBeVisible();
  await expect(pageA.locator(".surface")).toHaveAttribute("data-theme", "dark");

  const boardBox = await pageA.locator('[data-node-type="TaskBoard"]').boundingBox();
  const chartBox = await pageA.locator('[data-node-type="ProgressChart"]').boundingBox();
  expect(boardBox && chartBox).toBeTruthy();
  expect(chartBox!.x).toBeGreaterThan(boardBox!.x + 100);

  // 8. Survives a refresh and a full re-navigation (the cookie is the identity).
  await pageA.reload();
  await expect(pageA.locator(".surface")).toHaveAttribute("data-theme", "dark");
  await expect(pageA.locator('[data-node-type="ProgressChart"]')).toBeVisible();

  await pageA.goto("/dashboard");
  expect((await pageA.getByTestId("guest-name").first().innerText()).trim()).toBe(guestA);
  await openApp(pageA);
  await expect(pageA.locator(".surface")).toHaveAttribute("data-theme", "dark");
  await expect(pageA.locator('[data-node-type="ProgressChart"]')).toBeVisible();

  // 9. A second browser is a second guest, and joins the same workspace with no invite.
  const contextB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pageB = await contextB.newPage();
  const guestB = await openDashboard(pageB);
  expect(guestB).not.toBe(guestA);

  await openApp(pageB);
  await expect(
    pageB.getByRole("button", { name: "Open Review the launch checklist" }),
  ).toBeVisible();
  await expect(pageB.locator(".surface")).toHaveAttribute("data-theme", "light");
  await expect(pageB.locator('[data-node-type="ProgressChart"]')).toHaveCount(0);

  // 10. B's own interface changes, over the same data.
  await pageB.fill("#ai-prompt", "Switch to light mode and add a calendar to this page");
  await pageB.press("#ai-prompt", "Enter");
  await expect(pageB.getByText("Proposed change")).toBeVisible({ timeout: 40_000 });
  // The preview names the component that will appear, not just the operation.
  await expect(pageB.getByText("Calendar added")).toBeVisible();
  await pageB.getByRole("button", { name: "Apply change" }).click();
  await expect(pageB.getByText("Applied to your interface")).toBeVisible();
  await expect(pageB.locator('[data-node-type="Calendar"]')).toBeVisible();

  // 11. A's interface is untouched by B's changes.
  await pageA.reload();
  await expect(pageA.locator(".surface")).toHaveAttribute("data-theme", "dark");
  await expect(pageA.locator('[data-node-type="ProgressChart"]')).toBeVisible();
  await expect(pageA.locator('[data-node-type="Calendar"]')).toHaveCount(0);

  // 12. Role boundaries: an admin demotes B to viewer. No browser owns the shared
  // workspace, so management rights never depend on one cookie.
  await pageA.getByRole("button", { name: "Members" }).click();
  const memberRow = pageA
    .getByRole("list", { name: "Workspace members" })
    .locator("li", { hasText: guestB });
  await expect(memberRow).toBeVisible();
  await memberRow.getByRole("combobox").selectOption("viewer");
  await expect(memberRow.getByRole("combobox")).toHaveValue("viewer");
  // The change is administration and appears in the workspace's trail.
  await expect(pageA.getByText(`changed ${guestB} to Viewer`)).toBeVisible();
  await pageA.getByRole("button", { name: "Close", exact: true }).click();

  await pageB.reload();
  await expect(pageB.getByRole("button", { name: "New task" })).toHaveCount(0);

  const appId = pageB.url().split("/apps/")[1]!;
  const forbidden = await pageB.request.post(`/api/apps/${appId}/records`, {
    data: { kind: "task", title: "Should be rejected" },
  });
  expect(forbidden.status()).toBe(403);

  // 13. Restore an earlier interface version.
  await pageA.getByRole("button", { name: /versions?$/ }).first().click();
  // A version explains what it changed before it is restored.
  await expect(pageA.locator("summary").first()).toBeVisible();
  await pageA.locator("summary").first().click();
  await expect(pageA.getByRole("list", { name: /^Changes in / }).first()).toBeVisible();
  await pageA
    .getByRole("button", { name: "Restore version: Generated from your description" })
    .click();
  await expect(pageA.locator(".surface")).toHaveAttribute("data-theme", "light");
  await expect(pageA.locator('[data-node-type="ProgressChart"]')).toHaveCount(0);

  // 13b. Undo puts the previous version back.
  await pageA.getByRole("button", { name: /versions?$/ }).first().click();
  await pageA.getByRole("button", { name: "Undo last change" }).click();
  await expect(pageA.locator(".surface")).toHaveAttribute("data-theme", "dark");

  // 13c. The workspace outlives this browser. Clearing its cookie starts a new
  // guest that is still an equal manager, so the stale row can be retired and the
  // workspace never ends up with nobody able to manage it.
  await pageA.context().clearCookies();
  await pageA.goto("/dashboard");
  const guestC = (await pageA.getByTestId("guest-name").first().innerText()).trim();
  expect(guestC).toMatch(/^Guest [0-9A-F]{4}$/);
  expect([guestA, guestB]).not.toContain(guestC);

  await openApp(pageA);
  await pageA.getByRole("button", { name: "Members" }).click();
  const staleRow = pageA
    .getByRole("list", { name: "Workspace members" })
    .locator("li", { hasText: guestA });
  await expect(staleRow).toBeVisible();
  await staleRow.getByRole("button", { name: "Remove" }).click();
  await expect(staleRow).toHaveCount(0);
  await expect(pageA.getByText(`removed ${guestA}`)).toBeVisible();
  await pageA.getByRole("button", { name: "Close", exact: true }).click();

  // 14. Mobile layout: navigation collapses to a sheet and the canvas stacks.
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const pageMobile = await mobile.newPage();
  await openDashboard(pageMobile);
  await openApp(pageMobile);

  await expect(pageMobile.getByRole("button", { name: "Open navigation" })).toBeVisible();
  await expect(pageMobile.getByRole("button", { name: "Version history" })).toHaveCount(0);

  const columns = await pageMobile
    .locator(".surface-grid")
    .evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length);
  expect(columns).toBe(1);

  await pageMobile.getByRole("button", { name: "Toggle interface assistant" }).click();
  await expect(pageMobile.locator("#ai-prompt")).toBeVisible();

  await contextA.close();
  await contextB.close();
  await mobile.close();
});

test("application and interface lifecycle controls", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await openDashboard(page);

  // Generate an app whose name we control, so the dashboard row is unambiguous.
  await page.fill(
    "#app-prompt",
    "A personal daily tracker with a task list, calendar and progress chart",
  );
  await page.fill("#app-name", "Lifecycle test app");
  await page.getByRole("button", { name: "Generate", exact: true }).click();
  await expect(page).toHaveURL(/\/apps\/app_/, { timeout: 40_000 });

  // Notes are removable, and a delete is now a tombstone version history can undo.
  await page.getByPlaceholder("Add a note…").fill("Temporary note");
  await page.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByText("Temporary note").first()).toBeVisible();
  await page.getByRole("button", { name: "Delete note Temporary note" }).click();
  const confirmNote = page.getByRole("button", {
    name: "Confirm deleting note Temporary note",
  });
  await expect(confirmNote).toBeEnabled();
  // Confirming removes the row this control lives in, so a pointer click races the removal:
  // Playwright sees the button detach, retries, and waits for a locator that is gone for good
  // until the test times out (the delete itself already happened). The note control is a plain
  // button rather than a form submit, so activate it in-page and then wait for the note to go.
  await confirmNote.evaluate((button) => (button as HTMLButtonElement).click());
  await expect(page.getByText("Temporary note")).toHaveCount(0);

  // The row survives the delete, so the History drawer lists it and can put it back.
  await page.getByRole("button", { name: /versions?$/ }).first().click();
  const historyDrawer = page.getByRole("dialog", { name: "Version history" });
  await expect(historyDrawer).toBeVisible();
  await expect(historyDrawer.getByText("Recently deleted")).toBeVisible();
  await historyDrawer.getByRole("button", { name: "Restore note Temporary note" }).click();
  await expect(
    historyDrawer.getByRole("button", { name: "Restore note Temporary note" }),
  ).toHaveCount(0);
  await historyDrawer.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByText("Temporary note").first()).toBeVisible();

  // Reset returns the interface to the layout it was generated with.
  await page.fill("#ai-prompt", "Switch to dark mode");
  await page.press("#ai-prompt", "Enter");
  await expect(page.getByText("Proposed change")).toBeVisible({ timeout: 40_000 });
  await page.getByRole("button", { name: "Apply change" }).click();
  await expect(page.locator(".surface")).toHaveAttribute("data-theme", "dark");

  await page.getByRole("button", { name: /versions?$/ }).first().click();
  await page.getByRole("button", { name: "Reset to the generated layout" }).click();
  await page.getByRole("button", { name: "Confirm reset" }).click();
  await expect(page.locator(".surface")).toHaveAttribute("data-theme", "light");

  // Applications can be renamed from the dashboard.
  await page.goto("/dashboard");
  const card = page.locator("li", { hasText: "Lifecycle test app" }).first();
  await card.getByRole("button", { name: "Rename" }).click();
  await card.locator('input[name="name"]').fill("Renamed lifecycle app");
  await card.getByRole("button", { name: "Save name" }).click();
  // Anchored: the card now also holds an Export link whose name contains the app
  // name, so an unanchored match is ambiguous.
  await expect(page.getByRole("link", { name: /^Renamed lifecycle app/ })).toBeVisible();

  // And deleted, behind a two-step confirmation. The first click only arms the button,
  // so wait for the confirm state before submitting it.
  const renamed = page.locator("li", { hasText: "Renamed lifecycle app" }).first();
  await renamed.getByRole("button", { name: "Delete Renamed lifecycle app" }).click();
  const confirmDelete = renamed.getByRole("button", {
    name: "Confirm deleting Renamed lifecycle app",
  });
  await expect(confirmDelete).toBeEnabled();
  // Confirming deletes the row this button lives in, so a pointer click races the removal:
  // Playwright sees the button detach, retries, and waits for a locator that is gone for good
  // until the test times out (the delete itself already happened). Submit the form the button
  // belongs to instead, then wait for the row to disappear.
  await confirmDelete.evaluate((button) => {
    const form = button.closest("form") as HTMLFormElement;
    form.requestSubmit(button as HTMLButtonElement);
  });
  await expect(page.getByRole("link", { name: /Renamed lifecycle app/ })).toHaveCount(0);

  await context.close();
});

test("identity, health and role boundaries are enforced server-side", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();

  // A request without the device cookie never gets an invented identity.
  const anonymous = await context.request.get("/api/apps/app_unknown/records");
  expect(anonymous.status()).toBe(401);
  const anonymousExport = await context.request.get("/api/apps/app_unknown/export");
  expect(anonymousExport.status()).toBe(401);

  // The health endpoint used by Docker and Render answers from the real database.
  const health = await context.request.get("/api/health");
  expect(health.status()).toBe(200);
  expect(await health.json()).toMatchObject({ ok: true, db: "up" });

  // A fresh browser joins the shared workspace, then hits the access boundaries.
  await openDashboard(page);
  const appLink = page.getByRole("link", { name: /Project workspace/ }).first();
  await expect(appLink).toBeVisible();
  const href = await appLink.getAttribute("href");
  const appId = href!.split("/apps/")[1]!;

  const missing = await page.request.get("/api/apps/app_does_not_exist/records");
  expect(missing.status()).toBe(404);

  // The shared workspace has no owner row: it belongs to Kanso, not to a browser.
  const roster = (await (await page.request.get(`/api/apps/${appId}/members`)).json()) as {
    members: Array<{ userId: string; name: string; role: string }>;
  };
  expect(roster.members.length).toBeGreaterThan(0);
  expect(roster.members.every((member) => member.role !== "owner")).toBe(true);

  // Another browser joins with the same rights; this admin demotes it to viewer.
  const second = await browser.newContext();
  const secondPage = await second.newPage();
  const guestB = await openDashboard(secondPage);
  const joined = (await (await page.request.get(`/api/apps/${appId}/members`)).json()) as {
    members: Array<{ userId: string; name: string }>;
  };
  const target = joined.members.find((member) => member.name === guestB);
  expect(target).toBeTruthy();
  const demoted = await page.request.patch(`/api/apps/${appId}/members`, {
    data: { userId: target!.userId, role: "viewer" },
  });
  expect(demoted.status()).toBe(200);

  // A demoted browser reads the shared data but cannot manage members or write.
  const readable = await secondPage.request.get(`/api/apps/${appId}/records`);
  expect(readable.status()).toBe(200);

  const cannotManage = await secondPage.request.patch(`/api/apps/${appId}/members`, {
    data: { userId: target!.userId, role: "admin" },
  });
  expect(cannotManage.status()).toBe(403);

  const cannotWrite = await secondPage.request.post(`/api/apps/${appId}/records`, {
    data: { kind: "task", title: "Should be rejected" },
  });
  expect(cannotWrite.status()).toBe(403);

  // Export is a read, so a demoted viewer still takes their own view of the app —
  // as a named download, carrying the viewer's role and none of the app's write paths.
  const exported = await secondPage.request.get(`/api/apps/${appId}/export`);
  expect(exported.status()).toBe(200);
  expect(exported.headers()["content-disposition"]).toMatch(/^attachment; filename="kanso-.+\.json"$/);
  const exportedBody = (await exported.json()) as {
    format: string;
    role: string;
    records: unknown[];
    interface: { pages: Record<string, unknown> };
  };
  expect(exportedBody.format).toBe("kanso.export.v1");
  expect(exportedBody.role).toBe("viewer");
  expect(exportedBody.records.length).toBeGreaterThan(0);
  expect(Object.keys(exportedBody.interface.pages).length).toBeGreaterThan(0);

  // The export has a reader now: a viewer may download their own view but not
  // import, because a restore inserts an application into the workspace.
  const cannotImport = await secondPage.request.post(`/api/apps/import`, {
    data: { payload: exportedBody },
  });
  expect(cannotImport.status()).toBe(403);

  const restored = await page.request.post(`/api/apps/import`, {
    data: { payload: exportedBody },
  });
  expect(restored.status()).toBe(201);
  const restoredBody = (await restored.json()) as { appId: string; records: number };
  expect(restoredBody.appId).not.toBe(appId);
  expect(restoredBody.records).toBe(exportedBody.records.length);
  // Restoring is a write too, and the role check precedes the record lookup.
  const cannotRestore = await secondPage.request.post(
    `/api/apps/${appId}/records/rec_unknown/restore`,
  );
  expect(cannotRestore.status()).toBe(403);

  // The audit trail names who was removed, so a viewer cannot read it.
  const cannotAudit = await secondPage.request.get(`/api/apps/${appId}/audit`);
  expect(cannotAudit.status()).toBe(403);

  await second.close();
  await context.close();
});
