# Workspace and assistant panel at phone width

2026-12-07 · `agent/workspace-phone-width` · T-050

## What was asked

A phone-width pass over the workspace page and the assistant panel at 320 and 390 px, fixing anything
that overflows or clips. PR #58 (the dashboard first screen) was merged first, as
`09a86a5`.

## How it was measured

A throwaway Playwright spec generated the project template ("Create a project management application
with team workspaces, a kanban board, a calendar and delivery analytics") against the normal e2e server
and, at each of 320 and 390 px, walked Overview, Board, Calendar and Analytics, then the navigation
sheet, the assistant panel and a pending proposal. For every element in the document it recorded the
bounding box, `scrollWidth` against `clientWidth`, and whether an ancestor scrolls or clips on purpose;
anything past the viewport or overflowing outside such a box was printed. Deleted before the commit.

## What it found

- `documentElement.scrollWidth` equalled the viewport at both widths on every page and state, and no
  element extended past it — the page itself does not overflow sideways.
- The kanban's second and third columns are cut by the card edge, but that is the board's own
  `overflow-x-auto` scroller (`components/workspace/render/task-views.tsx:265`), so they stay reachable.
- The assistant panel (`92vw`, max 380 px) fits at both widths, in the empty, busy and proposal states.
- **The one real clip:** the calendar's task chips. A day cell is about 37 px at 320 px and 42 px at
  390 px, which leaves a chip label 14 px and 24 px wide; the chip truncated to `A…`, `D…` at 320 and
  `Arc…`, `Shi…` at 390. A title clipped to one letter is noise, not information, and on a touch screen
  the `title` tooltip never appears.

## The fix

- `app/globals.css`: below 480 px a `.cal-task` is a 7 px accent dot (`min-height` cleared, no padding),
  its label becomes screen-reader-only, and `.cal-more-word` is hidden so a full cell reads `+2` rather
  than a clipped `+2 more`. The existing `tap-target` rule still gives each dot a 44 px touch area and
  the stacked-chip offsets still keep the two apart. Above 480 px nothing changes.
- `components/workspace/render/task-views.tsx`: the chip button carries `aria-label={task.title}`, so the
  whole title is the accessible name even where the label is visually hidden; `+N more` is split into a
  count and a word span for the rule above.
- `e2e/accessibility-states.spec.ts`: the phone test now opens the Calendar after the assistant audit and
  asserts the chip is at most 12 px wide, has a non-empty accessible name, and that the document does not
  scroll sideways.

Desktop is deliberately untouched: the visual gate photographs 1440 px only, and a viewport media query
at 480 px cannot reach it, so no baseline had to be regenerated on a host that cannot run the pinned
image (see T-049 and the backlog note).

## Verified

- `npm run typecheck` — 0 errors.
- `npm test` — 21 files, 125 tests passed.
- `npm run build` — clean.
- `npx playwright test e2e/phone-measure.spec.ts e2e/accessibility-states.spec.ts` — measured at 320 and
  390 px before and after; after the fix both widths report `scrollWidth` equal to the viewport, 7 px
  chips with 1 px hidden labels, and the phone accessibility test (including the new assertions) passes.
- Not verified: a phone browser on real hardware, and the 1440 px visual baselines (unchanged by
  construction, but not re-rendered here).

## Still open

- The assistant panel header still reads "Local planner · no API key" and its proposal footer "local
  planner": tester-facing developer vocabulary, but that copy is inside the visual gate's photographs and
  the baselines can only be regenerated on `linux/amd64` (this machine's Docker reports `aarch64`). Still
  the backlog bullet above.
