import { expect, type Page } from "@playwright/test";

/**
 * The walk both generated-workspace gates use.
 *
 * The axe spec (ADR-14…16) and the visual spec (ADR-17) visit the same pages of
 * the same two templates in the same two themes. Keeping the navigation here
 * means a new page or a third template only has to be added once, and the two
 * gates can never disagree about what "the page is open" means.
 */

// The Appearance control writes the theme through a real operation, so the
// assertion covers the canvas the server would persist — not a CSS class.
export async function switchTheme(page: Page, theme: "light" | "dark") {
  await page.getByRole("button", { name: "Appearance settings" }).click();
  const option = page.getByRole("button", { name: theme, exact: true });
  await option.click();
  await expect(page.locator(".surface")).toHaveAttribute("data-theme", theme);
  await expect(option).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Close appearance settings" }).click();
  await expect(option).toHaveCount(0);
}

// The marker is a catalog component that only this page renders, so waiting for
// it proves the canvas actually mounted before anything is scanned or captured.
export async function openPage(page: Page, title: string, marker: string) {
  await page
    .getByRole("navigation", { name: "Application pages" })
    .getByRole("button", { name: title, exact: true })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(page.locator(marker).first()).toBeVisible();
}

// Generated documents start in the light palette, so each caller scans that
// palette first and only then switches, the way a person would.
export async function generateWorkspace(page: Page, prompt: string, marker: string) {
  await page.goto("/");
  await page.fill("#app-prompt", prompt);
  await page.getByRole("button", { name: "Generate", exact: true }).click();
  await expect(page).toHaveURL(/\/apps\/app_/, { timeout: 40_000 });
  await expect(page.locator(".surface")).toHaveAttribute("data-theme", "light");
  await expect(page.locator(marker).first()).toBeVisible();
}
