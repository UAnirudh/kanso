import fs from "node:fs/promises";
import { expect, test } from "./fixtures";

/**
 * The dashboard is the surface both recovery routes were missing: the export was
 * a `curl` recipe and the import a curl-only restore. This walks the round trip
 * the way a member would — take the file from the application card, hand it back
 * through Restore from file — and proves the restored application is a different
 * one that renders the exported interface.
 *
 * The name is unique per run: the suite shares one database, and the other specs
 * also generate "Project workspace" applications.
 */

const PROMPT =
  "Create a project management application with a kanban board, a calendar and delivery analytics";
const NAME = "Recovery round trip";

test("an application exports from its card and restores from the dashboard", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#app-prompt")).toBeVisible();

  await page.fill("#app-prompt", PROMPT);
  await page.fill("#app-name", NAME);
  await page.getByRole("button", { name: "Generate", exact: true }).click();
  await expect(page).toHaveURL(/\/apps\/app_/, { timeout: 40_000 });
  await expect(page.locator('[data-node-type="TaskBoard"]').first()).toBeVisible();
  const sourceId = new URL(page.url()).pathname.split("/apps/")[1]!;

  await page.goto("/");
  const card = page.locator("li", { hasText: NAME }).first();
  await expect(card).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    card.getByRole("link", { name: `Export ${NAME}` }).click(),
  ]);
  const file = await download.path();
  expect(file).toBeTruthy();
  const exported = JSON.parse(await fs.readFile(file!, "utf8")) as {
    format: string;
    app: { name: string };
    records: unknown[];
  };
  expect(exported.format).toBe("kanso.export.v1");
  expect(exported.app.name).toBe(NAME);
  expect(exported.records.length).toBeGreaterThan(0);

  await page.getByLabel("Restore from file").setInputFiles({
    name: "recovery-round-trip.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(exported)),
  });

  // A successful restore opens the new application, which is a different id than
  // the one exported and renders the board and seeded task the file carried.
  await page.waitForURL(
    (url) => url.pathname.startsWith("/apps/") && !url.pathname.endsWith(sourceId),
    { timeout: 40_000 },
  );
  await expect(page.locator('[data-node-type="TaskBoard"]').first()).toBeVisible();
  await expect(page.getByText("Draft the Q3 product brief").first()).toBeVisible();

  await page.goto("/");
  await expect(page.locator("li", { hasText: NAME })).toHaveCount(2);
});

test("a file that is not JSON is refused before any request", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#app-prompt")).toBeVisible();

  await page.getByLabel("Restore from file").setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("this is not a Kanso export"),
  });

  // Next mounts its own route announcer with role="alert", so scope to the
  // message rather than the role alone.
  await expect(
    page.getByRole("alert").filter({ hasText: "That file is not JSON." }),
  ).toBeVisible();
});
