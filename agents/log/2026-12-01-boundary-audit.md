# Boundary audit: no other UI is revealed from a script

- Date: 2026-12-01
- Agent: Codebuff (Buffy)
- Task: T-033 (follow-up), T-034 (found)
- Branch: `agent/deep-link-raf`

## Goal

After fixing `/apps/[appId]` (T-033), sweep the rest of the app for the same defect: a pending UI —
or any other UI — that exists only behind a boundary React reveals with `requestAnimationFrame`, so
that a document Chromium reports as `hidden` shows nothing.

## Method

Two passes, both with the fix applied. A source sweep for `Suspense`, `loading.tsx`, `next/dynamic`,
`React.lazy` and `.skeleton`; then a measurement of what the production server actually sends for
every route a guest can reach (`npm run build` → `next start` on `127.0.0.1:3211`, fresh migrated
database, guest cookie minted from `/api/device`).

| Route | Status | bytes | `id="S:` | skeleton markup | "Loading your interface" |
| --- | --- | --- | --- | --- | --- |
| `/` | 307 → `/api/device` | 4,850 | 0 | 0 | 0 |
| `/dashboard` | 200 | 25,865 | 0 | 0 | 0 |
| `/sign-in` | 200 | 14,715 | 0 | 0 | 0 |
| `/metrics` | 200 | 29,757 | 0 | 0 | 0 |
| `/nope` (unmatched) | 404 | 7,272 | 0 | 0 | 0 |
| `/apps/<unknown>` | 404 | 6,693 | 1 (empty) | 0 | 0 |

Source: no `<Suspense>` outside documentation, no `loading.tsx` anywhere, no `next/dynamic`, no
`React.lazy`. The only `.skeleton` markup left is `AiPanel`'s pending state, which is client state
after an interaction and never part of a hard load.

## Finding — T-034, filed rather than fixed here

`/apps/<unknown>`, the `404` that comes from `notFound()` after the page's awaits, ships an **empty**
shell: `<div hidden><!--$?--><template id="B:0"></template><!--/$--></div>` plus an empty
`<div hidden id="S:0"></div>`, and the 404 copy ("This application isn't available") exists only in
the RSC payload. Measured: body text with JavaScript off is `""`; with JavaScript on it appears after
hydration. Unmatched routes are fine — `/nope` renders the same copy straight into the document.

So a missing app shows nothing at all until a script runs. That is the same "the UI needs a client
script to exist" shape, but a different cause: Next's not-found handling for a `notFound()` thrown
inside a streamed dynamic segment, not a `<Suspense>` fallback of ours. No pending UI is stranded
there (there is no fallback markup, the boundary is empty), and it is not the deep-link bug, so it is
T-034 rather than part of this change (AGENTS.md §9.3).

## Verified

- The table above, from `next start` against a fresh migrated database on this machine.
- `/apps/<id>` for a real app: 44,016 bytes, `id="S:` absent, the canvas in the document (T-033).
- `npm run typecheck` exit 0 and `npm test` 72/72 on the merged branch (main's new transcript fixtures
  included).

## Not verified

- `notFound()` for a *forbidden* app takes the same code path, but the 403 → 404 case was not
  measured separately.
- No hidden-document measurement of the blank 404: the JavaScript-off load is the condition the
  workspace was stuck in, but the editor panel was not reloaded on a missing id.

## Next step

T-034: get the 404 copy into the document (or confirm this is a fixed Next limitation worth
documenting), then add a JavaScript-off 404 load to `e2e/deep-link.spec.ts`.

## Open questions

- Is a blank page with the right status acceptable for a missing app, or should the copy always be
  server-rendered?
