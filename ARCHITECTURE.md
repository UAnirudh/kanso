# Architecture

Kanso is a Next.js (App Router) application with a schema-driven interface engine, a
provider-independent AI pipeline and a relational store. This document describes what is
actually implemented in this repository — not an aspirational target.

## 1. System overview

```
┌───────────────────────────────────────────── Browser ─────────────────────────────────────────────┐
│  WorkspaceClient (React)                                                                          │
│   ├─ Sidebar / TopBar              chrome, navigation, appearance                                  │
│   ├─ Surface ── Renderer(REGISTRY) surface document → approved React components                    │
│   ├─ Edit mode + Component settings dialogs                                                       │
│   ├─ AiPanel  (prompt → proposal → preview → apply/discard)                                        │
│   └─ HistoryDrawer (revisions, undo, restore)                                                     │
└───────────────▲──────────────────────────────┬────────────────────────────────────────────────────┘
                │ server components (props)     │ fetch JSON (same-origin)
                │                               ▼
┌───────────────┴─────────────────────────── Next.js server ────────────────────────────────────────┐
│ app/apps/[appId]/page.tsx  →  access check → load interface + records → WorkspaceClient             │
│                                                                                                   │
│ API routes                                                                                        │
│  /api/apps/:id/records                CRUD tasks & notes (role-gated)                              │
│  /api/apps/:id/interface              PATCH validated operations (visual edits)                    │
│  /api/apps/:id/versions               undo / restore                                              │
│  /api/apps/:id/ai                     POST propose · GET request history                           │
│  /api/apps/:id/ai/apply               apply / discard a stored proposal                            │
│  /api/apps/:id/members                membership administration                                    │
│                                                                                                   │
│ Domain modules                                                                                    │
│  interface/{types,catalog,operations,engine,store,service,templates,controls}                      │
│  ai/{provider,prompt,local-planner,pipeline}      repo/{guests,accounts,workspaces,apps,records,ai,rate-limit} │
│  services/generation   identity/sessions   api (error envelope)   db (sqlite + migrations)       │
└──────────────────────────────────────────────┬────────────────────────────────────────────────────┘
                                               │ SQL (better-sqlite3, WAL)
                                               ▼
                              SQLite database (.data/kanso.db or DATABASE_PATH)
```

Module rule enforced by construction: **the AI can only produce `InterfaceOperation` objects.**
The renderer has no `eval`, no dynamic imports from user input and no model-authored code path.

## 2. Interface document (the central abstraction)

```jsonc
{
  "schemaVersion": 1,
  "theme": "dark",                 // light | dark
  "accent": "indigo",              // indigo | teal | amber | rose | slate
  "density": "comfortable",        // comfortable | compact
  "nav": { "collapsed": false, "width": "default" },
  "homePage": "overview",
  "pages": {
    "overview": {
      "pageId": "overview",
      "layout": "grid",            // grid | stack
      "components": [
        {
          "id": "cmp_9f2c41ab",     // stable, server-generated
          "type": "TaskBoard",      // one of ten approved components
          "title": "Task board",
          "visible": true,
          "props": { "columns": ["todo","in_progress","done"], "showCompleted": true, "compact": false },
          "layout": { "column": 1, "span": 8 },
          "dataSource": "tasks"     // tasks | notes | activity | null — allowlisted per component
        }
      ]
    }
  }
}
```

Properties that make this safe and durable:

- **Typed props with defaults.** Each component's Zod schema gives every property an explicit
  default, so partial model output is completed rather than rejected wholesale; unknown keys are
  stripped and reported as warnings.
- **Bounded layout.** 12-column grid, per-component `min/maxSpan`, max 12 components per page.
  `packLayouts()` resolves overlaps deterministically, honouring a requested column when free.
- **Data bindings, not data.** Components receive records from the server; a document can never
  reference another application's data, and the binding is validated against the component's
  allowlist.
- **Migration seam.** `normalizeDocument()` upgrades older documents (missing pages, unknown
  component types, invalid enums) into the current shape and reports what it repaired.
- **Per-user scope.** One document per `(app_id, user_id)`. There is no shared mutable UI state.

### Component catalogue (MVP)

`StatSummary`, `TaskBoard`, `TaskList`, `TaskTable`, `Calendar`, `ProgressChart`,
`QuickCreateTask`, `FilterBar`, `NotesPanel`, `ActivityFeed`.

Each catalogue entry declares label, description, category, span bounds, allowed data sources,
default props, a Zod schema and an accessibility contract. `components/workspace/render/registry.tsx`
is the single mapping from type to React component; a `Record<ComponentType, View>` makes a new
catalogue entry a compile error until it is rendered.

### Operation vocabulary (14 operations)

`addComponent`, `removeComponent`, `updateProps`, `moveComponent`, `setVisible`,
`renameComponent`, `reorderComponents`, `setTheme`, `setAccent`, `setDensity`,
`setNavCollapsed`, `setNavWidth`, `setPageLayout`, `setDataSource`.

Applying is **atomic**: any invalid step aborts the entire proposal with a numbered explanation,
so a user never receives a half-applied layout. Operations are capped at 8 per request.

## 3. Data model

SQLite, defined in `migrations/*.sql` and applied by `lib/db.ts` (or `npm run db:migrate`). Files are
never edited once shipped: `0002` added guest identities and `0003` removed the sign-in schema it
superseded (`users.email`, `users.password_hash`, the `sessions` table). Because SQLite cannot drop a
`UNIQUE` column, `0003` rebuilds `users`; the runner applies migrations with foreign-key enforcement
off and runs `PRAGMA foreign_key_check` before recording each file, so such a rebuild cannot cascade
data away or commit a broken reference.

`0004` restores accounts **additively**: it adds `users.email`, `users.password_hash`, a partial
unique index on email and the `sessions` table, and rebuilds nothing. Credentials on the existing row
are enough to make a guest an account (ADR-11), so existing guest rows keep their ids and every
reference to them stays valid.

| Table | Purpose | Key constraints |
| --- | --- | --- |
| `users` | Guest device identities and account credentials, plus one system row that owns the shared workspace | unique `device_id`, unique `email` (partial), `is_system` flag |
| `sessions` | Live sign-ins, one row per issued cookie token | PK is the SHA-256 of the token, `user_id` FK, `expires_at` index |
| `workspaces` | Tenancy container | owner FK |
| `workspace_members` | Membership + role | PK `(workspace_id, user_id)`, role check |
| `apps` | Applications | FK workspace, `ON DELETE CASCADE` |
| `app_pages` | Page tabs | unique `(app_id, key)` |
| `app_records` | Tasks and notes (shared data) | FK app, status/priority checks, indexes on app/status/due |
| `interface_definitions` | Base interface per page (generated) | unique `(app_id, page_key)` |
| `user_interfaces` | One personal document per user per app | unique `(app_id, user_id)` |
| `interface_revisions` | Append-only history per user | index `(user_interface_id, created_at)` |
| `ai_requests` | Every proposal/failure audit row | status check, FK app/user, tokens/latency |
| `rate_limit_events` | Sliding-window budgets (AI edits, credential attempts) | index `(bucket, created_at)` |
| `schema_migrations` | Applied migration names | PK name |

`interface_definitions` is what a new member forks from. Deleting an app cascades its pages,
records, interfaces, revisions and AI history.

## 4. Authorization

Resolution path for every app request: `requireAppAccess(appId, userId)` → app → workspace →
membership row → role. There is no client-supplied user or role anywhere.

Before that, `getViewer()` resolves who is calling: a `kanso_session` cookie is checked against
`sessions` first, and only when it is missing or expired does the `kanso_device` cookie resolve a
guest row. Both paths return a real `users.id`, so no authorization check below changed. Signing up
writes credentials onto the guest row the browser already had and clears its `device_id`, which is why
claiming preserves memberships and interface documents without a copy or merge step.

| Capability | owner | admin | member | viewer |
| --- | --- | --- | --- | --- |
| Read shared data | ✓ | ✓ | ✓ | ✓ |
| Create/edit/delete tasks & notes | ✓ | ✓ | ✓ | ✗ (403) |
| Customize own interface / restore versions | ✓ | ✓ | ✓ | ✓ |
| Add/remove members, change roles | ✓ | ✓ | ✗ | ✗ |
| Transfer ownership | ✓ | ✗ | ✗ | ✗ |

Interface personalization is intentionally available to viewers: it is presentation of data they
are already permitted to read, and it is stored against their own user id.

The shared workspace has no browser owner. A system row (`usr_shared_owner`, `users.is_system = 1`)
holds `owner_id`, every guest joins as `admin`, and the system row is filtered out of the roster and
cannot be demoted or removed. This is what keeps the workspace manageable: a guest row is disposable
(the cookie can be cleared, the row stays behind as a stale browser), so management rights attached to
one browser would strand the workspace. `owner` therefore only appears for private workspaces, which
belong to the guest that created them.

## 5. AI pipeline

```
prompt ──▶ rate limit ──▶ load caller's document + page list
                                    │
                     ┌──────────────┴───────────────┐
        GROQ_API_KEY present?                     no
                     │                            │
        buildSystemPrompt + buildUserPrompt   deterministic local planner
                     │                            │
        Groq chat completion (JSON object)        │
                     │                            │
        parse → zod envelope ──fail──▶ one repair round with the error
                     │                            │
                     └──────────► applyOperations ◀┘
                                    │
                         validate + normalize document
                                    │
                    store proposal in ai_requests (status proposed)
                                    │
                  preview in browser → user applies or discards
                                    │
              apply: stale-base check → save revision → status applied
```

Controls implemented:

- **Timeout** via `AbortSignal.timeout` (`AI_TIMEOUT_MS`, default 25s).
- **Bounded retry**: one retry on 5xx/network; never on 429/invalid output.
- **Repair**: at most one additional completion when the JSON fails schema validation; the
  validation error is fed back.
- **Rate limiting**: sliding 60s window per user (`AI_RATE_LIMIT_PER_MINUTE`, default 8).
- **Cost/telemetry**: `latency_ms`, `tokens_in`, `tokens_out`, provider and model stored per
  request, surfaced in the panel.
- **Failure semantics**: nothing is written to the user's interface until apply; failed requests
  are recorded with status `failed` and a safe message; the current interface is untouched.
- **Prompt-injection posture**: the model has no tools, no credentials in the browser, no write
  access, and its output is a closed vocabulary validated server-side. The system prompt
  explicitly treats the request as data. The worst realistic outcome is a bad-but-valid layout in
  the requester's own view, which preview and version history make recoverable.
- **Stale proposal guard**: proposals store the base document; if the interface changed between
  proposal and apply, the apply is rejected with 409 and the user is asked to re-run it.

**Verified model facts.** Groq does not offer a model named "Qwen 3.7". Its Qwen line is
`qwen/qwen3-32b` (stable) with `qwen/qwen3.6-27b` and `qwen/qwen3.8-27b` also listed, alongside
`openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `llama-3.3-70b-versatile`,
`moonshotai/kimi-k2-instruct` and others. The default is `qwen/qwen3-32b`; `GROQ_MODEL` selects
any Groq-supported id. The provider adapter speaks the OpenAI-compatible chat completions API, so
another provider is a new `completeChat` implementation, not a pipeline rewrite.

## 6. Versioning

- Every saved change appends a row to `interface_revisions` with kind
  `init | ai | manual | restore | undo`, a human label, the full document and the operations.
- The current document is the denormalized `user_interfaces.document` (fast reads) and the newest
  revision (audit trail) written in one transaction.
- **Undo** restores the second-newest snapshot as a new `undo` revision. **Restore** copies any
  earlier snapshot forward as a `restore` revision. History is append-only, so recovery is itself
  recoverable.
- History is per user: restoring cannot affect a teammate's interface.

## 7. Rendering & responsive rules

- Server component loads data and the caller's document; a single client component owns UI state.
- CSS grid, 12 columns desktop, generated `--span` / `--span-md` custom properties for tablet,
  single column under 700px. Kanban columns become a swipeable horizontal rail on phones; wide
  tables scroll inside their card.
- The surface theme is driven by data attributes (`data-theme`, `data-accent`, `data-density`) so
  AI theme changes are pure data, not class surgery.
- Accessibility: `dl`/`table`/`ol` semantics where applicable, labelled controls, `aria-sort`,
  `aria-current`, `aria-live` for counts and status, visible focus rings, keyboard-operable edit
  toolbars, `aria-label` + hidden data table for charts, `prefers-reduced-motion` respected.

## 8. Security summary

- Identity: a guest is an opaque 128-bit device id in an httpOnly, SameSite=Lax cookie (Secure in
  production, 365-day expiry); it is an identity, not an authentication factor. An account adds a
  `kanso_session` cookie (httpOnly, SameSite=Lax, 30-day expiry) whose token is stored only as a
  SHA-256 hash. The session is checked first; a browser with neither cookie is sent to `/api/device`.
- Credentials: scrypt hashes with a per-password salt and a constant-time comparison; an unknown email
  is compared against a dummy hash so timing cannot reveal whether an account exists. Credential
  attempts are counted **before** verification in `rate_limit_events`: sign-in 5 per email and 20 per
  network per 15 minutes; sign-up 3 per email per hour and 20 per network per 15 minutes. All four
  buckets are separate, and the network key is a SHA-256 of `x-forwarded-for`/`x-real-ip` (falling
  back to `unknown`), so no address is stored — but a deployment needs a proxy that sets one header.
- Guest rows and their shared-workspace membership are created server-side only (`resolveGuest`);
  the browser never supplies a user id, and every authorization check still reads a real membership
  row.
- Mutating APIs: same-origin check via `Origin`/`Host`; all inputs parsed with Zod; JSON error
  envelopes without internal details; `cache-control: no-store`.
- SQL: parameterised statements only; no string interpolation of user values.
- Secrets: `GROQ_API_KEY` is read only in server modules; no `NEXT_PUBLIC_` AI variables; the
  browser never sees the key.
- XSS: no `dangerouslySetInnerHTML`; model output is data, never markup or code.
- Browser hardening (ADR-12): one `headers()` rule in `next.config.mjs` sets CSP
  (`default-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`,
  `form-action 'self'`), `X-Frame-Options: DENY`, `nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` denying
  camera/microphone/geolocation/payment/usb, and `Cross-Origin-Opener-Policy: same-origin`;
  HSTS is production-only. `e2e/security.spec.ts` asserts them and that hydration still works.

## 9. Architecture decision record

**ADR-1 — SQLite (better-sqlite3) instead of managed PostgreSQL for this build.**
The environment has no database credentials, and the MVP must run reproducibly on one machine.
SQLite gives real persistence, transactions, foreign keys and indexes with zero external service.
The schema is portable SQL and every query lives behind `lib/repo/*`, so the Postgres path is a
driver + placeholder-style change (`?` → `$1`) plus `jsonb` for documents. Trade-off accepted:
single writer, no horizontal scale, no multi-region — documented as a limitation, not hidden.

**ADR-2 — Groq with `qwen/qwen3-32b` as the default model.**
The requested "Qwen 3.7" does not exist on Groq; inventing an id would fail at runtime. The
catalogue was verified against Groq's model docs and the official SDK's typed model list.
`qwen/qwen3-32b` is the stable Qwen option; the model is configuration, not code.

**ADR-3 — JSON object mode + Zod, not structured-outputs strict mode, for operations.**
Operations are a discriminated union with nested optional fields; strict JSON-schema mode adds
provider-specific coupling and does not remove the need for semantic validation. `json_object`
plus Zod plus one repair round is provider-portable and stricter about what actually matters
(allowlisted operations, bounded layout, valid ids). Semantic validation happens after parsing
regardless of how the JSON was produced.

**ADR-4 — Schema + operation engine instead of model-generated React/JS.**
Generating code per user per change is impossible to validate, unsafe to execute and hard to
version or migrate. A constrained document gives preview, undo, diffing, accessibility guarantees
and a blast radius measured in one user's screen.

**ADR-5 — Deterministic local planner as explicit, labelled fallback.**
Without a provider key the product must still be usable and testable. The fallback is a small rule
planner over the *same* operation vocabulary — not a fake model. It is labelled "Local planner · no
API key" in the UI, and the request audit row records provider `local-planner`, so no one can
mistake it for model output.

**ADR-6 — Hand-built primitives on Tailwind instead of pulling shadcn/ui.**
The product needs roughly a dozen primitives (buttons, fields, chips, modal, drawer). Copying the
shadcn registry adds a runtime dependency and config surface for the same markup. Tailwind v4 +
a small component layer keeps the dependency tree at what the app actually uses, with the same
design-token approach.

**ADR-7 — No Zustand / no client data cache.**
The page is served with its full state; the client holds interface state, dialog state and a
proposal. Adding a store would create a second source of truth for the same document. Mutations
return the authoritative document and `router.refresh()` reconciles server components.

**ADR-8 — Custom SVG/CSS charts instead of a charting library.**
Three chart shapes are needed, each with a hand-written accessible table fallback. A charting
dependency would add significant bundle weight for less control over accessibility and theming.

**ADR-9 — Anonymous device identity as the default.**
Sign-in was removed deliberately at that point, to ship a usable shared workspace without an auth
provider; accounts were later restored on top of the same identity (ADR-11), not instead of it.
`GET /api/device` mints a 128-bit id in an httpOnly, SameSite=Lax cookie (Secure in production);
the first request that uses it creates a guest `users` row and joins — or creates — the single
workspace marked `workspaces.is_shared`. A guarded page that a browser reached directly passes its
own path as `next`, and the mint returns there when that path is same-origin (`safeNextPath`),
otherwise to the dashboard — so an application link shared with a browser that has no cookie yet
opens that application instead of dropping the person on the dashboard. Every authorization check still runs against a real
membership row, so roles, 403s and per-person interface documents are unchanged. The trade-off is
explicit: the cookie is an identity, not authentication — anyone with the URL joins, and clearing
cookies starts over. Restoring accounts later means adding a credential check in front of
`resolveGuest`, not rewriting the authorization model.

**ADR-10 — The shared workspace owns itself.**
ADR-9 left the workspace owned by whichever browser arrived first, which was a latent dead end: that
cookie is disposable, so once it was cleared the owner row belonged to a browser that would never
return, and every later guest joined as `member` — nobody could change a role or retire the stale row
again. Ownership is now attached to a non-browser system identity (`users.is_system = 1`) and guests
join as equal admins. Roles still gate behaviour exactly as before (a demoted `viewer` gets 403 on
writes and on member changes), and private workspaces still have a real owner. The rejected
alternatives were inferring ownership from request order or from a "last seen" timestamp, both of
which guess at something the cookie cannot prove.

**ADR-11 — Accounts claim the guest row instead of creating a parallel person.**
Restoring sign-in could have meant a new `accounts` table with guest rows migrated into it, or a
separate person row with a merge step. Both rewrite references (`workspace_members`,
`user_interfaces`, `interface_revisions`, `ai_requests`, `app_records.created_by`) and both create a
window where two rows mean the same person. Instead, credentials live on `users` and sign-up updates
the row the browser already has, clearing `device_id`; signing in resolves that same row through a
session. Nothing is copied, nothing is merged, and a row that never signs up is still a valid guest.
The accepted trade-off is that a claimed row is no longer addressable by device id, so signing out
starts a fresh guest rather than returning to the pre-account identity — correct, because the account
is now the durable identity.

**ADR-12 — Security headers with an inline-script CSP, no nonce middleware yet.**
Every route ships CSP and the standard hardening headers from `next.config.mjs`. A nonce-based
CSP is stricter, but the App Router hydrates through inline bootstrap scripts, so a nonce has to
be generated per request in middleware and threaded through every response — a dynamic hop in
front of static assets and `/api/health` for an app with no third-party scripts. The accepted
trade-off is `script-src 'self' 'unsafe-inline'`: nothing can be loaded from another origin, and
`frame-ancestors`, `object-src` and `base-uri` keep their full value, but injected inline script
from the app's own response would not be blocked. The app has no `dangerouslySetInnerHTML` and
the existing XSS boundary is the closed operation vocabulary, so the residual risk is accepted
for this build. Revisit when a third-party script is added or a stronger CSP is required; the
change is middleware plus Next's nonce support, not a rewrite.

**ADR-13 — Accessibility is gated by axe at serious/critical, not by screenshots.**
The canvas is hand-built (ADR-6, ADR-8), so there is no component library's baseline to inherit,
and `scripts/shots.mjs` is a manual visual pass. `e2e/accessibility.spec.ts` runs
`@axe-core/playwright` over the dashboard, `/sign-in` and a generated workspace with the WCAG
2.0/2.1 A and AA rule sets, and fails on serious or critical violations; moderate and minor
findings are left in axe's report but do not gate yet. The first runs found only real defects:
three tiers of chrome text sat between 3.2:1 and 4.2:1, the interface palette's `--s-faint` failed
in both themes, the priority/due pills failed on their tinted backgrounds, the done-task title
reused `--s-faint`, and the task card's `aria-label` omitted the visible priority and due text
(WCAG 2.5.3). The tokens and names were fixed rather than the rule disabled. The dependency is
dev-only and confined to the test suite; axe is not shipped to the browser. The accepted
trade-off is coverage: axe sees what is computable from the DOM on three surfaces, so keyboard
order, focus management, zoom/reflow and screen-reader announcements still need manual checks,
and dark-theme pages are not yet scanned because the suite does not switch themes.

**ADR-14 — Both interface palettes are gated, not just the light one.**
ADR-13 left one surface unscanned: the rendered interface has a second palette behind
`data-theme="dark"`, with its own `--s-*` tokens, priority-pill overrides and primary-button text,
while the suite never switched themes. The chrome is deliberately single-palette (`:root` fixes
`color-scheme: dark` and the chrome tokens have no light variant), so the dashboard and `/sign-in`
were already the dark shell; only the workspace needed a second pass. `e2e/accessibility.spec.ts`
now drives the real Appearance → Theme control, asserts `data-theme` and `aria-pressed`, and runs
the same WCAG 2.0/2.1 A/AA serious/critical gate on the workspace in light and dark. The dark
palette needed no colour fixes: the first run evaluated 100 contrast nodes and reported no
violations. Two axe `incomplete` results are identical in both palettes and stay ungated: the
status and priority selects draw their arrow with a CSS gradient, which axe will not resolve to a
background, and a task-count badge carried an `aria-label` on a role-less `span`
(`aria-prohibited-attr`) — the label was removed because the badge already sits beside the card
title. Accent, density and navigation changes reuse the same scanned components, so they are not
audited as separate variants, and axe still cannot see keyboard order, focus management or
screen-reader announcements.

**ADR-15 — Every generated workspace page is gated, not just its home page.**
ADR-14 put the workspace's landing page in both palettes under axe, but the project template has
four pages and each renders a different catalog set: Overview (stats, board, notes), Board (filter
bar, full board), Calendar (month grid, quick create) and Analytics (charts, table). The spec now
walks all four in light and dark, waiting for a page-specific component before each audit. The
first run found real defects on the Calendar, all fixed rather than suppressed: the grid exposed
`columnheader`/`gridcell` roles with no `row` parent (critical `aria-required-children` and
`aria-required-parent`), so six `role="row"` wrappers with `display: contents` sit between the
grid and its cells without changing the 7-column layout; each cell carried an `aria-label` that
omitted its visible task titles (WCAG 2.5.3), so the label was removed and the cell is named by
its contents; outside-month cells used `opacity: 0.4`, which dropped every label below 4.5:1, and
now use a transparent surface with a faint day number; and 9.5px accent-on-tint chips reached only
4.2:1 in the light palette, so their text is mixed 30% towards black per accent (dark keeps the
accent, which already passed). Analytics then exposed `text-red-500` overdue dates at 3.8:1 in
light; `--s-danger` (`#b91c1c` light, `#fca5a5` dark) replaces the raw Tailwind red everywhere.
The gate still cannot see keyboard order, focus management or announcements, and it does not sweep
accent, density or navigation variants. The personal template's Today/Calendar/Progress pages are
not generated by this spec, so they remain outside the gate.

**ADR-16 — The personal template's pages are gated too.**
ADR-15 left the personal tracker outside the gate because the spec generated only the project
template. The two templates render different catalog sets: Today (summary stats, task list, quick
create, notes), Calendar (month grid, activity feed) and Progress (two charts, task table). The
spec now generates a personal tracker from its own prompt and walks its three pages in light and
dark through the same Appearance control at the same serious/critical threshold. The first runs
reported no serious or critical violations, so this ADR records coverage rather than fixes; the
pages inherit the Calendar and `--s-danger` repairs from ADR-15 because they share those
components. What the gate still cannot see is unchanged: keyboard order, focus management,
screen-reader announcements, and the accent, density and navigation variants.

**ADR-17 — Layout regressions are gated by screenshots, on a pinned clock.**
ADR-16's axe gate reads the accessibility tree; it cannot see two cards overlapping, a kanban
column clipped at the viewport edge, or a chart label escaping its card. Those are exactly the
defects the Phase 3 visual QA pass found by hand in 15 screenshots, and nothing stopped them
coming back. `e2e/visual.spec.ts` now captures every page of both generated templates in both
palettes (14 baselines) with `toHaveScreenshot` and fails the `e2e` job when more than 0.2% of the
pixels move. Two decisions make that a gate instead of a flake. First, the clock: seeds are dated
relative to "today" and the calendar renders the current month, so an unpinned baseline would age
out within a day. `lib/clock.ts` is now the server's single clock, `playwright.config.ts` pins it
through `KANSO_TEST_NOW` for the whole e2e run (honoured only outside production, so a stray
variable cannot freeze sessions, budgets or rate limits in a deployment), and `e2e/fixtures.ts`
freezes every page at that instant with `page.clock.setFixedTime` — the whole suite, not only the
screenshots: a browser clock that disagrees with the server's HTML formats a notes timestamp
differently, and React regenerates the tree. The browser is also pinned to UTC so a local date
does not depend on the runner's timezone. Second, the renderer: a
screenshot is a picture of a font rasterizer, so baselines are produced by the same
`mcr.microsoft.com/playwright:v1.65.1-noble` image the `e2e` job runs in, and the spec skips on
other platforms rather than comparing pixels it cannot match. The random guest name and its
initials are the only per-run pixels in frame and are masked. What this still cannot see: hover and
focus states, dialogs, the assistant preview, phone widths, and anything that changes only after
interaction — the same blind spot the axe gate has, and the next slice of both.

**ADR-18 — The accessibility gate covers open overlays and the phone layout.**
ADR-14…17 each open a page and scan it at rest. That left the surfaces a guest actually works in
outside the gate: the task, members and version-history overlays, the assistant's pending preview
(the only screen where a proposal exists before it is saved), and the phone layout, where the top
bar hides every text label behind an icon. `e2e/accessibility-states.spec.ts` now drives each of
those real controls and runs the same serious/critical WCAG A/AA pass; the pass itself moved to
`e2e/axe.ts` so both specs share one threshold. The first run found two defects, fixed rather
than suppressed: below `md` the Customize button's label is `display: none`, so the icon-only
button had no accessible name (`button-name`, critical) and now carries an `aria-label`; and the
"(not saved)" suffix in the preview banner was 70 %-opacity indigo, below 4.5:1 on the panel,
and now uses the muted grey the rest of the chrome uses. The phone pass audits the canvas, the
navigation sheet and the slide-over assistant while they are open. Still outside: hover and focus
states, keyboard order and the accent/density variants — axe cannot see them, and driving the
keyboard is the next slice.

**ADR-19 — The screenshot budget is an absolute count, and the guest is pinned.**
ADR-17's tolerance was 0.2 % of the page, which at the 1440 × 900 viewport is 2,592 pixels —
and the calendar ellipsis (T-026) moved only 277 and 244 on the project template's two palettes
and 2,234 and 2,139 on the personal one. Every page passed, so the gate could not see a text
change at all. Re-measuring the drift that budget was meant to absorb found where it came from:
the personal calendar's activity feed prints each actor's name, identity derives that name from
the browser's random device id, and five rows rendering as "Guest 12A3" moved 2,191 pixels
between two runs of unchanged code. Masking the name does not help, because the mask is only as
wide as the name it covers. `e2e/visual.spec.ts` now sets a fixed `kanso_device` cookie before it
generates, so the guest row — and its name — is the same on every run: at `maxDiffPixels: 0`
all 14 captures are identical, which is the floor a budget can be argued from. The config sets
`maxDiffPixels: 32`, an absolute count rather than a share, so a taller page no longer buys a
proportionally bigger blind spot: a stray antialiased edge is a few pixels, while the smallest
real change measured — one template's relabelled calendar chips — is 244. Verified by putting
the pre-ellipsis baselines back: the gate now fails on 277 pixels where it used to pass. What it
still cannot see is unchanged from ADR-17: hover and focus states, dialogs, the assistant
preview, phone widths, and anything that only changes after interaction.

**ADR-20 — The model path is replayed at its HTTP boundary, never by mocking modules.**
CI has no `GROQ_API_KEY`, so every green run so far says nothing about the adapter production
actually uses: the acceptance suite drives the labelled local planner, and the only provider check
needs a running server and a deliberately invalid key. `tests/model-path.test.ts` starts an
OpenAI-compatible server on a loopback port, points `GROQ_BASE_URL` at it and queues recorded
chat-completion bodies from `tests/fixtures/ai/`. The real adapter's `fetch`, auth header,
JSON-mode body, status handling (429 without a retry, one retry on 5xx), JSON extraction, envelope
validation, the single repair attempt, the engine, `ai_requests` and `applyProposal` all run
against a migrated SQLite file. Generated node ids are random, so a fixture names a component as
`{{component:TaskBoard}}` and the test resolves it against the document it generated.
The alternative — `vi.mock` on the provider module, or a bypass inside it — would skip exactly the
code where those bugs live (request shape, retry policy, usage accounting) and would stay green
while the wire contract drifted. What a recording cannot prove is what was not recorded: Groq's
live authentication, latency and current output. Those remain `node scripts/ai-provider-check.mjs`
with a funded key, and the fixtures must be refreshed from a real response when the provider
changes shape — they pin our handling, not the provider's behaviour.

**ADR-21 — The free write path has a budget too.**
Credentials and AI edits were budgeted; application generation was not. `createApplicationAction`
calls `generateApplication`, which inserts an application, eight seeded tasks, two notes, a base
definition per page and an `init` revision — into the workspace every teammate shares. Identity is
a guest cookie, and every guest is an admin (T-010), so a loop from one browser could fill
everyone's dashboard and grow the database without touching any existing limit.
`generateApplication` now consumes `rate_limit_events` under `app-create:<userId>`: five creations
per fifteen minutes per identity, refused with 429 after the role check and before any insert.
Keying by identity rather than network is deliberate — a shared office would exhaust one address's
budget, while a cookie loop behind rotating proxies would slip past it; the per-minute AI window is
keyed the same way for the same reason. A viewer still gets the existing 403 and spends nothing.
The cost is that someone legitimately comparing a sixth template in a quarter hour waits; because
applications are shared, the five they already made are still there. Five is well above a person's
use and well below a script's.

**ADR-22 — A delete is a tombstone with a restore path.**
Tasks and notes were the only user-visible hard delete. `DELETE FROM app_records` removed the
only copy in a workspace every guest can edit, so an accidental click was permanent and the
recovery offered to an operator — a snapshot — also rewinds every teammate. `0005_record_trash`
adds `deleted_at` and `deleted_by`; a delete becomes an update, and every live read filters
`deleted_at IS NULL`: the task and note lists, `getRecord`, the dashboard's task/open counts and
the activity feed. `POST /api/apps/:id/records/:recordId/restore` puts the same row back at its
old position, and the History drawer lists the trash for editors. Keeping the row rather than
copying it into an archive table is what preserves position, author and creation time for free,
and it means `deleted_by` can name the person who removed a teammate's item. The column is
nullable because an account can disappear while its tombstone must stay restorable.
Nothing purges the trash yet: retention is a policy decision (how long, who may empty it), and
the first version deliberately stops at recovery. Deleting an application is still a hard
cascade; its recovery is the snapshot/export work, not this row-level path. An audit trail for
member and application changes is a separate slice.

**ADR-23 — Administration history is an append-only log with no foreign keys.**
Renaming or deleting an application, changing a role and removing a member all change what every
guest sees, and until now none of them left a record. `0006_audit_events` stores the actor (id and
name), the action, the target (id and a name snapshot), a short detail and a timestamp. Names are
snapshotted and the table has no foreign keys: an event must outlive the application it deletes and
the member it removes, while any FK would either cascade the evidence away or block the delete it
records. The audit insert runs in the same transaction as the change, in `renameApplication`,
`deleteApplication` and the member services, so every caller is covered and a failed insert rolls
the change back. Only admins read the trail — "Recent admin changes" in the Members dialog and
`GET /api/apps/:id/audit`, which answers 403 to members and viewers because removal history names
people. Retention, export and a purge policy are deliberately not decided here; reads are bounded
(20 events in the dialog, 25 through the API) while the table grows.

**ADR-24 — Recovery is a verified database copy plus a versioned JSON export.**
The disk survives deploys but is not a backup, and nothing could be taken out of the app in a
readable form. Two mechanisms, because they answer different failures. `scripts/backup.mjs` copies
the whole database with `VACUUM INTO`, which is the only copy that is consistent while the server
is running — a file copy of a WAL database can catch a checkpoint mid-flight, and the WAL can hold
commits the main file has not seen. The copy is then reopened read-only and must pass
`integrity_check`, `foreign_key_check` and a row count of the tables the app needs, because a
backup nobody read is a guess: `integrity_check` alone would pass a copy of the wrong file.
`GET /api/apps/[appId]/export` writes `kanso.export.v1` — the app, its pages, every live task and
note, the caller's own interface document, the generated base and the revision summaries.
Authorization stays in the service (`requireAppAccess`), not the route, so a second caller cannot
skip it; the interface document is the caller's own, since exporting a teammate's layout would break
invariant 7. The format carries its name and version because the point of an export is that
something other than this codebase reads it.
Why a snapshot is not the answer to a mis-click: restoring one rewinds every teammate, so the
single-record case is a tombstone with its own restore route (ADR-22), and this pair covers what a
tombstone cannot — a lost volume, a corrupted file, a database that has to be moved.
What neither mechanism does: nothing schedules the snapshot or moves it off the host, there is no
import (restoring is stopping the server and putting the file back), and an export recovers what
existed when it ran, not what was purged or never written.

**ADR-25 — The 404 is handed to an unmatched URL, because `notFound()` cannot be read without
JavaScript.** `notFound()` returns the right status and, in a browser that hydrates, the right
screen; in a production build it does not put that screen in the document. Measured on 15.5.29:
`/apps/<unknown>` answered `404` with a 6,695-byte document whose body was
`<div hidden><!--$?--><template id="B:0">…</template>` — the copy existed only in the RSC payload —
while an unmatched `/nope` answered `404` with 7,268 bytes and the copy in the HTML. A page that
throws `notFound()` unconditionally, with no dynamic API, no `force-dynamic` and no redirect in front
of it, behaves identically, so this is not about suspension or the segment's shape: Next catches the
error outside the React render, renders the hardcoded `__next_error__` document and leaves the copy
to the client's access-fallback boundary. Upstream: vercel/next.js#99287, #98954, #98295, #100596;
`experimental.globalNotFound` covers unmatched routes only.
So this page does not throw. A missing or forbidden app is handed to `/apps/<id>/unavailable` — three
segments, so no route matches — and Next answers `404` by rendering `app/not-found.tsx` inside the
root layout, the one path that puts the copy in the document. It costs a `307` hop and a URL that
changes; it buys a 404 a browser without JavaScript can read, with the status unchanged. Existence
is decided before the cookie read, so a dead link does not mint an identity first. The workaround is
recorded rather than hidden: when Next renders `notFound()` into the document, this route should go
back to `notFound()` and the hop should go with it.

**ADR-26 — An export is restored into a new application, never into the rows it came from.**
`GET /api/apps/[appId]/export` had no reader: ADR-24 recorded that restoring an export meant
putting a database file back, so the JSON was a format nothing in the app could consume.
`POST /api/apps/import` (`lib/services/import.ts`) takes a `kanso.export.v1` file verbatim under
`payload` and creates a new application from it — pages, live tasks and notes, the generated base
and the caller's own interface document.
It creates rather than merges because the file carries ids from another database: application,
page, record and guest ids that name nothing here. Updating existing rows would need a stable
identity the format does not carry, and a hand-edited file could overwrite shared data; every row
gets a new id and the source stays untouched. The importer becomes the author of every record and
assignees are cleared, because `created_by` is a foreign key to a local guest and an assignee from
the old database would point at nobody.
The file is untrusted input, so it is validated twice: Zod checks the envelope and the closed
vocabularies (the format literal, lowercase page keys, task status and priority, date shape,
lengths, at most 500 records and 6 pages), and both documents are rebuilt field by field and
passed through `normalizeDocument`, which drops an unknown component type before it can reach the
renderer (invariant 1). The base document travels too; otherwise the next member to open the
application would fork a default layout instead of the exported one.
Import spends the `app-create:<user>` budget generation spends (T-033): both insert an
application into the shared workspace, and a second uncapped path would defeat the first. A viewer
is refused before the file is parsed, and the target is the caller's membership — the
`workspaceId` stored in the file is ignored.
What it does not do: it cannot bring back an application deleted after the export was taken, and it
carries revision summaries rather than revision documents (that is what the format stores). Both
halves have a dashboard surface — an Export link on every application card, a viewer's included, and
a Restore from file control beside the list — so a member without a terminal can take and restore
one.

**ADR-27 — The audit gate is cleared by an `overrides` pin on `tar`, one major above the range
`@tailwindcss/oxide` declares.** `npm audit --audit-level=high` is one of the five required contexts
on `main` (§7 of `AGENTS.md`), and the advisory set published after 2026-12-01 covers every `tar`
version `<=8.0.1` with 21 high-severity findings. The package is not one the app uses: it arrives
dev-only through `@tailwindcss/postcss@4.1.13` → `@tailwindcss/oxide@4.1.13`, which declares
`tar: ^7.4.3`. Every 7.x release is inside the advisory range — 7.5.24 is the newest and still
covered — so `npm audit fix` can move the resolution within the vulnerable band (it took 7.5.23 →
7.5.24) and the audit still exits 1; a second `npm audit fix --dry-run` then reports the tree up to
date. A required gate that no branch can satisfy blocks every pull request, #50 included, and
`main`'s own push run had been green on the same lockfile before the advisories were published.
Three resolutions exist and two were rejected. `npm audit fix --force` produces the same
out-of-range lockfile and additionally leaves `npm ls` reporting an invalid tree, because the
lockfile then resolves outside the parent's declared range with nothing recording that it was
deliberate — the same result as this decision, minus the reason. Moving `@tailwindcss/postcss` and
`tailwindcss` to 4.3.5 also works, because `@tailwindcss/oxide` 4.3.5 stopped depending on `tar` at
all; that change was built and passed all five gates on `agent/audit-fix-tar` (run 47053444445)
before it was replaced, so it remains the fallback if this override stops being sufficient. It was
rejected as the larger change: it moves the CSS compiler — which the app does call — to clear a
build-time advisory in a package it never calls, and it changes the sheet the build emits.
The override is one line in the block that already pins `postcss` and `sharp`, and what it can break
is bounded by who requires `tar`. Only `@tailwindcss/oxide`'s `postinstall` does: it `require`s the
module at top level and calls `extract` once, on a platform tarball it downloads, and only when the
matching optional `@tailwindcss/oxide-<platform>` package does not resolve — when that package
resolves, the script returns before touching `tar`. Checked against 8.1.0, `require('tar')` loads
under CommonJS and `extract` is still a function, so the destructure cannot throw; nothing under
`app/`, `lib/`, `components/` or `scripts/` imports `tar`, so no server, client or test path can
observe the major.
With the override, the lockfile resolves `tar@8.1.0` and drops `minizlib`, `minipass`,
`@isaacs/fs-minipass` and `chownr`; `npm ci` on npm 10.9 — the npm inside `node:22-bookworm-slim`,
stricter than a current host npm — accepts it (dry run, exit 0), and `npm audit --audit-level=high`
exits 0 where it exited 1. Tailwind stays at 4.1.13, so the emitted sheet is unchanged: 52,650
bytes, 784 rules, the same rule count as the 4.3.5 build's 52,762. The Docker job, which installs
from a clean `npm ci` with lifecycle scripts enabled, is the gate that pins the postinstall's
`require`.
The override is a loan, not a destination: remove it when `@tailwindcss/oxide` stops depending on
`tar` (as 4.3.5 did) or declares a range that admits 8.x. The audit gate is the check — with the
line gone, `npm audit --audit-level=high` returning 0 is what proves the parent range caught up.
**ADR-28 — A layout can be borrowed from a teammate, as a new version of your own.** Every browser
forks the generated layout the first time it opens an application, so a workspace's accumulated
taste — the board moved beside the chart, the density the team settled on — could never be handed to
the next person: the only paths were to describe the arrangement to the assistant again or to send
screenshots. Borrowing is now a revision of the caller's interface: the server reads the source
document by member id, checks that the source is a member of the same workspace, and writes it
through the ordinary save path with the label `Started from <name>'s layout`. Rejected: copying on
first open (it takes an arrangement nobody offered), a separate `layouts` table (a second object to
version, keyed to the same documents), and restoring the source's row (it would put another person's
history into yours, and the history is per-user by construction). Three consequences are deliberate.
There is no live link — the author's later edits do not follow — because a layout that changes under
you is not a starting point but a shared document. What moves is the document only: components,
props, theme, density and nav, all of which name the queries they read rather than copying rows, so
the shared data is untouched and the copy is not a data export. And it is an ordinary `manual`
revision rather than a new kind: the revision vocabulary is pinned by a `CHECK` constraint, and a
sixth kind would need a migration to label history nobody filters on. A viewer may adopt one, because
it writes only their own interface.

**ADR-29 — A display name is a label on your own row, not an identity.** Every guest row was named
`Guest 9F3C` from its device id and could never change it, so the roster, the activity feed, the
audit sentences and ADR-28's picker (`Started from Guest 2A7B's layout`) identified people by a
derived id; a person could only be named while claiming an account, and only if the sign-up form's
optional field was filled. `PATCH /api/me` now rewrites `users.name` for the caller alone. The body
is a name and nothing else — there is no user id to substitute — so the route cannot be pointed at
another row, and `updateUserName` keeps `is_system = 0` in its `WHERE` so the shared workspace's
owner row stays out of reach. A member can rename themselves; an admin cannot rename anyone else.
That is deliberate: nothing keys off a name (invariant 5), and a teammate overwriting the label
someone chose is worse than the convenience it buys. Validation normalizes before it stores —
control characters become spaces, runs of whitespace collapse, the result is trimmed and capped at
40 characters — and a blank name is refused rather than replaced by a generated one, because a silent
fallback would make the field look as if it saved. Nothing else moves: the id, the device cookie,
memberships, interface documents and revisions are untouched, so signing in later still claims the
same row and the layout follows it. Audit events keep the name they snapshotted when they were
written (ADR-23): the trail should say what the actor was called at the time. Rejected: a
per-workspace `display_name` table (a second name to reconcile with the one the sign-up form
already writes) and rename-by-admin (above). The cost is that two members may choose the same
label, which the roster's `You` marker and the audit timestamps make survivable.

**ADR-30 — A failure logs one line with a reference a person can quote.** A 500 on the public tester
link was a dead end: `withApi` answered "Something went wrong on our side." and the only server trace
was whichever `console.error` happened to run, with no route, no reference and no agreement with the
response. The deployment already keeps a durable log — Docker's stdout, Render's log stream — so the
fix is a shape, not a service. `lib/log.ts` writes one JSON object per failure with a generated
`req_` reference, the scope, the HTTP method and path, the status, the message and the stack.
`withApi` mints the reference, runs the handler inside an `AsyncLocalStorage` so a deeper module's
line (the assistant pipeline, for example) carries the same one, returns it in `x-request-id`, and
appends `Reference: req_…` to every 5xx message. Server actions log their unexpected failures and
put that reference in the form error; the error screen labels Next's digest as a reference. Rejected:
an APM or logging SaaS (a second account, a network dependency and a data-processing surface for a
single-container SQLite app), a database table (the failure may be the database), and stack traces
in the response (invariant 9: never leak internals — the reference is the only extra). The cost is
that the trace lives only as long as the host's log retention; `audit_events` remains the durable
record of changes, and this trail is for the reporting window.

## 10. Request flows (concrete)

**Sign up / sign in** → the `/sign-in` form actions check both credential budgets (email and network)
→ `claimAccount` writes credentials onto the current guest row and clears `device_id`, or
`authenticate` finds the row by email → a session token is minted, stored as a hash and set as
`kanso_session` → redirect to `/dashboard`, where `getViewer()` resolves the account. Sign-out revokes
the session, expires the cookie and revalidates the layout, so the next render is a guest rather than
a cached account view.

**Open an app** → `requireGuest` → `requireAppAccess` (403/404 boundary) → `loadInterface`
(fork from base definition on first visit, record `init` revision) → load tasks/notes/activity/
history/members → render.

**Visual edit** → client `PATCH /api/apps/:id/interface` with operations → server re-checks
membership → `applyInterfaceOperations` → engine validates + normalizes → revision written →
response document replaces canvas state.

**AI change** → `POST /api/apps/:id/ai` → budget → provider or planner → `applyOperations`
(validates the *whole* result before it exists anywhere) → audit row → response proposal →
client previews locally → `POST /api/apps/:id/ai/apply` → stale-base check → revision `ai` →
status `applied` → refreshed document.

**Share** → every guest browser resolves to a membership row on first visit (the workspace is owned by
a system identity, so each guest joins as an admin and no browser can orphan it) → the shared
workspace lists the app in their dashboard, and their first open forks the base interface.
`PATCH /api/apps/:id/members` changes roles behind an admin check.

**Rename yourself** → `PATCH /api/me { name }` → same-origin guard → `requireApiGuest` → the row is
the caller's, resolved from the cookie and never from the body → normalize (control characters to
spaces, whitespace collapsed, trimmed, 1–40 characters) → `UPDATE users SET name` → the sidebar,
roster, layout picker and activity feed read the new label on their next render, and past audit
events keep the name they recorded (ADR-29).
