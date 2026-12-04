# The tester guide, walked end to end against a public URL

- Date: 2026-12-04
- Agent: codebuff
- Task: T-045
- Branch: `agent/deep-link-identity-next`

## Goal

Run the ten-minute pass in `Kanso — tester guide (v0.1)` myself, through a Cloudflare quick tunnel
in front of the `kanso:test` image, and fix anything that breaks before the guide goes to testers.

## Changed

- `lib/identity.ts` — new `safeNextPath()` and an optional `nextPath` on `requireGuest()`. The guard
  used to send a cookieless browser to `/api/device` with no way back, and the mint always answered
  `/dashboard`; a shared `/apps/<id>` link opened in a private window therefore landed on the
  dashboard (the guide's own step 6 asks testers to do exactly that). Only a same-origin path is
  honoured: `https://…`, `//host`, `/\host` and control characters fall back to the dashboard, so
  `next` cannot become an open redirect.
- `app/api/device/route.ts` — reads `next`, returns it through `safeNextPath()`, still a relative
  `Location`.
- `app/apps/[appId]/page.tsx` — passes `/apps/<id>` to `requireGuest()`.
- `tests/identity.test.ts` — two cases: a same-origin path survives, every off-origin shape falls
  back to `/dashboard`.
- `e2e/deep-link.spec.ts` — a browser context with no cookie keeps the application it was linked to.
- `ARCHITECTURE.md` — ADR-9 describes the `next` return path.

## Verified

- Walkthrough, in the browser, against `https://achieving-hawaii-fares-imported.trycloudflare.com`:
  - Step 1: base URL → 307 to `/api/device` → guest dashboard, greeting, "No applications yet",
    "Local planner (no API key)" in the header and in the assistant card.
  - Step 2: "a project workspace for a small design team" → `/apps/app_3fab713fb3bc4852aebe`, four
    pages (Overview, Board, Calendar, Analytics), 8 tasks, 2 notes, 1 version.
  - Step 3: new task → `POST …/records` 201, 9 of 9; "Mark done" → `PATCH …/records/rec_…` 200,
    DONE 2 → 3; note → `POST …/records` 201; reload kept all three (9 of 9 tasks, DONE 3, note
    present).
  - Step 4: the guide's sentence → `POST …/ai` 200, preview "Dark theme, add progress chart, move a
    component left", "nothing has changed yet", planner labelled, 4 ms.
  - Step 5: Apply → toast "Applied to your interface", `data-theme="dark"`, chart added, 2 versions;
    Version history → "Undo last change" → toast "Last change undone", back to light; Restore of
    "Generated from your description" → "Previous version restored", 4 versions, no reload.
  - Step 6: a second, cookieless browser saw the same 9 tasks and the note with its own 1-version
    interface. Before the fix it was bounced to `/dashboard` on the first load; after it, it stays on
    `/apps/app_3fab713fb3bc4852aebe`.
  - Step 7: `GET /api/apps/<id>/export` → 200, `kanso.export.v1`, `attachment; filename="kanso-project-workspace.json"`,
    11 229 bytes; restoring that file through the dashboard's own control (file input → the
    component's `change` handler) opened `/apps/app_b459d58850074cbab85f` with 9 tasks, the note and
    a fresh 1-version interface.
  - Step 8: 390 × 844 — `innerWidth` 390, `scrollWidth` 390 (no page-level horizontal overflow), the
    nav collapses to the "Open navigation" sheet, the board is its own scroller (`scrollWidth` 686 in
    304 px), the assistant is not rendered.
- `npm run typecheck` → exit 0.
- `npm test` → 113 passed in 18 files (identity 7).
- `npx playwright test e2e/deep-link.spec.ts` → 5 passed (27.8 s) on the host Chromium 1255, the new
  case "a browser without a cookie keeps the application it was linked to" green in 4.0 s.
- `docker build -t kanso:test .` → exit 0, container recreated, `/api/health` 200 after 3 s.
- `curl '/apps/app_3fab713fb3bc4852aebe'` (no cookie) → 307 to `/api/device?next=%2Fapps%2Fapp_3fab713fb3bc4852aebe`;
  `?next=//evil.example/x` → `/dashboard`; `?next=https://evil.example/x` → `/dashboard`;
  `?next=/apps/app_…` → that app.

## Not verified

- The rest of the Playwright suite (`npm run test:e2e`) was not run; only `e2e/deep-link.spec.ts`
  was, against the web server the config starts on `:3100` with its own `e2e.db`.
- `npm run build` on the host was not run separately; the Docker image build (`next build` inside
  `node:22-bookworm-slim`) succeeded, and that is the artefact the tunnel serves.
- The live Groq path is still unverified (no `GROQ_API_KEY`); every step above used the labelled
  local planner.
- Nothing was pushed and no Render deployment was touched (AGENTS.md §9.7).

## Next step

Review the branch, then merge it once the five CI contexts report — the live tester URL already runs
this build, so the fix is in front of testers before the merge.

## Open questions

None.
