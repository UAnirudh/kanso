# AI transcript fixtures

These files are the wire bodies the Groq adapter has to consume, kept as data so the
model path can run in CI without a funded `GROQ_API_KEY`. `tests/model-path.test.ts`
starts a local OpenAI-compatible server, points `GROQ_BASE_URL` at it and queues these
bodies in order; everything after the HTTP call — JSON extraction, envelope
validation, the single repair attempt, the engine, `ai_requests` and apply — is the
real production code.

That means the fixtures are *shaped* like Groq responses (and were written against
its documented OpenAI-compatible format), but they were **not captured from a live
account**: no key is available here. They pin the adapter's handling of the shape,
not Groq's current output. If a provider changes the shape, refresh these files from
a real response; `scripts/ai-provider-check.mjs` is the live-key check.

## Placeholders

Generated documents give every component a random `cmp_…` id, so a transcript cannot
carry a fixed one. Use `{{component:TaskBoard}}`, `{{component:Calendar}}`, etc. The
test replaces each placeholder with the id of the first node of that type in the
document it generated for the case. Everything else (page keys, operation shapes,
token counts) is reused verbatim.

## Adding a case

Copy a fixture, change `status` and `body` only, then queue it in the test. `status`
defaults to 200. Keep the token counts realistic: the tests assert the sums, and that
is what proves failed first attempts are still billed.
