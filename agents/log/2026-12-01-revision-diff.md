# Version history explains itself

- Date: 2026-12-01
- Agent: codebuff
- Task: T-039
- Branch: `agent/revision-diff`

## Goal
The drawer listed a version's label and time but not what it changed, so choosing one to
restore was guesswork. Revisions already store full snapshots, and the proposal diff helper
already exists; this connects them.

## Changed
- `lib/interface/service.ts` — `interfaceHistory` now computes, for each revision, a delta from
  the revision before it (newest first) with `diffDocuments`. The oldest entry has no previous
  document and no changes. Stored snapshots are normalized before comparing: generated
  interfaces are normalized on read, so a pre-normalization `init` revision would otherwise
  report a theme edit as several components moving.
- `components/workspace/types.ts` — `RevisionView.changes`.
- `components/workspace/HistoryDrawer.tsx` — each row with changes has a native `<details>`
  disclosure, "N changes", listing up to six entries with a +/−/~ marker and the page; the
  remainder is counted. Restore stays in the row.
- `tests/revision-diff.test.ts` — pins that the theme entry contains only the theme change, the
  calendar entry only the calendar, the starting point none, and a restore reports removing the
  component the restored version predates.
- `e2e/acceptance.spec.ts` — opening the drawer exposes a disclosure and its named list before
  the restore step.
- `README.md` — the version list explanation; board T-039.

## Verified
- `npx vitest run tests/revision-diff.test.ts` → 2/2, 241 ms.
- `npm test` → 16 files, 99/99 passed.
- `npm run typecheck` → exit 0.

## Not verified
- Playwright locally: another `next dev` owns `.next`. The disclosure assertion, the axe pass
  over the version drawer and the unchanged visual baselines run in the pull request's
  `playwright acceptance` job.
- Deltas are textual; the canvas preview remains the pixel-level check. At most six entries are
  shown per version with a count for the rest.

## Next step
Push `agent/revision-diff`, open the PR and watch the five contexts.

## Open questions
Old revisions are still stored unnormalized; only the comparison normalizes them. Rewriting
historical snapshots would be a migration, not a read-time fix.
