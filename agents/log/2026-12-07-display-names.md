# A member's name is their own label, not a device id

- Date: 2026-12-07
- Agent: codebuff
- Task: T-047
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
  error line, marks the reader's own row `You`, and drops the stale "there is no sign-in yet" copy.
- `components/workspace/WorkspaceClient.tsx` — holds the name so the sidebar updates immediately,
  `PATCH /api/me` on save, toast, `router.refresh()`.
- `tests/profile-name.test.ts`, `e2e/member-name.spec.ts` — unit and browser coverage.
- `ARCHITECTURE.md` — ADR-29 and a request-flow line; `README.md`, `IMPLEMENTATION_PLAN.md` and
  AGENTS.md invariant 5 document the change; this log and the board row.

## Verified

- `npm run typecheck` → exit 0.
- `npm test` → 119 passed in 20 files, including the three new cases in `tests/profile-name.test.ts`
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

## Not verified

- The live Groq path is untouched and still unverified here (no `GROQ_API_KEY`).
- No screenshot of the dialog; the layout was judged from the failure screenshot and the axe pass,
  not by eye at desktop and phone widths.

## Next step

Review, then merge once the five required contexts report on the pull request.

## Open questions

None.
