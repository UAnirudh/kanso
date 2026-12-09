# Kanso

An AI-native workspace where **each person's interface is generated for them** on top of the same
shared application. Data, permissions and business logic stay shared; layout, components and
styling are per-user, validated, versioned and reversible.

- Generate a working project workspace from a sentence.
- Ask for changes in plain language ("move my tasks left, add a progress chart right, dark mode").
- Preview the change, apply it, undo it, restore any earlier version, or reset to the generated layout.
- Rename or delete applications you no longer test with, from the dashboard.
- Teammates share the data but never each other's layout.
- Name yourself once, so teammates see you — not `Guest 2A7B` — in the roster and the layout picker.
- Create an account to carry your interface and role to another device; guests keep working
  without one.

Under the hood the assistant never writes code: it proposes typed operations against a validated
interface document, which the server checks, previews, applies and versions.

**Documentation site:** <https://uanirudh.github.io/kanso/> — static project docs only. GitHub
Pages cannot serve this application (no server runtime, no database); see [Deployment](#deployment).

## Working in this repository

Read [`AGENTS.md`](AGENTS.md) before your first edit: it is the contract for *how* to change things
(invariants, commands, the verification ladder, and the rules for several agents working at once).
`CLAUDE.md` points at it. Live coordination state lives in [`agents/`](agents/) — claim a row in
[`agents/tasks.md`](agents/tasks.md) before you start, and leave a dated handoff in
[`agents/log/`](agents/log/) when you finish.

## Quick start

```bash
npm install
cp .env.example .env.local     # optional: add GROQ_API_KEY for model-driven edits
npm run db:migrate             # creates .data/kanso.db and applies migrations
npm run dev                    # http://localhost:3000
```

Open the app — no account is required — describe an application, and you land in a working workspace. Each browser receives a private guest identity inside one shared workspace, so you should see the interface immediately. To use that identity on a second device, create an account from **Save this browser** in the header.

Requirements: Node.js 20.9+ (developed on Node 24), npm. No external services are required —
SQLite is local, and the interface assistant works without any API key.

**Use Node 20–24.** `better-sqlite3` 12.x ships no prebuilt binary for Node 25+, so `npm install`
fails there while compiling the native module. Node 24 is what the Docker image and the test suite
are verified on; `.nvmrc` pins it, so `nvm use` selects the right runtime.

## Environment

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `DATABASE_PATH` | no | `.data/kanso.db` | SQLite file path (relative to the project or absolute) |
| `GROQ_API_KEY` | no | — | Enables model-driven interface edits (server-side only) |
| `GROQ_MODEL` | no | `qwen/qwen3-32b` | Any Groq-supported chat model id |
| `GROQ_BASE_URL` | no | `https://api.groq.com/openai/v1` | OpenAI-compatible endpoint |
| `AI_RATE_LIMIT_PER_MINUTE` | no | `8` | Per-user AI edit budget |
| `AI_DAILY_TOKEN_CAP` | no | `0` (off) | Global daily model-token ceiling; the assistant returns 503 once the day's tokens reach it |
| `AI_TIMEOUT_MS` | no | `25000` | Upstream request timeout |
| `NEXT_PUBLIC_APP_URL` | no | `http://localhost:3000` | Public origin used in docs/cookies |

**Model note:** Groq does not offer "Qwen 3.7". The verified Qwen ids are `qwen/qwen3-32b`,
`qwen/qwen3.6-27b` and `qwen/qwen3.8-27b`; the default is the stable `qwen/qwen3-32b`. Any other
Groq model id works via `GROQ_MODEL`. Without a key the assistant uses a deterministic rule planner
and says so in the UI — it never pretends to be a model.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server |
| `npm run typecheck` | `tsc --noEmit` (strict) |
| `npm test` | Vitest unit suite (engine, planner, validation, accounts, sessions, credential and generation budgets, replayed model path) |
| `npm run e2e:setup` | One-time browser setup: Chromium plus its system libraries, no root needed |
| `npm run test:e2e` | Playwright acceptance, axe accessibility and visual-regression suites, every page of both generated templates in both themes (starts its own server on :3100 with a fresh DB) |
| `npm run db:migrate` | Apply pending SQL migrations |
| `npm run db:reset` | Delete the local database (schema rebuilds on next request) |
| `npm run db:backup` | Write a verified snapshot of the database to `backups/` (append `-- <dir>` for another destination) |
| `node scripts/shots.mjs` | Screenshot the running app to `screenshots/` for visual QA |
| `node scripts/ai-provider-check.mjs` | Provider error-path check (uses an invalid key against a local server) |
| `node scripts/check-tester-url.mjs` | Probe the public tester link — `/api/health`, `/dashboard` after the identity redirect, an unknown path — and exit non-zero with the URL when it does not answer (also runs every 15 minutes in CI) |

The Playwright suite needs the browser installed once: `npm run e2e:setup`. The script
checks the Node version, downloads Chromium, and on Linux extracts the libraries Chromium needs
(`libnss3`, `libatk`, fonts, …) into `~/.cache/kanso-e2e-deps` when they are missing — Playwright's
own `install-deps` requires root, this does not. `npm run test:e2e` sources that environment
automatically. Set `KANSO_E2E_DEPS` to put the prefix somewhere else.

## How personalization works

1. **Document** — `lib/interface/types.ts` defines a JSON interface: theme, accent, density,
   navigation, pages, and components with typed props and a 12-column layout.
2. **Catalogue** — `lib/interface/catalog.ts` defines the ten approved components, their Zod prop
   schemas (with defaults), span bounds, data-binding allowlists and accessibility contracts.
3. **Operations** — `lib/interface/operations.ts` is the complete vocabulary (14 operations) the
   assistant or visual editor may use.
4. **Engine** — `lib/interface/engine.ts` applies operations atomically, strips unsupported props,
   repairs older documents, enforces limits and packs layouts without overlap.
5. **AI** — `lib/ai/prompt.ts` builds the context; `lib/ai/provider.ts` calls Groq with timeouts and
   bounded retries; `lib/ai/pipeline.ts` validates, repairs once, stores a proposal and only
   applies after an explicit user action, with a stale-base check. The preview also diffs the
   current document against the proposal, so added, removed, renamed, moved and restyled
   components are listed before Apply.
6. **Storage** — one document per `(app, user)` plus append-only revisions; undo and restore are
   new revisions, so recovery is itself recoverable.
7. **Borrowing a layout** — a new member no longer has to start from the generated default:
   `GET /api/apps/<id>/layouts` lists the members who have opened that application and
   `POST` adopts one by member id. The copy is a new revision of the caller's own document (labelled
   `Started from <name>'s layout`), so it is undoable, viewers may use it, and the shared records are
   never copied. There is no live link: the author's later edits do not follow (ADR-28).

## Project layout

```
app/                    routes: dashboard, workspace, API handlers, server actions
components/workspace/   shell (sidebar, top bar), assistant panel, history, dialogs
components/workspace/render/  surface canvas, registry, the ten component views
lib/interface/          types, catalogue, operations, engine, store, service, templates, controls
lib/ai/                 provider adapter, prompts, local planner, pipeline
lib/identity.ts · lib/client-origin.ts  identity resolution, cookie options, caller origin
lib/repo/               SQL data access (guests, accounts, workspaces, apps, records, ai, budgets)
lib/services/           application generation, per-app export
migrations/             SQL schema
tests/ · e2e/           Vitest unit tests · Playwright acceptance tests
scripts/                migrations, reset, backup, screenshots, provider check
PRD.md · ARCHITECTURE.md · IMPLEMENTATION_PLAN.md
AGENTS.md · CLAUDE.md · agents/   the agent contract, its pointer, and the shared task board + handoff log
```

## Accounts, sessions and budgets

Guests stay the default: no sign-up is needed to use the workspace. Creating an account **claims the
browser's guest in place**, so the membership, personal interface documents and revisions it already
has stay attached to the same user id — nothing is copied. From then on a session cookie resolves that
identity on any device, so the role and the layout follow the person rather than the browser.

- Passwords are hashed with scrypt (`node:crypto`, per-hash salt, constant-time compare). Only
  SHA-256 hashes of session tokens are stored, with a 30-day expiry and pruning on sign-in.
- Signing out revokes the session and expires the cookie; because a claimed row no longer carries a
  device id, that browser returns as a fresh guest.
- **Your name** is a label on your own row, chosen in **Members → Your name** (guests included). The
  roster, the layout picker, the activity feed and the audit trail read it; nothing keys off it, so
  another member can pick the same one, and a request can only ever rename the caller (ADR-29).
- Credential attempts share the `rate_limit_events` sliding window: **5 sign-ins per email and 20 per
  network per 15 minutes**, **3 sign-ups per email and 20 per network per 15 minutes**. Attempts are
  counted before the password is checked, and the network key is a SHA-256 hash, so no IP addresses
  are stored.
- Application generation has its own budget in the same table: **5 new applications per browser
  identity per 15 minutes**. The sixth attempt answers 429 and writes nothing — no application,
  records, interface or revision. The bucket is keyed by identity, not network, so a shared office
  does not exhaust one address's allowance.
- The per-network budget depends on a proxy that sets `x-forwarded-for` (or `x-real-ip`); requests
  with neither header share one `unknown` bucket.

There is no password reset, email verification or account deletion yet, and sign-in is not
captcha-protected.

## Roles

Every browser that opens the deployment joins the shared workspace automatically, so there is no
invite step and no owner to appoint. A signed-in account is the same membership row, so its role
follows it to any device. The workspace is owned by Kanso itself, not by a browser, and
every guest joins as an `admin` — so clearing one browser's cookie can never leave the workspace with
nobody able to manage it, and a stale guest can still be retired from the roster. `owner` / `admin`
manage members and settings · `member` edits tasks and notes · `viewer` reads only. **Interface customization is available to every role** and is always scoped to the person
doing it — a viewer can rearrange their view but cannot write data, and cannot affect anyone else.

## Recovery

Deleting a task or note no longer removes the row: it records `deleted_at` and `deleted_by`, and
the live task list, dashboard counts and activity feed filter it out. **Recently deleted** in the
version-history drawer restores the same row at its original position, for any editor — so a
teammate can undo an accidental delete after a reload, not just in the tab that made it. A
deleted person's name disappears from the line, but the row stays restorable. Nothing is purged
automatically yet; deleting a whole application is still a hard cascade, and its recovery is the
snapshot/export path (T-009). The version list now explains itself too: each entry expands to
its component-level delta against the version before it, using the same diff as the assistant
preview, so a restore is chosen from what it changed rather than its label alone.

## Administration history

Renaming or deleting an application, changing a role and removing a member are recorded in
`audit_events` and shown to admins as **Recent admin changes** in the Members dialog. The same
trail is available at `GET /api/apps/:id/audit`; members and viewers get 403. Events are
append-only and keep a snapshot of the actor and target names, so they survive the application or
membership they describe.

## Metrics

`/metrics` is a read-only page for AI spend and proposal quality, linked from the dashboard.
The same numbers are available as JSON at `GET /api/metrics`; both read through `loadAiMetrics`,
and the JSON route needs the device cookie like every other API route and answers
`cache-control: no-store`.

- `spend` is **global** — today's tokens against `AI_DAILY_TOKEN_CAP`, the budget that can start
  refusing requests — because the cap is not per workspace.
- `proposals` covers the last 30 days across the workspaces this browser belongs to. Acceptance
  is PRD §8's **applied without retry ÷ decided**: a preview still waiting for a decision is not
  a rejection, so pending stays out of the denominator, and an applied proposal followed by
  another request from the same browser for the same app within 10 minutes counts as a retry
  rather than an acceptance.
- `latencyMs`, `timeToFirstPersonalizationMs` and `tokens` use the same window and scope: p50/p95
  request latency, the median from a browser's first open (its `init` revision) to its first
  applied assistant change, and tokens per proposal and per applied change. The local planner
  records zero tokens, so a key-less run shows real acceptance and latency with zero spend.

## Reporting a failure

Every unexpected failure writes one JSON line to the server's output — `docker logs kanso`,
Render's log stream, or the terminal running `npm start` — with a `requestId`, the HTTP method and
path, the status, the message and the stack. A 5xx response carries the same id as `x-request-id`
and ends its message with `Reference: req_…`; a server action that fails puts the reference in the
form's error. A tester only has to send that reference:

```bash
docker logs kanso | grep req_9f3a1c2b
```

Nothing leaves the host: no third-party service and no database write, so the reference matches a
line in the log the platform already keeps. How long that line survives is the host's log retention,
not the application's — `audit_events` remains the durable record of changes.

## Testing

```bash
nvm use                       # Node 24 via .nvmrc
npm run typecheck
npm test
npm run e2e:setup             # once: Chromium + its system libraries
npm run test:e2e
```

The Vitest suite includes `tests/model-path.test.ts`: it starts a local OpenAI-compatible server,
points `GROQ_BASE_URL` at it and replays recorded chat-completion bodies from `tests/fixtures/ai/`,
so the model adapter, its one repair attempt and the apply path run deterministically without a
key. A recording says nothing about Groq's live latency or current output;
`node scripts/ai-provider-check.mjs` remains the key-backed check.

`e2e:setup` is idempotent and reports what it installed. It refuses to run on Node 25+ with an
explanation rather than failing later inside the native SQLite build.

The acceptance suite (`e2e/acceptance.spec.ts`) covers: guest identity minting,
application generation, task creation and persistence across reload, the natural-language change
with preview and apply, interface persistence across re-navigation, a second browser with its own
interface over the same shared data, viewer role enforcement at the API, version restore, undo,
mobile layout and assistant behaviour, recovery after the first browser clears its cookie, plus a
separate spec for cookieless requests, the health endpoint, the absence of an owner row and role
boundaries.

`e2e/accessibility.spec.ts` and `e2e/visual.spec.ts` walk every page of both templates in both
themes. The visual gate compares each page against a baseline in `e2e/visual.spec.ts-snapshots/`;
baselines are rendered by the same `mcr.microsoft.com/playwright:v1.65.1-noble` image the `e2e`
job uses, so the spec skips on other platforms. Regenerate them inside that image with
`npx playwright test e2e/visual.spec.ts --update-snapshots`. The suite pins the server and browser
clock to one instant (ADR-17), so generated due dates and the calendar month cannot move a
baseline. A page may differ by at most 32 pixels, and the visual spec pins the guest identity so
the activity feed's names are compared rather than drifting between runs (ADR-19).
`e2e/accessibility-states.spec.ts` audits the dialogs, the assistant's pending preview,
and the phone canvas, navigation sheet and assistant at the same threshold (ADR-18).

## Deployment

The repository ships a production image (`Dockerfile`) and a Render Blueprint (`render.yaml`) that
attaches a persistent disk, so guest identities, workspaces and interfaces survive deploys and
restarts.

### Deploy on Render (recommended: one click after connecting the repo)

1. Open the Render Dashboard → **New → Blueprint** and select the GitHub repository
   `UAnirudh/kanso`. Render reads `render.yaml` from the default branch.
2. Confirm the service it proposes: Docker build, `plan: 0.5c-512mb`, a 1 GB disk mounted at
   `/var/data`, `DATABASE_PATH=/var/data/kanso.db`, and `GROQ_API_KEY` as a prompted secret.
3. Click **Apply** / **Deploy Blueprint**. The first build takes several minutes: the image compiles
   `better-sqlite3` and runs `next build`.
4. If Render prompts for `GROQ_API_KEY`, you can paste it now or leave it blank. Both work — with no
   key the assistant runs on the labelled deterministic planner and says so in the UI.
5. When the service is live, open `https://<service-name>.onrender.com`. The first request creates
   and migrates the database, then generate a workspace. No sign-up is required: the first request
   assigns this browser a guest identity. Create an account from the header if you want to sign in
   from another device.

**Add or change the API key later:** service → **Environment** → add or edit `GROQ_API_KEY` →
**Save**. Render redeploys the service; the disk, and therefore all data, is untouched. Never put
the key in a `NEXT_PUBLIC_` variable and never commit it.

### Run the same image anywhere

```bash
docker build -t kanso .
docker run -d --name kanso -p 3000:3000 \
  -v kanso-data:/var/data \
  -e GROQ_API_KEY=... \
  kanso
```

The container applies migrations on start, serves on `$PORT` (default 3000) as a non-root user,
and keeps the database at `/var/data/kanso.db`. Mount `/var/data` or the data is lost when the
container is replaced. Without `GROQ_API_KEY` it runs the deterministic planner.

### What it costs, keeping data

| Host | Cheapest configuration that preserves data | Monthly |
| --- | --- | --- |
| Render | `0.5c-512mb` web service ($7) + 1 GB disk ($0.25/GB) | ~$7.25 |
| Railway | Hobby, $5 minimum usage; includes 5 GB volume | ~$5 |
| Fly.io | `shared-cpu-1x` 512 MB ($3.69) + 1 GB volume ($0.15) | ~$3.84 |

Free tiers do not keep data: Render's Free plan cannot attach a disk at all (ephemeral filesystem,
files lost on every deploy or restart), and Railway's free allowance caps volumes at 0.5 GB. Fly
states that invoices under $5 are waived, so the Fly configuration may cost nothing in practice —
treat that as a published policy to confirm, not a guarantee. Prices are the hosts' published
rates as of November 2026, excluding tax.

Only the Render blueprint is wired up here. On Railway or Fly you supply the same three things:
the image, a volume mounted at `/var/data`, and `DATABASE_PATH=/var/data/kanso.db`.

### Data notes

- The disk survives deploys, restarts and rebuilds. It is **not a backup**: nothing snapshots it
  or stores a copy off the host (see below to take one), and Postgres would bring managed backups.
- Run **one instance**. SQLite allows a single writer; a disk also pins the service to one instance.
- Deploys restart the service briefly; there is no zero-downtime swap with a disk attached.

### Backup, restore and export

`scripts/backup.mjs` copies the live database through SQLite itself (`VACUUM INTO`), so the copy is
consistent even while the server is writing — a plain file copy of a WAL database is not — and then
reopens it to prove it is readable: `integrity_check`, `foreign_key_check` and the row counts of the
users, applications, records and interfaces. It exits non-zero and prints the reason if any of that
fails, so a scripted backup fails loudly instead of leaving a file nobody can restore.

```bash
npm run db:backup                          # → backups/kanso-20261201T024500Z.db
npm run db:backup -- /mnt/backups          # any destination, e.g. the mounted Render disk or a share
DATABASE_PATH=/var/data/kanso.db npm run db:backup -- /mnt/backups   # a container or Render shell
```

Nothing schedules it: run it from cron, a systemd timer, or a step in your deploy pipeline, and
copy the files off the host. `backups/` is git-ignored.

**Restoring** a snapshot is deliberate, manual, and replaces everything:

1. Stop the app, so no process holds the file.
2. Check the snapshot before trusting it: `sqlite3 snapshot.db 'PRAGMA integrity_check;'` should
   print `ok` (the script already did this when it was written).
3. Keep the current file rather than overwriting it: `mv "$DATABASE_PATH" "$DATABASE_PATH.broken"`.
4. Copy the snapshot into place, and remove stale `-wal`/`-shm` siblings next to it, which belong
   to the old file: `cp snapshot.db "$DATABASE_PATH" && rm -f "$DATABASE_PATH-wal" "$DATABASE_PATH-shm"`.
5. Start the app. It applies any migrations the snapshot predates; rows newer than the snapshot are
   gone — that is what restoring means.

To get one application's data out as JSON instead, click **Export** on its card on the dashboard,
or use the export route, which needs the caller's identity cookie like every other API route:

```bash
curl -b 'kanso_device=<id>' http://localhost:3000/api/apps/<appId>/export > app.json
```

It returns `kanso.export.v1`: the application, its pages, every task and note, **your own**
interface document, the generated base every member starts from, and the revision summaries. A
teammate's layout is never in your export. It is a `Content-Disposition: attachment` download named
after the application, and a viewer may export their view read-only.

**Restoring an application from an export** creates a new application from the file; it never
overwrites the one it came from. The ids inside belong to the exporting database, so pages, tasks,
notes and the interface are written with new ones, the person importing becomes the author of
every record, assignee ids from the old database are dropped, and the restored app starts with a
single `init` revision. The exported base layout travels with the file, so the next member to open
it starts from the arrangement that was exported.

```bash
jq -n --slurpfile file app.json '{payload: $file[0]}' > import.json
curl -b 'kanso_device=<id>' -H 'content-type: application/json' \
  --data @import.json http://localhost:3000/api/apps/import
```

It answers `201` with the new application's id, its page keys, the number of records and any
repairs the interface needed. A viewer gets `403`, a malformed or oversized file `400` (six pages
and 500 records at most), and a restore spends the same five-applications-per-fifteen-minutes
budget as generating one.

The dashboard exposes the same pair without a terminal: **Export** on an application card downloads
the file (a viewer gets their own read-only view) and **Restore from file**, beside *Your
applications*, posts the download back and opens the restored app. The recipe below is the scripted
path, not the only one.

Serverless platforms such as Vercel are still not suitable as-is: `better-sqlite3` needs a local
writable file. Moving to Postgres first is the path (see ADR-1 — queries are confined to
`lib/repo/*`, documents become `jsonb`, placeholders change from `?` to `$1`).

### Verified vs unverified

Verified on this machine: `npm run build`, the migration step, and `next start` with an absolute
`DATABASE_PATH` and a custom `PORT`, including a real guest-identity → generate → reload flow against that
production server. Also verified: the Docker image build, a container run against a named volume at
`/var/data` (health 200, server as the unprivileged `kanso` user, real guest data written), data and
identity surviving `docker restart`, and `PORT=10000` being honoured so Render's injected port works.
**Not verified here:** the Render deployment itself (local image is arm64, Render builds amd64) and a
live Groq completion (no key on this machine).

## Known limitations

- **Single-node SQLite**: one writer, no horizontal scaling, and no managed backups —
  `npm run db:backup` writes a verified snapshot, but nothing schedules it or stores it off
  the host, and restoring is a manual file copy with the server stopped.
- **Model path unverified end to end**: the Groq integration is implemented and its error path is
  exercised, but this environment has no `GROQ_API_KEY`, so the acceptance suite runs through the
  labelled deterministic planner. A successful live completion is unverified here.
- **Application generation is template-constrained** (two templates) by design; it is not arbitrary
  software generation.
- **No continuous learning**: personalization comes from explicit requests and saved versions only.
- **Undo/restore** are snapshot-based; there is no operation-level redo stack or diff viewer.
- **A borrowed layout is a copy, not a link**: starting from a teammate's arrangement does not follow
  their later changes, and a member cannot save a layout to a shared gallery (ADR-28).
- **Guests are still cheap identities.** Without signing in, every browser joins one shared
  workspace automatically, so anyone with the URL can read and edit the shared data, and clearing
  cookies starts a new guest identity. The device cookie is an identity, not an authentication
  boundary; only a signed-in session is a credential.
- **Members can be browsers or people.** Removing a guest ends that browser's access, but it can
  rejoin with a fresh cookie; an account member can sign in again unless its password is changed.
  Removal prunes the roster but is not a security control. Names are self-chosen labels: nothing
  verifies one, and two members may choose the same.
- **No account recovery.** There is no password reset, email verification or account deletion, and
  sign-in has no captcha. Per-network throttling trusts `x-forwarded-for`/`x-real-ip`, so a proxy
  must set one of them.
- **A missing application redirects to its own 404.** `/apps/<id>` for an application that does not
  exist — or whose workspace this browser is not a member of — answers `307` to
  `/apps/<id>/unavailable`, where the 404 page renders into the HTML with a real `404` status and no
  application data (the API answers `403` for a non-member). The hop exists because Next 15 cannot
  put a `notFound()` screen into the served document, only into the payload a browser hydrates.
- CSV export, real-time collaboration, SSO and billing are not implemented.
