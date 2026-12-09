# A dead tester link is caught by a schedule, not by a tester

- Date: 2026-12-09
- Agent: codebuff
- Task: T-060
- Branch: `agent/tester-url-check`

## Goal

The public tester link has died twice in one week — once because cloudflared was not running
(T-059), once because Cloudflare revoked the hostname — and each time the first person to find out
was a tester. Nothing in the repository could see it. This session adds a scheduled check that
probes the URL and goes red with the URL in the message.

## Changed

- `scripts/check-tester-url.mjs` — probes `/api/health` (must be `200` and report `db: "up"`),
  `/dashboard` (must end at `200` after the guest-identity redirect) and an unknown path (must be
  `404`). A failure exits `1` with one `::error::` line naming the URL. The URL comes from
  `TESTER_URL`, else an argument, else `agents/tester-url.txt`. The dashboard walk carries
  `set-cookie` values by hand: `fetch` follows redirects but keeps no cookies, so `/dashboard` →
  `/api/device` → `/dashboard` would otherwise loop forever. Cloudflare's 1033/530 pages are named
  as the cause.
- `.github/workflows/tester-url.yml` — `schedule` (`*/15 * * * *`), `workflow_dispatch`, and
  `pull_request` on the three files that can make the check wrong. Not a job in `ci.yml`: while the
  tester host is this workstation it fails whenever the machine is off, and `protection drift`
  requires the jobs in `ci.yml` to be exactly the five required contexts.
- `agents/tester-url.txt` — the current host, one line. A tunnel restart prints a new one, and this
  is the single edit (or set the repository variable `TESTER_URL` once T-002 gives a durable host).
- `tests/tester-url.test.ts` — pins each failure message, the edge hints, and the redirect walk
  against a throwaway loopback server: a cookie-gated `/dashboard` reaches `200`, a self-redirect
  is reported as a loop.
- `README.md` (scripts table), `AGENTS.md` §7 (the scheduled checks paragraph),
  `agents/tasks.md` (T-060), `agents/log/README.md` (index).

## Verified

| Command | Result |
| --- | --- |
| `node --check scripts/check-tester-url.mjs` | syntax ok |
| `node scripts/check-tester-url.mjs` | `checking https://pat-project-chi-seminars.trycloudflare.com (from agents/tester-url.txt)` — health `200 {"ok":true,"db":"up"}` in 629 ms, `/dashboard` `200` in 856 ms, `/no-such-page` `404` in 476 ms, `OK`, exit **0** |
| `TESTER_URL=https://fixtures-give-edit-definition.trycloudflare.com node scripts/check-tester-url.mjs` | the host revoked earlier in this run: health, dashboard and unknown path all `no answer (ENOTFOUND)`, `::error title=Tester link is down::…`, exit **1** |
| `node scripts/check-tester-url.mjs --x` | the switch is ignored and the file's URL is checked — no crash |
| copy of the script with no `agents/tester-url.txt` beside it | `No URL to check. …`, exit **2** |
| `npm run typecheck` | exit 0 |

Two bugs in the first draft were found by these commands and fixed: the loop detector fired before
the cookie-bearing retry (so a healthy deployment reported a loop), and a non-URL argument reached
`new URL()` and crashed the run.

## Not verified

- **No scheduled run has fired.** The `schedule` trigger cannot be observed from here; the
  `pull_request` trigger exercises the same job and steps, and the first cron run is the real proof.
- The check cannot see a stale image: T-055's failure was a `200` from a build three days behind
  `main`, and no response names the build.
- GitHub delays scheduled runs under load, so `*/15` is "about every fifteen minutes".
- While this machine is off the scheduled job fails by design. That is the signal, not a defect.

## Next step

Merge the pull request once its five `ci.yml` checks and its own `tester link answers` job are
green, then read the first scheduled run after the merge and confirm it passes.

## Open questions

Whether the beta should keep the link on this workstation (T-002's Render blueprint or a named
tunnel needs the owner's login) or run the check against nothing until it moves.
