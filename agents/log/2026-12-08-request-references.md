# Every 500 gets a reference a tester can quote

- Date: 2026-12-08
- Agent: codebuff
- Task: T-058
- Branch: `agent/request-references`

## Goal

A 500 on the deployed tester link left nothing a tester could quote and nothing a maintainer could
grep: the API answered a generic sentence, and the only server trace was an unstructured
`console.error`. Add a reference to each failed request and one structured log line that carries it,
without adding a logging service.

## Changed

- `lib/log.ts` — new. `newRequestId()` mints `req_` + 8 hex characters; `logServerError(scope, error,
  fields)` writes one JSON line (timestamp, scope, reference, method, path, status, message, stack) to
  stderr and returns the reference; `runWithRequestId` / `currentRequestId` carry the reference
  through an `AsyncLocalStorage` so a deeper module logs the same one.
- `lib/api.ts` — `withApi(request, handler)` mints a reference per request, runs the handler inside
  that context, puts `x-request-id` on every error response, appends `Reference: req_…` to 5xx
  messages (and `requestId` to their body), and logs every 5xx through `logServerError` with the
  method, path and status. A 4xx keeps its exact envelope and is not logged.
- `app/api/**/route.ts` — every `withApi` call passes its `Request`; GET handlers renamed `_request`
  to `request`, and `app/api/metrics/route.ts` now declares one.
- `app/actions.ts` — the five unexpected-failure catches log through `logServerError` and append the
  returned reference to the form error, so a failed generate, rename, delete, sign-up or workspace
  create is traceable from the screen.
- `lib/ai/pipeline.ts` — the unexpected assistant failure uses the ambient reference instead of a
  bare `console.error`.
- `app/api/health/route.ts` — the database-unavailable line is structured (status 503).
- `app/error.tsx` — the copy no longer tells a tester to read the server log; it asks them to quote
  the reference, and Next's digest is labelled `Reference:`.
- `tests/server-log.test.ts` — pins the reference format and uniqueness, ambient inheritance, the
  500 envelope matching `x-request-id` and the log line, the unchanged 4xx envelope with no log, the
  deliberate-5xx case and the untouched success response.
- `README.md` — **Reporting a failure** section (where the line lives, how to grep it, retention).
- `ARCHITECTURE.md` — ADR-30 records stdout as the sink and the rejection of an APM, a database
  table and stack traces in responses.
- `AGENTS.md` — §5 lists `lib/log.ts`; §6 requires an unexpected failure to go through
  `logServerError`.
- `agents/tasks.md` — T-058 claimed/review; `agents/log/README.md` indexes this entry.

## Verified

- `npm run typecheck` → exit 0.
- `npm test` → 23 files, 136 tests passed (was 131 before `tests/server-log.test.ts`).
- `npm run build` → exit 0 (`next build`, all 21 routes collected).
- `npm run test:e2e` → 19 passed, 2 visual tests skipped (the baselines only render in the pinned
  linux/amd64 image), 2.5 min; includes acceptance, deep-link, security, accessibility, recovery,
  layout sharing and member names.
- Production server on `:3212` with `DATABASE_PATH` pointed at a directory (so SQLite cannot open):
  `GET /api/health` → `503` and a structured health line; `GET /api/metrics` with a valid device
  cookie → `500`, `x-request-id: req_f24b4442`, body
  `{"error":"Something went wrong on our side. Reference: req_f24b4442.","requestId":"req_f24b4442"}`,
  and one JSON log line with the same `requestId`, `method: GET`, `path: /api/metrics`,
  `status: 500`, the `SqliteError` message and its stack.
- `GET /api/metrics` without a cookie → `401` with an `x-request-id` header and the exact old
  envelope, so the 4xx contract did not move.

## Not verified

- The visual error screen was not photographed; the copy change is text only and the screen is not
  in the visual baselines.
- Log retention on Render is the host's setting and was not observed; only Docker's local stdout is
  verified below.

## Next step

Merge the pull request, then rebuild the `kanso` container from `main` so the public tester link
serves the reference-carrying build.

## Open questions

None.
