# A delete is a tombstone, with a restore path

- Date: 2026-12-01
- Agent: codebuff
- Task: T-034
- Branch: `agent/record-trash`

## Goal
Stop a misclick in the shared workspace from destroying the only copy of a task or note, without
offering a snapshot that also rewinds everyone else's work.

## Changed
- `migrations/0005_record_trash.sql` — `app_records.deleted_at`, `deleted_by` (nullable, so a
  removed account cannot orphan a tombstone) and an `(app_id, deleted_at)` index.
- `lib/repo/records.ts` — `deleteRecord` becomes an update that stamps the deleter and time;
  `restoreRecord` clears both and returns the row; `listDeletedRecords` joins the deleter's name;
  the task/note lists, `getRecord` and the activity feed filter `deleted_at IS NULL`.
- `lib/repo/apps.ts` — the dashboard's task/open subqueries exclude tombstones, so counts do not
  count items nobody can see.
- `app/api/apps/[appId]/records/[recordId]/restore/route.ts` — POST with same-origin, identity and
  edit-role checks, sharing the repo's app-scoped update.
- `app/apps/[appId]/page.tsx`, `components/workspace/WorkspaceClient.tsx`,
  `components/workspace/HistoryDrawer.tsx` — the drawer's Recently deleted section for editors,
  with a restore action per row and an empty state; the page only sends the trash to editors.
- `e2e/acceptance.spec.ts` — the lifecycle test deletes a note, restores it from the drawer and
  sees it return; the role test asserts a viewer gets 403 from restore before any lookup.
- `ARCHITECTURE.md` — ADR-22; `README.md` — a Recovery section.
- `agents/tasks.md` — T-034.

## Verified
- `npm run typecheck` → exit 0.
- `npx vitest run tests/record-trash.test.ts` → 4/4, 300 ms: filters and counts, restore with
  content/position, second-delete and live-restore refusals, notes.
- `npm test` → 11 files, 80/80 passed, 1.03 s.
- `node scripts/migrate-check.mjs` → PASS: a database at `0004_ai_requests_created_at` upgrades to
  `0005_record_trash.sql` with no foreign-key violations.
- `git diff --check` → clean; CRLF preserved in `ARCHITECTURE.md`, `README.md`, `agents/`.

## Not verified
- Playwright locally: another `next dev` holds `.next`, so `test:e2e` cannot start here. The new
  restore flow, the viewer 403 and the axe pass over the populated drawer state run in the pull
  request's `playwright acceptance` job.
- The visual baselines were not regenerated: the drawer only exists while open and no page-at-rest
  markup changed. The PR's visual captures verify that claim.

## Next step
Push `agent/record-trash`, open the PR and watch the five contexts.

## Open questions
Trash retention is deliberately undefined: how long tombstones stay restorable, and who may empty
them, is a product decision. Deleting an application remains a cascade and is not covered here.
