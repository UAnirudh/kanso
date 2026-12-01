# Model path: replay recorded Groq transcripts in CI

- Date: 2026-12-01
- Agent: codebuff
- Task: T-004
- Branch: `agent/model-path-fixture`

## Goal
Close the gap that every green CI run so far said nothing about the model adapter, by replaying
recorded Groq responses over real HTTP instead of mocking the provider.

## Changed
- `tests/model-path.test.ts` — starts an OpenAI-compatible server on a loopback port, points
  `GROQ_BASE_URL` at it and runs five cases on a migrated database and a generated project
  document: a valid proposal that is stored and applied, a malformed envelope that gets exactly
  one repair, a 429 with no retry, a 500 that retries once and succeeds, and an empty completion
  rejected without a repair. It also pins the request (URL, bearer header, model, JSON-mode body,
  temperature) and the token sums recorded in `ai_requests`, failed attempts included.
- `tests/fixtures/ai/*.json` — six transcript bodies plus a README on provenance. They match the
  OpenAI-compatible wire shape Groq returns but were not captured from a live account, because no
  key is available here; they pin our handling of the shape, not Groq's current output.
- `ARCHITECTURE.md` — ADR-20 (replay at the HTTP boundary, never `vi.mock` on the provider).
- `README.md` — the Testing section and the `npm test` row now name the replayed model path.
- `IMPLEMENTATION_PLAN.md` — Phase 9's AI line records what is now covered and what still needs a key.
- `.github/workflows/ci.yml` — the header no longer claims a green run says nothing about the model path.
- `agents/tasks.md` — T-004.

## Verified
- `npx vitest run tests/model-path.test.ts` → 5/5 passed, 906 ms.
- `npm test` → 9 files, 72/72 passed, 1.08 s.
- `npm run typecheck` → exit 0. Tests are excluded from `tsconfig.json`, so vitest is their only
  compiler; the typecheck covers the docs' claims about app code, not the new test file.
- PR #38 merged as `522ce14`; `agent/visual-tolerance` deleted locally and remotely; the `main`
  push run 46558285952 finished with all five jobs successful.

## Not verified
- No live Groq call: there is no key. Authentication against the real endpoint, latency and the
  model's current output remain unverified; `scripts/ai-provider-check.mjs` is the key-backed check.
- The browser route with a model reply: the acceptance suite still runs the local planner, so no
  UI or API route is exercised with a recorded transcript.

## Next step
Push `agent/model-path-fixture` and open the PR once the human asks; then merge with the five
contexts green and delete the branch. Refreshing the fixtures from a real account needs a funded
`GROQ_API_KEY`.

## Open questions
Fund `GROQ_API_KEY` so a scheduled job can record one real transcript and the fixtures can be
checked against the provider instead of only against our adapter?
