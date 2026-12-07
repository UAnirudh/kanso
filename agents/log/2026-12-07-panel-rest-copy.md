# The assistant panel's last developer strings

2026-12-07 · `agent/schema-copy` · T-054

## Why

T-049 moved the dashboard, metrics and sign-in onto `providerLabel`; #61 moved the panel header and
the proposal footer. Two strings a tester reads at rest were left, both inside the 14 visual
baselines: the panel's empty state ("validated against the component schema") and the canvas footer
("Validated schema · revisioned"). "Schema" is our word for a JSON contract; a tester has no schema.

## Changed

| Where | Was | Now |
| --- | --- | --- |
| `components/workspace/AiPanel.tsx` empty state | "Every proposal is validated against the component schema and previewed before it touches your interface." | "Every proposal is previewed before it touches your interface, and you can undo it or restore any earlier version." |
| `components/workspace/WorkspaceClient.tsx` canvas footer | "Validated schema · revisioned" | "Checked before saving · versioned" |

`tests/provider-wording.test.ts` (the panel case #61 added) now also forbids "component schema".

## Baselines

Both strings are photographed at 1440 px, so this change makes `playwright acceptance` red until the
snapshots move. #61 added `.github/workflows/visual-baselines.yml`, which re-renders them inside
`mcr.microsoft.com/playwright:v1.65.1-noble` when the pull request is labelled `refresh-baselines`
and uploads the folder; the new PNGs come from that artifact rather than from this host (its Docker
reports `aarch64`), and land in the same pull request.

## Verified

- `npm run typecheck` — 0.
- `npm test` — 131 tests, including the panel-wording case.
- Snapshots: see the pull request — refreshed artefact committed before the green run.

## Next

Nothing open on tester-facing copy after this. The remaining known gap in the beta path is a stable
public URL (T-002, needs the human's Render or a named tunnel).
