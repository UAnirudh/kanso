# Administration leaves a trail, not just a result

- Date: 2026-12-01
- Agent: codebuff
- Task: T-037
- Branch: `agent/audit-trail`

## Goal
The four actions that change shared data — renaming or deleting an application, changing a role,
removing a member — left no record in a workspace where every guest is an admin. Answer who
removed someone, and which application disappeared, without shipping logs that a cascade erases.

## Changed
- `migrations/0006_audit_events.sql` — append-only `audit_events` with the actor and target
  snapshots, a short detail and a timestamp. No foreign keys on purpose: the event must outlive
  the app it deletes and the member it removes.
- `lib/repo/audit.ts` — `recordAudit` (insert only) and `listAuditEvents` (newest first, bounded).
- `lib/services/generation.ts` — rename records old and new name; delete writes the event in the
  same transaction as the delete. A description-only edit is not a rename.
- `lib/services/members.ts` — audited `changeMemberRole` and `removeWorkspaceMember`, with the
  same admin check the routes used and the event in the change's transaction.
- `app/api/apps/[appId]/audit/route.ts` — admin-only feed; members and viewers get 403.
- Page and `WorkspaceClient` send the newest 20 events to admins; `MembersDialog` renders
  **Recent admin changes** with a description per action and a relative time, plus an empty state.
- `tests/audit-trail.test.ts` — rename with both names, no description-only event, role change
  and removal keeping the target's name, viewer refusal leaving an empty log, delete surviving
  the application, and the bounded newest-first read.
- `e2e/acceptance.spec.ts` — after the role change and the removal the dialog shows the events;
  a viewer's `GET …/audit` is 403.
- `ARCHITECTURE.md` — ADR-23; `README.md` — Administration history; board T-037.

## Verified
- `npx vitest run tests/audit-trail.test.ts` → 5/5, 359 ms.
- `npm test` → 12 files, 85/85 passed, 1.15 s.
- `npm run typecheck` → exit 0.
- `node scripts/migrate-check.mjs` → PASS: a database at `0005_record_trash` upgrades to
  `0006_audit_events.sql` with no foreign-key violations.

## Not verified
- Playwright locally: another `next dev` owns `.next`. The dialog assertions, the viewer 403 and
  the axe pass over the new section run in the pull request's `playwright acceptance` job.
- Visual baselines were not regenerated: the section lives inside the Members dialog, which is
  only open on interaction and is not part of the page-at-rest captures.

## Next step
Push `agent/audit-trail`, open the PR and watch the five contexts.

## Open questions
Retention, export and who may purge the log are policy decisions and are not implemented; reads
are bounded but the table grows. The trail covers shared-data administration only. Task and note
edits remain covered by the per-browser revision history.
