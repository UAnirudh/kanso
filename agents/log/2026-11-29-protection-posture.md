# Protection posture: a settings change cannot weaken main quietly

- Date: 2026-11-29
- Agent: codebuff
- Task: T-028
- Branch: `agent/protection-posture`

## Goal

T-027's drift check compared required contexts and nothing else. The four settings that decide
*how* those contexts bind — `strict`, `enforce_admins`, force pushes, deletions — lived only in
GitHub's settings. A click in the UI could turn `strict` off, or allow force pushes to `main`, and
every check would stay green: the gates would still be listed, the next pull request green against a
stale base would merge again, and nothing would say so. They were also the only copy of those
settings, so a restore would have had to guess them. This session commits the whole posture as a
file and fails the check when live protection differs from it.

## Changed

- `agents/protection.expected.json` (new) — the branch, the five contexts with their app pin
  (`15368`) and the four settings: `strict: true`, `enforceAdmins: true`,
  `allowForcePushes: false`, `allowDeletions: false`. It is both the assertion and the record to
  restore from.
- `scripts/protection-drift.mjs` — now compares live protection against that file, not only
  contexts against jobs:
  - an expected context no longer required (a gate was removed) fails;
  - a context required but missing from the file fails (a gate was added unrecorded);
  - a context not pinned to the app id in the file fails;
  - each of the four settings fails with `expected X, live Y` when it differs.
  It still checks both directions against `ci.yml`'s latest push run, and ruleset-required contexts
  are unioned in so a ruleset addition also fails until recorded.
- `.github/workflows/protection-drift.yml` — passes `PROTECTION_TOKEN` when the repository has one,
  and the `pull_request` paths filter now includes `agents/protection.expected.json`, so editing the
  contract runs the check on that pull request.
- `AGENTS.md` §7 — the drift paragraph says what the file pins and how to change it deliberately.
- `agents/tasks.md` — T-028 row. `agents/log/README.md` — index row. This entry.

## Verified

- Live protection read with an admin token: `/repos/.../branches/main/protection` → **HTTP 200**,
  with `enforce_admins.enabled: true`, `allow_force_pushes.enabled: false`,
  `allow_deletions.enabled: false`, `required_status_checks.strict: true` and five `checks` at
  `app_id: 15368`. Matches the file.
- With that token, `node scripts/protection-drift.mjs` → exit **0**; prints `live from: protection
  endpoint (Administration read)`, the five contexts, the five reported job names, the expected
  line, and `OK: … 4 of 4 settings verified`.
- Negative cases, run against the same script in a temp directory with a modified copy of the
  expected file (the script resolves the file relative to itself, so no code changes were needed):
  - `strict: false` → exit **1**, `FAIL: setting strict: expected false, live true` — i.e. the live
    value is the one that wins, so a quiet weakening in the UI is the failure, not a corrupted file;
  - an extra context in the file → exit **1**, `FAIL: expected context "…" is no longer required`;
  - a dropped context → exit **1**, `FAIL: … requires "…", which agents/protection.expected.json
    does not record`.
  - `appId: 1` → exit **1**, `FAIL: required context "…" is not pinned to the GitHub Actions
    app (1)`.
- Why the read-only path exists at all: the branch endpoint
  (`GET /branches/main`, which `github.token` can read) returns exactly `enabled` and
  `required_status_checks` — no `enforce_admins`, no force-push or deletion flag. So CI with only
  `github.token` verifies contexts, the pin when visible, and `enforce_admins` via
  `enforcement_level: "everyone"`; the other three print an `UNVERIFIED` warning annotation.

## Not verified

- **The daily job cannot see three of the four settings without a token.** `github.token` has no
  Administration permission, so a `strict`/force-push/deletion change is caught by this script only
  when it runs with an admin credential (as it did locally). Closing that needs either a
  `PROTECTION_TOKEN` secret (Administration: read) or moving protection to a ruleset, which is
  readable with Metadata read — neither was done here.
- No setting was actually changed in the UI to watch the daily run go red; the negative cases above
  change the expected side instead, which exercises the same comparison.
- The workflow's own run exercised the `github.token` path (run **46303706248**): `live from: branch
  endpoint (no app pin, partial settings)`, then `::warning::strict (expected true),
  allowForcePushes (expected false), allowDeletions (expected false). Add a PROTECTION_TOKEN secret
  with Administration read to verify these.` and `OK: … 1 of 4 settings verified`. That is the blind
  spot below, measured rather than assumed.
- Nothing else ran locally: no `typecheck`, `test`, `build` or `test:e2e` — one JSON file, one
  script and comments changed, and the script imports only `node:fs`.

## Next step

Landed as #31 (`5568995`) with the five `ci.yml` checks and `protection drift` green, and `main`'s
push run green (`CI` 46304012056, five contexts, plus `pages`). What remains is the decision under
Open questions: a `PROTECTION_TOKEN` secret (Administration: read), or a ruleset migration, so the
daily run verifies all four settings instead of one.

## Open questions

- Ruleset migration would remove the blind spot without a secret, but it changes the protection
  mechanism itself; worth doing deliberately rather than as a side effect of this check.
