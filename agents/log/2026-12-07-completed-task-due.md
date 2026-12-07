# A completed task stops shouting "overdue"

- Date: 2026-12-07
- Agent: Buffy (Codebuff)
- Task: T-052
- Branch: `agent/completed-task-due-date`

## Goal

An audit of the tester build found the board contradicting itself: a card in **Done** read
`6d overdue` in red on a struck-through title, while the summary above counted only open tasks as
overdue (`lib/analytics.ts` → `isOverdue` has always skipped `done`). The due label was formatted
the same way on every surface, with no idea what status it belonged to.

## Changed

- `lib/format.ts` — `dueMetaForTask(task)` keeps `dueMeta` for anything not done and gives a
  completed task its plain date (`formatDate`) with the neutral `later` tone; a completed task with
  no date stays `none`. The comment records why the two answers existed.
- `components/workspace/render/task-views.tsx` — the board card pill, the list row label and the
  table's Due cell use it. The table still prints `—` when there is no date.
- `tests/due-labels.test.ts` — new: an open task six days late still reads `6d overdue`; the same
  date on a done task reads its plain date and never matches `/overdue/i`; a done task without a
  date is `none`.

## Verified

- `npm run typecheck` → exit 0.
- `npx vitest run tests/due-labels.test.ts tests/docs.test.ts` → 8 passed (3 new + 5 board guards).
- `Refresh visual baselines` run
  [47774917498](https://github.com/UAnirudh/kanso/actions/runs/47774917498) → completed, success, in
  `mcr.microsoft.com/playwright:v1.65.1-noble`; artifact `visual-baselines` (id 16040231834,
  1,875,815 bytes).
- Eight snapshots changed and are committed: project overview/board/analytics and personal
  progress, both themes. `project-board-light-chromium-linux.png` was opened: the Done column now
  reads `Jun 9` and `Jun 4` in neutral text, while an open card still reads `2d overdue` in red.
- The pull request's five required contexts are the gate for those pixels; they are reported on
  pull request #64, not re-run here.

## Not verified

- The visual comparison and the full e2e suite were not run on this host: the visual spec is
  linux-only by design. `playwright acceptance` in CI compares the new baselines.
- No unit test exercises the React rendering directly (the repo has no component-test harness); the
  helper is unit-tested and the board is proven by the refreshed screenshot and the gate.

## Next step

If a due date should mean something different for a done task (for example "Done late"), decide the
wording before adding it; today it is deliberately just the date.

## Open questions

None.
