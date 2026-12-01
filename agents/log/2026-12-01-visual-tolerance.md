# Visual gate: an absolute pixel budget, and a pinned guest

- Date: 2026-12-01
- Agent: codebuff
- Task: T-032
- Branch: `agent/visual-tolerance`

## Goal
Make the screenshot gate fail on a text change like T-026's calendar ellipsis, which the 0.2 %
ratio let through, and find out what the budget was really absorbing.

## Changed
- `playwright.config.ts` — `maxDiffPixelRatio: 0.002` becomes `maxDiffPixels: 32`. On a
  1440 × 900 page the ratio allowed 2,592 pixels, more than the whole ellipsis change.
- `e2e/visual.spec.ts` — a fixed `kanso_device` cookie before generating, so the guest name in
  the activity feed is the same every run. The random name, not font rasterization, was the drift
  the ratio existed to absorb; the mask cannot cover it because the mask follows the name's width.
- `e2e/visual.spec.ts-snapshots/personal-calendar-{light,dark}-chromium-linux.png` — regenerated
  in the pinned image; the five feed rows now read "Guest 0000". The other twelve baselines are
  byte-identical.
- `ARCHITECTURE.md` — ADR-19; `README.md` — the budget and the pinned guest; board T-031.

## Measured (Playwright's own comparator, `maxDiffPixels: 0`)
- Ellipsis delta, old vs new baselines: `project-calendar-light` 277, `project-calendar-dark` 244,
  `personal-calendar-light` 2,234, `personal-calendar-dark` 2,139. The old budget was 2,592.
- Drift probe against the committed baselines: the project template passed, `personal-calendar-light`
  differed by 2,191 pixels, every one of them in the activity feed (`Guest 12A3 …`).
- After pinning the guest, the whole suite at `maxDiffPixels: 0` → 2 passed, 14 captures,
  zero differing pixels.
- Catch probe: pre-ellipsis project baselines at the final budget →
  `277 pixels (ratio 0.01 of all image pixels) are different`, 1 failed. Current baselines at 32
  → 2 passed.

## Verified
- `npm run typecheck` → exit 0.
- Inside `mcr.microsoft.com/playwright:v1.65.1-noble` with Node 22.23.5 (image default is Node 26):
  the three runs above, plus a `--update-snapshots` pass that rewrote only the two personal
  calendar baselines.
- PR #34 merged as `4dbf032`; the push run on `main` is 8/8 green, and its remote branch is gone.

## Not verified
- amd64: the baselines are arm64-rendered on this machine, so the pull request's
  `playwright acceptance` job is the cross-architecture check. If it fails between 32 and 244,
  raise the budget only to that number plus headroom and record it here.
- The unchanged blind spots: hover and focus states, dialogs, the assistant preview, phone widths.

## Next step
Merge once the five checks are green, then delete `agent/visual-tolerance`.

## Open questions
None.
