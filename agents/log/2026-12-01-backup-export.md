# Recovery: a verified snapshot, a documented restore, and a JSON export

- Date: 2026-12-01
- Agent: Codebuff (Buffy)
- Task: T-009
- Branch: `agent/backup-export` (pull request)

## Goal

The app had two ways to lose data permanently: the Render disk is documented as "not a backup"
(nothing snapshots it), and a record is hard-deleted with no trash anywhere. There was also no way to
get anything out in a readable form. This session adds a snapshot script that proves its own copy,
the documented restore procedure, and a per-app JSON export.

## Changed

- `scripts/backup.mjs` — new. Copies the live database with `VACUUM INTO` (consistent while the
  server is writing, unlike a file copy of a WAL database), then reopens the copy read-only and
  requires `integrity_check` = `ok`, an empty `foreign_key_check`, and readable row counts for users,
  apps, records and interfaces. Any failure exits 1 with the reason; a missing source database is a
  refusal, not an empty snapshot. Destination defaults to `backups/` (`node scripts/backup.mjs [dir]`),
  and the timestamp is UTC without colons so the name is legal on Windows.
- `lib/services/export.ts` — new. `buildAppExport({ appId, userId })` returns `kanso.export.v1`: the
  app, its pages, every task and note, the caller's **own** interface document, the generated base,
  and revision summaries. Authorization is `requireAppAccess` inside the service, so a second caller
  cannot skip it, and a teammate's layout is never included (invariant 7).
- `app/api/apps/[appId]/export/route.ts` — new `GET`, `withApi` + `requireApiGuest` + the service,
  `cache-control: no-store`, and `content-disposition: attachment; filename="kanso-<slug>.json"`.
  A read, so no `assertSameOrigin`.
- `tests/export.test.ts` — four cases: the payload's contents, a teammate getting their own empty
  history rather than the owner's revisions, a viewer exporting read-only and an outsider 403 /
  unknown app 404, and the download filename.
- `tests/backup.test.ts` — runs the script as an operator would (child process, real database), opens
  the snapshot and reads a row back; asserts the missing-source refusal writes no file.
- `e2e/acceptance.spec.ts` — an anonymous export is `401`; a demoted viewer's export is `200` with the
  attachment header, `format: "kanso.export.v1"`, `role: "viewer"` and a non-empty interface.
- `README.md` — backup command in the scripts table; a "Backup, restore and export" section with the
  restore steps (stop the server, verify, keep the old file, drop stale `-wal`/`-shm`); the data note
  and the limitations bullet now say what exists instead of "no managed backups yet".
- `ARCHITECTURE.md` — ADR-23: why `VACUUM INTO` rather than a copy, why the copy is verified by
  reopening it, why export authorization lives in the service, and what neither mechanism does.
- `AGENTS.md` §3/§5 — the backup command and `lib/services/export.ts`.
- `.gitignore` — `backups`.
- `README.md` — also corrected the stale "404 screen with HTTP 200" limitation, which T-035 made
  false: the access boundary now returns a real `404`, with the missing-app copy still rendered from
  the payload (T-036).

## Verified

- `node scripts/backup.mjs` against a freshly migrated `.data/kanso.db`: exit 0,
  `kanso-20261201T025245Z.db`, 192 KB, "Verified: integrity ok, no foreign key violations,
  5 migration(s), 1 user(s), 0 app(s), 0 record(s), 0 interface(s)."
- `DATABASE_PATH=<absent> node scripts/backup.mjs <dir>`: exit 1, "No database at … Nothing to back
  up.", and no file written.
- `npm run typecheck` exit 0 · `npm test` **82/82** (12 files), including the six new cases.
- `npm run test:e2e` — see the result in the pull request; the acceptance spec now covers the route
  through Next, with and without the identity cookie.
- CI: the five required contexts on the pull request.

## Not verified

- No restore was performed against a real deployment: the procedure is documented and its pieces
  (verify, replace, restart) are the ones the script and the app already exercise, but it was not run
  end to end on Render. Nothing schedules the snapshot either; that is the operator's cron or deploy
  step.
- No import path: an export is not re-importable, and restoring loses rows written after the snapshot.
- The export of an app with a very large record set was not measured; the payload is unpaginated JSON.

## Next step

Decide where the snapshot goes off-host (Render disk snapshots, a cron on the host, or a bucket), then
schedule `node scripts/backup.mjs` there — the script is the only piece that is missing today.

## Open questions

None.
