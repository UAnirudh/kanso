# Visual-regression gate: both templates, both themes

- Date: 2026-11-29
- Agent: codebuff
- Task: T-025
- Branch: `agent/visual-regression`

## Goal
Catch the layout defects the axe gate cannot see by comparing screenshots of every generated page
in both interface palettes.

## Changed
- `e2e/visual.spec.ts` — 14 baselines: the project template's Overview, Board, Calendar and
  Analytics plus the personal tracker's Today, Calendar and Progress, each in light and dark.
  `toHaveScreenshot` allows 0.2% of pixels to move, captures the full page, waits out the palette
  toast, and masks the random guest name in the sidebar footer. Skips off Linux: the baselines are
  rendered by the same pinned Playwright image the `e2e` job runs in (ADR-17).
- `e2e/workspace.ts` — `generateWorkspace`, `openPage` and `switchTheme` moved out of the axe spec,
  so both gates navigate the same way and a new page only has to be added once.
- `e2e/pinned-time.ts`, `e2e/fixtures.ts`, `lib/clock.ts` (new), `lib/db.ts`,
  `lib/services/generation.ts`, `lib/format.ts`, `lib/analytics.ts` — one instant for the whole
  suite. The server reads `KANSO_TEST_NOW` (only outside production) for seeds, record timestamps,
  `todayIso`, `relativeTime` and the weekly chart buckets; every page the suite opens is frozen at
  the same instant by the fixture, and the acceptance spec pins the pages it creates itself.
- `playwright.config.ts` — pins `KANSO_TEST_NOW` for the e2e server, sets `timezoneId: "UTC"` and
  the screenshot tolerance.
- `e2e/visual.spec.ts-snapshots/` — 14 Linux baselines (2.0 MB).
- Docs: ADR-17 in `ARCHITECTURE.md`; Phase 10 checkbox in `IMPLEMENTATION_PLAN.md`; the
  `test:e2e` row and a baseline note in `README.md`; T-025 row here.
- T-026 filed: the calendar clips task titles mid-word at 1440 px, and the new baseline records
  that state. Not fixed in passing (AGENTS.md §9.3).

## Verified
- `npm run typecheck` → exit 0.
- `npm test` → 67 passed, 8 files.
- `npm run test:e2e` (Windows) → 7 passed, 2 skipped (the visual spec skips off Linux), 1.3 m.
  Two earlier attempts failed at the assistant step with no request leaving the browser: the trace
  showed a hydration mismatch because the server was pinned while the browser was not, and React
  regenerated the tree under the test. Pinning `todayIso`, `relativeTime` and `weeklyCompletions`
  through the same clock fixed both the mismatch and the prompt that vanished before Enter.
- Inside `mcr.microsoft.com/playwright:v1.65.1-noble` with Node 22.23.5 (the image default is
  Node 26, which the repo's `better-sqlite3` build does not support; CI gets Node 22 from
  `actions/setup-node`):
  - `npx playwright test e2e/visual.spec.ts --update-snapshots` → 2 passed, 14 baselines written;
    a second run against those baselines → 2 passed (33.1 s).
  - After the clock fix, a third run against the same files → 2 passed (33.9 s), so the fix did not
    move a single baseline.
- Inspected `project-calendar-light` and `personal-progress-dark`: dates render June 2026 from the
  pinned clock, no theme toast is in frame, and the mask blends into the sidebar.

## Not verified
- A local Linux comparison: this machine is Windows, so locally only the skip path runs.
- Hover, focus, dialog, assistant-preview and phone-width states are not captured.
- The five CI checks on the pull request (see the PR).

## Next step
Merge the pull request once its five checks are green, then regenerate a baseline with
`npx playwright test e2e/visual.spec.ts --update-snapshots` inside the pinned image whenever a
layout change is intentional.

## Open questions
T-026: should the calendar chips truncate with an ellipsis, wrap, or collapse to "+N more"?
