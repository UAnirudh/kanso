# The workspace assistant gets the shared provider wording, and the pixel gate becomes refreshable

- Date: 2026-12-07
- Agent: Buffy (Codebuff)
- Task: T-050
- Branch: `agent/workspace-provider-wording`

## Goal

The audit of the tester build found the workspace assistant still telling people "Local planner · no
API key" — the only place a beta tester meets an environment variable — after T-049 moved the
dashboard, metrics and sign-in onto `providerLabel` and deliberately left the panel out, because its
header is inside the frames `e2e/visual.spec.ts` photographs. The baselines can only be rendered by
the pinned linux/amd64 Playwright image and this machine is arm64, so there was no way to land the
copy change honestly. This session fixes the copy and removes the blocker.

## Changed

- `components/workspace/AiPanel.tsx` — the header subtitle and the proposal footer (provider, model,
  latency) read `providerLabel` instead of phrasing the provider again; `modelLabel` and the
  `local planner` / `no API key` strings are gone.
- `.github/workflows/visual-baselines.yml` — new, non-required workflow: `pull_request: [labeled]`,
  job runs only for the `refresh-baselines` label, executes
  `npx playwright test e2e/visual.spec.ts --update-snapshots` inside
  `mcr.microsoft.com/playwright:v1.65.1-noble`, and uploads `e2e/visual.spec.ts-snapshots` as the
  `visual-baselines` artifact. It writes and never compares; `playwright acceptance` stays the gate.
- `tests/provider-wording.test.ts` — a third case fails if `AiPanel.tsx` stops calling
  `providerLabel` or reintroduces `Local planner`, `local planner` or `no API key`.
- `e2e/visual.spec.ts`, `AGENTS.md` §7 — record the label/artifact path next to the existing
  "regenerate inside the image" instruction.
- `agents/tasks.md` — T-050 added; the parked backlog bullet about the panel copy is removed.

## Verified

- `npm run typecheck` → exit 0.
- `npm test` → 21 files, 126 tests passed (the new provider-wording case included).
- `Refresh visual baselines` run [47773949699](https://github.com/UAnirudh/kanso/actions/runs/47773949699)
  → completed, success, inside the pinned image; artifact `visual-baselines`
  (id 16039389240, 1,884,605 bytes) held all 14 snapshots with the new pixels.
- Those 14 baselines are committed on the branch; the re-rendered
  `project-board-light-chromium-linux.png` was opened and shows `Interface assistant` /
  `Plan engine` in the panel header.
- The pull request's five required contexts are the gate for the new pixels; they are reported on
  the pull request, not re-run here.

## Not verified

- The visual comparison was not run on this host: the spec skips off linux by design, and the
  baseline is a picture of the image's font rasterizer. `playwright acceptance` in CI is the only
  place the new pixels are compared.
- `npm run test:e2e` was not run locally for the same reason it skips: the change is copy inside a
  client component, covered by the visual and axe suites in CI.

## Next step

Label the pull request `refresh-baselines` whenever a UI change moves pixels; commit the downloaded
`visual-baselines` artifact, and let `playwright acceptance` prove it.

## Open questions

None.
