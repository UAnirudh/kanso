import { expect, test } from "./fixtures";
import { audit } from "./axe";
import { generateWorkspace } from "./workspace";

/**
 * ADR-18: the states the page walk cannot reach.
 *
 * ADR-14…17 audit pages at rest. The surfaces a guest actually spends time in —
 * the task dialog, the members roster, version history, the assistant's pending
 * preview and the phone layout — are overlays and responsive variants that the
 * page walk never opens, so a regression there was invisible to both gates. Each
 * pass here drives the real control and audits the resulting state at the same
 * serious/critical WCAG A/AA threshold.
 */

const PROMPT =
  "Create a project management application with team workspaces, a kanban board, a calendar and delivery analytics";

test("task, members and version-history dialogs meet WCAG A/AA", async ({ page }) => {
  await generateWorkspace(page, PROMPT, '[data-node-type="TaskBoard"]');

  await page.getByRole("button", { name: "New task" }).first().click();
  await expect(page.getByRole("dialog", { name: "New task" })).toBeVisible();
  await audit(page, "new-task dialog");
  await page.getByRole("button", { name: "Close", exact: true }).click();

  await page.getByRole("button", { name: "Members" }).click();
  await expect(page.getByRole("dialog", { name: "Workspace members" })).toBeVisible();
  await audit(page, "members dialog");
  await page.getByRole("button", { name: "Close", exact: true }).click();

  await page.getByRole("button", { name: "Version history" }).click();
  await expect(page.getByRole("dialog", { name: "Version history" })).toBeVisible();
  await audit(page, "version-history drawer");
  await page.getByRole("button", { name: "Close", exact: true }).click();
});

test("the assistant's pending preview meets WCAG A/AA", async ({ page }) => {
  await generateWorkspace(page, PROMPT, '[data-node-type="TaskBoard"]');

  await page.fill(
    "#ai-prompt",
    "Move my tasks to the left, add a progress chart on the right, and switch to dark mode.",
  );
  await page.press("#ai-prompt", "Enter");
  await expect(page.getByText("Proposed change")).toBeVisible({ timeout: 40_000 });

  // The proposal previews the dark palette and a different layout, so this is
  // the only pass that audits the canvas while it is unsaved.
  await audit(page, "assistant preview");
});

test.describe("phone layout", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("the phone canvas, navigation sheet and assistant meet WCAG A/AA", async ({ page }) => {
    await generateWorkspace(page, PROMPT, '[data-node-type="TaskBoard"]');
    await audit(page, "phone canvas");

    await page.getByRole("button", { name: "Open navigation" }).click();
    await expect(page.getByRole("button", { name: "Close navigation" })).toBeVisible();
    await audit(page, "phone navigation sheet");
    // The overlay is full-screen but the drawer sits above its left 244 px, so
    // tap the part of the scrim a person would use to dismiss it.
    await page
      .getByRole("button", { name: "Close navigation" })
      .click({ position: { x: 350, y: 500 } });

    await page.getByRole("button", { name: "Toggle interface assistant" }).click();
    // The scrim and the panel's own X share the label, so either proves it opened.
    await expect(page.getByRole("button", { name: "Close assistant" }).first()).toBeVisible();
    await audit(page, "phone assistant");
  });
});
