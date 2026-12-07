# A member's name is their own label, not a device id

- Date: 2026-12-07
- Agent: codebuff
- Task: T-048 (claimed as T-047; renumbered when #56 took that id)
- Branch: `agent/display-names`

## Goal

A shared workspace identified people by a generated device id (`Guest 9F3C`) that nobody could
change, so the roster, the activity feed, the audit sentences and the layout picker shipped as T-046
(`Started from Guest 2A7B's layout`) read as machines. Let a member choose their own display name,
without turning a label into an authorization input.

## Changed

- `lib/repo/guests.ts` — `updateUserName(userId, name)` updates `users.name` for one row, with
  `is_system = 0` in the `WHERE`, so the shared workspace's owner row cannot be renamed by id.
- `lib/services/profile.ts` — `normalizeDisplayName` turns control characters into spaces, collapses
  whitespace, trims and caps at 40 characters, refusing a blank name with 400; `renameViewer` takes
  only the caller's id (resolved from the cookie by the route, never from the body).
- `app/api/me/route.ts` — `PATCH /api/me { name }` through `withApi`, `assertSameOrigin`,
  `requireApiGuest` and `readJson` (invariant 6). No app or user id in the path.
- `components/workspace/dialogs.tsx` — the Members dialog gains a `Your name` field with its own
  error line, marks the reader's own row `You`, and caps a long roster at `max-h-[38vh]` so the
  field stays reachable.
- `components/workspace/WorkspaceClient.tsx` — holds the name so the sidebar updates immediately,
  `PATCH /api/me` on save, toast, `router.refresh()`.
- `tests/profile-name.test.ts`, `e2e/member-name.spec.ts` — unit and browser coverage.
- `ARCHITECTURE.md` — ADR-29 and a request-flow line; `README.md`, `IMPLEMENTATION_PLAN.md` and
  AGENTS.md invariant 5 document the change; this log and the board row.

## Verified

- `npm run typecheck` → exit 0.
- `npm test` → 123 passed in 20 files after merging `main` (119 on this branch plus the four
  identity cases #56 landed), including the three new cases in `tests/profile-name.test.ts`
  (label replaced and persisted, blank and 41-character names refused with the old name kept,
  whitespace collapsed, the other member's row untouched, duplicate labels allowed, the system
  owner row refused with 404) and `tests/docs.test.ts` with ADR-29 and the T-047 row.
- `npm run build` → exit 0; `/api/me` appears in the route table (165 B).
- `npm run test:e2e` → 19 passed, 2 skipped (the two visual baselines skip outside the pinned
  Playwright image), including `e2e/member-name.spec.ts` (7.7 s) and the members-dialog axe pass in
  `e2e/accessibility-states.spec.ts`.
- **Gate proof:** with the `updateUserName` call commented out in `lib/services/profile.ts`,
  `npx playwright test e2e/member-name.spec.ts` failed at the second browser —
  `expect(dialogB.getByText("Ari Chen")).toBeVisible()` found no element, exit 1 — because the
  client echoes the response but the row was never written. Restored and re-ran green; this is why
  the spec reads the name from a second identity rather than only the first browser's sidebar.
- **Found while verifying:** the shared e2e workspace holds dozens of guests, and the roster grew
  the dialog past the viewport; the modal's flex centering then put the new name field where no
  scroll could reach it (Playwright: "element is outside of the viewport", 2-minute click). The
  roster now scrolls in its own `max-h-[38vh]` box, so the dialog's controls stay reachable at any
  member count.

## Merged main, and what #56 had already done

`main` moved twice while this branch was open. #56 (`agent/identity-roster-names`) took the task id
T-047 and fixed the neighbouring half of the same surface: claiming a guest no longer keeps its
placeholder name (it derives one from the email local part), a signed-out browser gets a unique guest
label, the roster shows `Signed in as <email>` or `Guest browser, no account`, and the stale "there is
no sign-in yet" copy is gone. It did not add a way to change a name, so this branch keeps that scope
and renumbers to T-048; the follow-up row about the stale copy was dropped because #56 fixed it.

`origin/main` was merged in (never rebased). The only conflicts were the handoff index (kept both
rows) and the members-dialog copy (kept #56's account-aware paragraph); `lib/repo/guests.ts`
auto-merged with both `isGuestName`/`uniqueGuestName` and `updateUserName`. The ladder was then
re-run on the merged tree: `npm run typecheck` 0, `npm test` 123, `npm run build` 0,
`npm run test:e2e` 19 passed and 2 skipped.

## Not verified

- The live Groq path is untouched and still unverified here (no `GROQ_API_KEY`).
- No screenshot of the dialog; the layout was judged from the failure screenshot and the axe pass,
  not by eye at desktop and phone widths.

## Next step

Review, then merge once the five required contexts report on the pull request.

## Open questions

None.
