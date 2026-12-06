# Start from a teammate's layout

- **Date:** 2026-12-01
- **Task:** T-046
- **Branch:** `agent/member-layouts`
- **Decision:** ADR-28 in `ARCHITECTURE.md`

## The problem

Every browser forks the generated layout the first time it opens an application
(`loadInterface`), and from then on it is its own. That is what personalization means here — two
people sharing one workspace see the same records arranged the way each of them likes. But it also
made the arrangement of a workspace impossible to hand on: a new member, or someone who had
reshaped the app badly, could only describe the layout to the assistant again or copy it from a
screenshot, because the document that held it belonged to somebody else and no route exposed it.

## What changed

`GET /api/apps/<id>/layouts` lists the other members of the workspace who have opened that
application, by name, with the number of components they have across its pages so the picker can
say what is being adopted.

`POST /api/apps/<id>/layouts` with `{ sourceUserId }` adopts one. The server reads the source
document itself, checks that the source is a member of the same workspace, and writes the copy
through the ordinary `saveInterface` path: a new revision of *your* interface with
`kind: "manual"` and the label `Started from <name>'s layout`. The author's document is never
written to.

In the interface, Appearance settings has **Start from a teammate's layout**; its dialog lists the
members and each row has **Use <name>'s layout**. The result goes through the same save result as
any manual edit, so the toast, the history drawer and undo all treat it as an ordinary version.

`lib/interface/store.ts` gained `listAppLayouts(appId)` — the `(userId, updatedAt)` rows straight
from `user_interfaces`, so the endpoint does not read whole documents to build the list.

## Why these shapes

- **Membership is the authorization.** Adopting reads a document the caller does not own, so the
  source id is checked against `getMembership` for the caller's workspace before anything is read;
  a guessed id from another workspace is a 404, never a document. The client submits an id, never a
  layout.
- **A copy, not a link.** A layout that changes under you is not a starting point. It is also not
  an export: a document names component choices and the queries they read, never rows, so the
  shared data stays where it was.
- **`manual`, not a new kind.** `interface_revisions.kind` is pinned by a `CHECK` constraint; a
  sixth kind would need a migration to label history that nothing filters on. The label carries the
  meaning (`agents/tasks.md`, ADR-28).
- **Viewers may adopt.** It writes only their own interface, which invariant 7 already allows, so
  the route takes `requireAppAccess` rather than `canEdit`.

## What it does not do

No live link and no shared gallery: neither was asked for, and both are larger decisions (one
changes what a document is, the other adds a visibility rule for layouts) recorded in the ADR's
rejected options and in the README's known limitations.

## Verification

| Check | Result |
| --- | --- |
| `npm run typecheck` | clean |
| `npm test` | 107 tests in 18 files pass (3 new in `tests/member-layouts.test.ts`) |
| `npm run build` | compiles; the new route appears in the route table |
| `npm run test:e2e` | 15 passed, 2 skipped, including `e2e/layout-sharing.spec.ts` |
| Gate proof | with `adoptMemberLayout` made a no-op (`document: loadInterface(...)`), the new spec fails on `data-theme`: expected `dark`, received `light` |

The e2e spec first ran alone and then failed in the full suite: it opened the *first*
"Project workspace" card on the dashboard, which in a shared run can be another spec's application.
It now navigates both browsers to the URL of the app it generated, which is what made the suite
green and is the reason the spec is worth keeping — it exercises the route against a database that
already contains other specs' work.

The raised `npm ci` after the worktree's `node_modules` was lost mid-run re-ran the suite from a
clean install with the same lockfile.
