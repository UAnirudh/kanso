# The tester link is live again, and a failure on it now carries a reference

2026-12-09 · agent: codebuff · task T-059 · relates to T-002, T-058

## Why

The public tester link was dead (`curl` → `000`). The `kanso` container was healthy on
`127.0.0.1:3211`, so the tunnel was the problem: cloudflared was not running and was not on `PATH`.
This run brought back a URL a tester can open, and checked that a failure *through that URL* shows
a reference (T-058) that matches one line in the container log.

## What changed (files, and why)

- No application code changed. The Docker image already carries T-058 (`851a67f`).
- cloudflared **2026.12.0** installed to `C:\Users\uanir\bin\cloudflared.exe` (releases download,
  `cloudflared-windows-amd64.exe`). It is not added to `PATH`; call it by full path.
- Tunnel: `~/bin/cloudflared.exe tunnel --url http://127.0.0.1:3211 --no-autoupdate --protocol http2`,
  log `/tmp/cloudflared.log`. `--protocol http2` is the pin from `2026-12-04-beta-prep.md`: QUIC to
  the edge timed out on this network before.
- `agents/tasks.md` row T-059, `agents/log/README.md` index row.

**Current public URL: `https://pat-project-chi-seminars.trycloudflare.com`**

The first host of this run, `https://fixtures-give-edit-definition.trycloudflare.com`, was
**revoked by Cloudflare** at 13:05 UTC on 2026-12-09: cloudflared logged
`ERR Register tunnel error from server side error="Unauthorized: Tunnel not found"` and every request
to it answered `000` while the container stayed `Up (healthy)` and `127.0.0.1:3211/api/health`
answered `200`. Killed the process, started a new quick tunnel with the same command, and the new
host answered `200` on `/api/health`. This is the documented failure mode (T-055, T-059, and the
`2026-12-04-beta-prep.md` note that the edge retires old hostnames) — and the reason item 2 below
is now a scheduled check rather than a paragraph.

The hostname is per launch. A restart prints a new one. The tester guide lives outside this repo,
so its URL line was not edited here — it needs the line above pasted in.

## Commands run, and their result

Docker: the daemon was stopped; Docker Desktop was started, and the existing `kanso` container came
back healthy on `0.0.0.0:3211->3000/tcp` (same `kanso-data` volume).

| Check | Result |
| --- | --- |
| `curl $U/api/health` | `200` `{"ok":true,"db":"up"}`, `cache-control: no-store`, HSTS, CSP, `x-frame-options: DENY`, Referrer and Permissions policies |
| `curl $U/` | `307` (identity mint) |
| `curl -L $U/dashboard` | `200`, ends on `/dashboard` |
| `curl $U/nope` | `404` |
| `PATCH $U/api/me` `{"name":"Probe"}` with a tunnel-minted cookie | `200` (the write path works through the proxy) |

### The 5xx proof, through the public URL

Holding a write lock is the one way to make the deployed app fail without editing data. Inside the
container, `node -e` opened `better-sqlite3` on `/var/data/kanso.db`, ran `BEGIN IMMEDIATE`, waited
27 s and rolled back. During that window:

```
PATCH https://fixtures-give-edit-definition.trycloudflare.com/api/me
→ 500 in 5.17 s
  x-request-id: req_2ebfee5c
  {"error":"Something went wrong on our side. Reference: req_2ebfee5c.","requestId":"req_2ebfee5c"}
```

and the matching line in `docker logs kanso`:

```
{"level":"error","at":"2026-12-09T01:06:45.592Z","scope":"api","requestId":"req_2ebfee5c",
 "method":"PATCH","path":"/api/me","status":500,
 "error":{"name":"SqliteError","message":"database is locked","stack":"SqliteError: database is locked\n…"}}
```

So a tester can quote `req_2ebfee5c` and one `docker logs kanso | grep req_2ebfee5c` finds the
route, the status and the stack. The lock was released by the rollback; nothing was written.

### Cleanup

The identity probe created one guest row (`usr_a1b58e8d535a4d21a040`, users 3 → 4). It was deleted
afterwards: **users 3, workspaces 1, apps 0**, `/api/health` `{"ok":true,"db":"up"}`.

## Not verified

- Lifetime of the URL: a Cloudflare **quick** tunnel is revoked periodically and dies with this
  machine or a reboot. No restart loop or service was installed.
- The durable URL (Render blueprint or a named tunnel) — T-002, needs the owner's login.
- Any tester-facing page copy was not re-read this run; the image is the one checked on 2026-12-07
  plus T-058.

## Next action

Paste the URL above into the tester guide. If the link dies, restart with

```bash
"$HOME/bin/cloudflared.exe" tunnel --url http://127.0.0.1:3211 --no-autoupdate --protocol http2 > /tmp/cloudflared.log 2>&1 &
grep -o 'https://[a-z-]*\.trycloudflare\.com' /tmp/cloudflared.log | head -1
```

then check `/api/health` on the new host. The real fix for the recurring URL change is T-002.

## Ranked beta-readiness follow-ups (scoped, not started)

1. **A durable URL (T-002).** Two dead links in five days. The quick tunnel is the top beta risk
   because it fails without warning and the fix needs the owner's login.
2. **A deployed smoke check on a schedule.** `curl` the public URL's `/api/health`, `/dashboard` and
   the sign-in page every 15 minutes and alert on non-200. Without it a dead tunnel or a stale image
   is found by the tester, not by us — T-055 was exactly that, three days late.
3. **An invite gate on the public URL.** The URL is open to anyone with the link: guest identity is
   minted on first visit, and the AI budget is the only ceiling. A one-field code check in
   middleware, keyed from an env var, makes the beta a beta.
4. **A verified backup of the live volume.** `npm run db:backup` exists but nothing schedules it on
   the container. A nightly `VACUUM INTO` plus a restore check makes one tester's bad import
   survivable.
5. **Retention (T-056).** Tombstones never leave, and **Recently deleted** stops at 20, so old
   deletes are unrecoverable from the UI while still on disk. Beta needs a stated window and an
   empty-trash path.
6. **First-run activation.** A new tester lands on an empty dashboard with no example. One seeded
   example application, or a "start from a template" call to action, decides whether the first
   session produces anything worth reporting.
7. **"Report a problem" inside the app.** The reference exists but nothing shows it in a way a
   tester can copy, except the error copy itself. A one-button copy of the current page and
   `req_…` turns a report into a grep. Depends on 1 and 2 to be useful.
8. **Phone visual baselines.** The e2e suite pins 14 desktop pictures; T-049/T-050 fixed phone
   layout by measurement only, so a phone regression is invisible until someone looks.
