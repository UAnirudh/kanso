# A guest's placeholder name no longer becomes the account's name

- Date: 2026-12-06
- Agent: codebuff
- Task: T-046
- Branch: `agent/identity-roster-names`

## Goal

Audit the tester-facing surface before beta. An independent audit of the running build found the
identity path — the first screen a tester meets — producing defects that make the product look broken:

1. Signing up from the browser's guest row kept its placeholder name, so an account was permanently
   called "Guest 9693" and the dashboard greeted them "Guest, here is what you can shape."
2. Sign-up prefilled the name field with that placeholder, inviting it into the account.
3. Signing out minted a new guest from the same device id, which regenerated the same name, so the
   roster showed two users both called "Guest 9693" with identical role controls.
4. The members dialog still said "There is no sign-in yet" while `/sign-in` issues real sessions, and
   `AGENTS.md`, `PRD.md` and `IMPLEMENTATION_PLAN.md` said the same.
5. The roster could not tell an account from a browser: no email, and every non-owner row captioned
   "Joined from another browser".

## Changed

- `lib/repo/guests.ts` — `isGuestName()` recognises a minted placeholder (including the `(2)` form);
  `uniqueGuestName()` keeps two browsers whose device ids share a prefix from getting one label.
- `lib/repo/accounts.ts` — claiming derives a name from the email local part when the person gave
  none or the row still carries a placeholder (`quiet.person@…` → "quiet person"); an explicit name
  still wins.
- `app/sign-in/page.tsx`, `components/account/AccountForms.tsx` — the name field is no longer
  prefilled with a guest placeholder. The "claims this browser's identity (Guest ABCD)" sentence
  stays: it is true and useful.
- `lib/repo/workspaces.ts`, `components/workspace/types.ts`, `components/workspace/dialogs.tsx` —
  the roster carries `email`, so a row reads "Signed in as name@example.com" or "Guest browser, no
  account"; the stale "no sign-in" paragraph is rewritten.
- `app/dashboard/page.tsx` — the greeting capitalises the first letter, so an email-derived name
  reads "Audit, here is what you can shape." rather than "audit, …".
- `scripts/migrate.mjs` — `--until=0004` used `startsWith` and silently matched only the first of the
  two `0004_*` files; an ambiguous prefix is now an error that names the candidates, and a full stem
  keeps working (that is what `scripts/migrate-check.mjs` passes).
- `tests/accounts.test.ts` — three tests: placeholder replaced on claim, sign-out leaves the roster
  with unique names, roster distinguishes an account from a browser. A fourth pins the shared-prefix
  disambiguation.
- Docs moved with the code: `AGENTS.md` (identity line), `PRD.md` (share bullet, in-scope bullet),
  `IMPLEMENTATION_PLAN.md` (Phase 4 identity item), and the `e2e/acceptance.spec.ts` header comment.

## Verified

- `npm run typecheck` → clean.
- `npm test` → 18 files, 117 tests passed.
- `npm run test:e2e` → 17 passed, 2 skipped (the visual suite, skipped as configured without
  `--update-snapshots`).
- `node scripts/migrate-check.mjs` → `PASS: a database at 0005_record_trash upgrades to
  0006_audit_events.sql with no foreign-key violations.`
- `docker build -t kanso .` → exit 0; container `kanso` healthy on `127.0.0.1:3211`.
- Browser, through the tunnel at `https://announce-effective-routines-terrorist.trycloudflare.com`:
  signed up with the name field empty → greeting "Audit, here is what you can shape.", header chip
  "audit roster", "Signed in as audit.roster@example.com"; generated one app (a sprint board) and
  opened **Members**, which listed "audit roster — Signed in as audit.roster@example.com",
  "Guest 9693 — Guest browser, no account", "Guest A630 — Guest browser, no account", with the
  rewritten copy underneath. That is defects 1–4 gone and 5 fixed in the place an admin reads it.
- Tester baseline re-established and checked: `users 2` (the system owner and the seeded guest
  `Guest A630`), `workspaces 1`, `workspace_members 2`, every app table `0`, `sessions 0`,
  `PRAGMA foreign_key_check` empty; `/dashboard` answers "No applications yet" both on
  `127.0.0.1:3211` and through the tunnel.

## Not verified

- The live Groq path (no `GROQ_API_KEY` in this environment); every assistant step used the labelled
  local planner.
- No screenshots; the checks above are HTTP, the accessibility tree and `preview_evaluate` reads.
- The e2e run's two skipped visual tests were not re-baselined, because nothing in this change moves
  layout.

## Gotcha worth keeping

Re-creating the container as `docker run … -e DATABASE_PATH=/var/data/kanso.db` **from Git Bash**
rewrote the value to `C:/Users/…/git/var/data/kanso.db` (AGENTS.md §8), so the server created a DB
inside the container layer while every script read the volume — two databases, and pages showing apps
that `apps` did not contain. The image already sets `DATABASE_PATH=/var/data/kanso.db`; do not pass
it again, and check `docker exec kanso printenv DATABASE_PATH` after any re-create.

## Next step

Merge after the five required contexts are green. The tester link to send is the tunnel host above;
it changes on every `cloudflared` restart (see `agents/log/2026-12-04-beta-prep.md`).
