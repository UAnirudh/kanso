# Calendar chips truncate with an ellipsis

- Date: 2026-11-29
- Agent: codebuff
- Task: T-026
- Branch: `agent/calendar-chips`

## Goal
Decide how a calendar chip shows a title wider than its cell, and stop the cell from cutting
it mid-word.

## Decision
One line with an ellipsis. Two lines do not fit: the cell is 54 px tall and already holds a day
number plus two 18 px chips 6 px apart, so a wrapped title would overflow the cell that clipped
it in the first place. Collapsing a single title to "+N more" would hide a task that is already
reachable, while "+N more" still covers days with more than two. The chip is a button with
`title`, so the whole string stays available on hover and its accessible name is unchanged; the
ellipsis is the affordance that a sighted reader was missing.

## Changed
- `components/workspace/render/task-views.tsx` — the title sits in a `.cal-task-label` span.
- `app/globals.css` — the chip gains `min-width: 0` and `overflow: hidden` (a flex item cannot
  shrink below its content without the first), and the label truncates with `text-overflow:
  ellipsis`.
- Four baselines regenerated in `mcr.microsoft.com/playwright:v1.65.1-noble` (Node 22.23.5):
  `{project,personal}-calendar-{light,dark}-chromium-linux.png`. They now read "Archive s…",
  "Fix billing…" and so on.
- Board: T-026 done; T-030 done after #30 merged as `228ef96`.

## Verified
- `npm run typecheck` → exit 0.
- In the pinned image: `npx playwright test e2e/visual.spec.ts` → 2 passed after regeneration,
  and `npx playwright test e2e/accessibility.spec.ts` → 3 passed (both themes, both templates).
- The first `--update-snapshots` pass wrote nothing: the four baselines were still within the
  gate's pixel tolerance even though the text changed, so a passing run did not prove the
  baseline recorded the new state. Deleting those four files first forced Playwright to write
  actuals, and the regenerated files differ from the committed ones.

## Not verified
- A local Windows run: the concurrent `next dev` on :3400 still holds `.next`. CI's amd64
  acceptance job is the cross-architecture check for the regenerated (arm64-rendered) baselines.
- The tooltip is mouse-only, so a touch user sees the shortened label until the task opens.

## Next step
Merge after the five checks. Nothing on the board now depends on this treatment.

## Open questions
None.
