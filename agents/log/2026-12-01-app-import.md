# An export can be restored, not just downloaded

- Date: 2026-12-01
- Agent: codebuff
- Task: T-041
- Branch: `agent/app-import`

## Goal
ADR-24 shipped `kanso.export.v1` and recorded the hole in the same paragraph: nothing imported it,
so recovering an application from its export meant stopping the server and putting a database file
back. The format had a writer and no reader.

## Changed
- `lib/services/import.ts` — new. `importAppExport({ userId, workspaceId?, payload })` validates the
  file with Zod (format literal, 1–6 page keys from a lowercase vocabulary, 500 records, task
  status/priority/date vocabularies, lengths), refuses a viewer before parsing, then creates a new
  application. Both interface documents are rebuilt field by field and passed through
  `normalizeDocument`, because `normalizeDocument` expects a document shape and would throw on a
  string where `pages` should be: a hand-edited file must be repaired, not cast. The base document
  is restored alongside the personal one, otherwise the next member to open the app would fork the
  default layout instead of the exported arrangement. Records get new ids, the importer as
  `created_by`, and `assignee_id = NULL` — the exporting guest ids are foreign keys to nobody here.
- `app/api/apps/import/route.ts` — new. `POST` under `assertSameOrigin` + `requireApiGuest` +
  `readJson`, answering `201` with the new id, page keys, record count and repair warnings. The body
  is `{"payload": <the exported file>}`, so the download is reusable byte for byte.
- `lib/services/generation.ts` — `assertCanCreateApplication` is exported and its comment records
  why: import inserts an application too, and a second path into the shared workspace that skipped
  the budget would defeat T-033.
- `tests/import.test.ts` — new, 7 cases: the round trip (pages, records, positions, due dates, new
  ids, importer as author, cleared assignees), the interface and base documents plus a single `init`
  revision, the shared budget refusing the sixth create before writing, the 403/404/400 refusals
  (viewer, outsider, wrong format, duplicate page keys, 501 records, a 200-character title), the
  chosen workspace, a dropped unknown component in a tampered document, and the icon/page-key
  vocabulary.
- `e2e/acceptance.spec.ts` — the role-boundary spec now posts the export back: a viewer gets `403`,
  the admin gets `201`, and the restored app is a different application with the same record count.
- `README.md` — "Restoring an application from an export" with the `jq` + `curl` example and what
  the file does and does not carry.
- `components/dashboard/Forms.tsx` — `RestoreExport` (a labelled file input that posts the download
  and pushes to the new app, with its error in the row) and an Export link on every application
  card, returned for viewers too: they cannot import, but their own read-only view is exportable.
- `app/dashboard/page.tsx` — renders the control beside *Your applications* only when a workspace
  the viewer belongs to allows edits.
- `e2e/recovery.spec.ts` — new: generate, download through the card's Export link, upload the same
  file through Restore from file, land on a different application that renders the board and the
  seeded task; and a non-JSON file is refused by the client without a request.
- `e2e/acceptance.spec.ts` — its renamed-application link locator is anchored (^), because the
  card's Export link is the second link whose name contains the app name.
- `ARCHITECTURE.md` — ADR-26 records why a restore creates rather than merges, why the file is
  untrusted, and why import spends the generation budget. ADR-24 is left untouched; its "there is
  no import" sentence is now history rather than a current claim. The insertion also split the
  missing newline between ADR-24's last line and `## 10. Request flows`, which was one line in the
  file. Written as ADR-25; renumbered to ADR-26 when PR #46 took 25 for the missing-app 404.
- `AGENTS.md` §5 — the new service in the file map. `agents/tasks.md` — T-040.
- `agents/log/README.md` — index row.

## Verified
- `npx vitest run tests/import.test.ts` → 7/7, 411 ms.
- `npm test` → 17 files, 106/106 passed.
- `npm run typecheck` → exit 0.
- Not run locally: `npm run build`.

## Not verified
- Playwright locally: the human's `next dev` owns `.next`, so the acceptance additions (viewer 403,
  admin 201, different app id) run in the pull request's `playwright acceptance` job.
- No HTTP call was made against a running server; the service is covered by unit tests and the route
  by typecheck plus the e2e spec in CI.
- The dashboard surface was not looked at in a browser on this machine; `e2e/recovery.spec.ts`
  drives the download, the upload and the restored application in CI, and the `/dashboard` axe scan
  covers the control's accessible name.

## Next action
Merge the pull request. Next candidates: a retention window for the trash (ADR-22 left it open on
purpose) and optimistic concurrency on task edits, which are last-write-wins today.
