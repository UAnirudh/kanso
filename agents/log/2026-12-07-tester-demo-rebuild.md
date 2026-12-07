# Rebuilt the public tester link on current main

2026-12-07 · `agent/demo-handoff` · T-055

## What was found

The tester link (`trycloudflare` quick tunnel → `127.0.0.1:3211`) answered `200`, but it was a Docker
container built three days earlier: its sign-in page still said "Generation uses the local planner",
so every fix from #58 onward — the dashboard phone layout, the phone calendar, the provider wording,
the panel copy — was missing from the one URL a beta tester actually opens. The tunnel was healthy;
the artifact behind it was stale.

## What was done

- `docker build -t kanso .` on `main` at `940976c` (the build ran `next build`; new image
  `3bf4668…`).
- `docker rm -f kanso`, then the container recreated with the same shape as before:
  `--restart unless-stopped -p 3211:3000 -v kanso-data:/var/data -e DATABASE_PATH=/var/data/kanso.db`.
  The named volume was kept, so the tester data is the same database: 3 users, 1 workspace, 0 apps,
  0 records before and after, and the boot log reads `0 migration(s) applied, 7 total`.

## Verified

Against the deployed artifact (local container and the public URL):

- `/sign-in` renders "Generation uses the built-in plan engine." — no "local planner" anywhere.
- An independent audit ran the same image on a second port with no volume and drove it in Chromium:
  dashboard ("Plan engine" chip, "A working workspace with real tasks…"), assistant panel at rest
  ("Plan engine", no "component schema"), after a request ("Planned by the built-in plan engine…",
  footer "Plan engine · 2ms"), canvas footer ("Checked before saving · versioned"), metrics ("Since
  Nov 7, 2026 · read-only"). Rendered text grepped for `GROQ|API key|.env|component schema|validated
  schema|local planner|rule planner|PRD target|api/metrics` → clean on all four surfaces.
- 390 px on that build: `scrollWidth` 390, calendar chips 7 px with full `aria-label`s, assistant
  panel inside the viewport; generate → proposal ran with zero console errors and zero failed
  requests.
- Public URL: `/` 307, `/sign-in` 200, `/nope` 404 with "This application isn't available" in the
  HTML, `/api/health` 200; HSTS, CSP, X-Frame-Options, Referrer-Policy and Permissions-Policy present.
- The tester guide artifact now names the engine "Plan engine", matching the UI.

## Not done, and why

- The URL is still a Cloudflare **quick** tunnel: it is revoked periodically and dies with this
  machine. The durable fix is the Render blueprint (`render.yaml`, T-002) or a named tunnel, both of
  which need the owner's dashboard login.
- Nothing was deployed to Render from here.

## Next

Apply `render.yaml` in the Render dashboard (T-002), or attach a named tunnel, and put that URL in the
tester guide instead of the quick tunnel.
