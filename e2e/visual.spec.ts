import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { generateWorkspace, openPage, switchTheme } from "./workspace";

/**
 * ADR-17: the visual gate.
 *
 * The axe gate proves semantics, not layout. The defects the Phase 3 visual QA
 * pass actually found — a stacked filter bar, clipped kanban columns,
 * overlapping edit toolbars, overflowing chart labels — were all invisible to
 * axe and only caught by a person looking at 15 screenshots. This spec turns
 * that pass into a comparison: every page of both generated templates, in both
 * palettes, is captured at a fixed viewport and a diff fails the job.
 *
 * Why the clock is pinned: the seeds are dated relative to "today" (overdue,
 * due today, due in three days) and the calendar renders the current month, so
 * an unpinned screenshot changes every day and every month. `KANSO_TEST_NOW`
 * (see `lib/clock.ts`) fixes the server side and `e2e/fixtures.ts` fixes every
 * page the suite opens at the same instant.
 *
 * Why Linux only: a screenshot is a picture of a font rasterizer. Baselines are
 * rendered by `mcr.microsoft.com/playwright:v1.65.1-noble`, the exact image the
 * `e2e` job runs in, so the gate is the CI job. On another platform this test
 * skips rather than comparing against pixels it cannot match; regenerate the
 * baseline in the image when Chromium or the image changes.
 *
 * Regenerate (inside the pinned image, after an intentional UI change):
 *   npx playwright test e2e/visual.spec.ts --update-snapshots
 * On a host that is not linux/amd64, label the pull request `refresh-baselines` instead:
 * `.github/workflows/visual-baselines.yml` re-renders them in that image and uploads the
 * folder as an artifact (see AGENTS.md §7).
 */

/**
 * ADR-19: the personal calendar's activity feed prints each actor's name, and
 * identity derives that name from the random device id (`lib/identity.ts`), so
 * every run re-rendered "Guest 12A3" as different pixels — 2,191 of them, which
 * is what the old 0.2 % budget existed to absorb. Masking the name does not
 * work: its box is as wide as the name, so the mask itself moves. A fixed
 * device id makes the guest row (and so the name) the same every run, which is
 * what lets the gate compare the page at zero tolerance.
 */
const PINNED_DEVICE_ID = "00000000000000000000000000000000";
const DEVICE_COOKIE = "kanso_device"; // lib/identity.ts

const TEMPLATES = [
  {
    name: "project",
    prompt:
      "Create a project management application with team workspaces, a kanban board, a calendar and delivery analytics",
    marker: '[data-node-type="TaskBoard"]',
    pages: [
      { title: "Overview", marker: '[data-node-type="TaskBoard"]' },
      { title: "Board", marker: '[data-node-type="TaskBoard"]' },
      { title: "Calendar", marker: '[data-node-type="Calendar"]' },
      { title: "Analytics", marker: '[data-node-type="ProgressChart"]' },
    ],
  },
  {
    name: "personal",
    prompt: "A personal daily tracker with a task list, calendar and progress chart",
    marker: '[data-node-type="StatSummary"]',
    pages: [
      { title: "Today", marker: '[data-node-type="StatSummary"]' },
      { title: "Calendar", marker: '[data-node-type="Calendar"]' },
      { title: "Progress", marker: '[data-node-type="ProgressChart"]' },
    ],
  },
];

test.skip(
  process.platform !== "linux",
  "Baselines are rendered by mcr.microsoft.com/playwright:v1.65.1-noble; see ADR-17.",
);

async function capture(page: Page, name: string) {
  // Switching palette raises a toast that auto-dismisses after 3.8 s; capturing
  // it would make the baseline depend on timing rather than layout.
  await expect(page.getByRole("status")).toHaveCount(0);
  // The only per-run identity in frame: the guest name and its initials are
  // random per browser. Masking the sidebar footer hides those two values and
  // nothing that carries layout information; the colour matches the sidebar so
  // the mask does not dominate the diff.
  await expect(page).toHaveScreenshot(`${name}.png`, {
    fullPage: true,
    mask: [page.locator("aside > div:last-child")],
    maskColor: "#0a0b0e",
  });
}

for (const template of TEMPLATES) {
  test(`${template.name} template renders identically on every page in both themes`, async ({
    page,
  }) => {
    await page.context().addCookies([
      { name: DEVICE_COOKIE, value: PINNED_DEVICE_ID, domain: "127.0.0.1", path: "/" },
    ]);
    await generateWorkspace(page, template.prompt, template.marker);

    for (const { title, marker } of template.pages) {
      await openPage(page, title, marker);
      await capture(page, `${template.name}-${title.toLowerCase()}-light`);
    }

    await switchTheme(page, "dark");

    for (const { title, marker } of template.pages) {
      await openPage(page, title, marker);
      await capture(page, `${template.name}-${title.toLowerCase()}-dark`);
    }
  });
}
