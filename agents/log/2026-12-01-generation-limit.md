# App generation gets a per-guest budget

- Date: 2026-12-01
- Agent: codebuff
- Task: T-033
- Branch: `agent/generation-limit`

## Goal
Cap the only unbounded write path: one guest cookie could create unlimited applications, each
seeding eight tasks, two notes and a full interface into the workspace every teammate shares.

## Changed
- `lib/services/generation.ts` — imports `consumeRateLimit` and, after the role check, spends
  `app-create:<userId>` at five creations per fifteen minutes before `selectTemplate` or any
  insert. The refusal is a 429, keyed by identity rather than network so a shared office does not
  exhaust one address's allowance.
- `tests/generation-limit.test.ts` — four cases: five allowed then a sixth refused with nothing
  written, a second identity keeping its own budget, recovery once sixteen minutes have passed,
  and a viewer's existing 403 spending no budget.
- `tests/model-path.test.ts` — clears `rate_limit_events` between cases. That file creates exactly
  five apps and would otherwise sit on the limit, so the reset keeps it robust.
- `ARCHITECTURE.md` — ADR-21; `README.md` — the budget and the test row.
- `agents/tasks.md` — T-033.

## Verified
- `npm run typecheck` → exit 0.
- `npx vitest run tests/generation-limit.test.ts` → 4/4 passed, 367 ms.
- `npm test` → 10 files, 76/76 passed, 1.02 s.

## Not verified
- The browser path (server action returning the 429 as a form error) was not driven locally:
  another `next dev` holds `.next`, so `test:e2e` cannot start on this machine. The pull request's
  `playwright acceptance` job runs the suite, but no e2e case creates six apps; the refusal is
  pinned at the service boundary.
- The message and status were not observed through the real form.

## Next step
Push `agent/generation-limit`, open the PR and wait for the five contexts.

## Open questions
None.
