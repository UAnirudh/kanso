# Protection moved to a ruleset, so the drift check can see the settings

- Date: 2026-11-29
- Agent: codebuff
- Task: T-029
- Branch: `agent/protection-ruleset`

## Goal

T-028 committed the four settings and failed on drift, but the workflow's own `github.token`
verified only `enforce_admins` of them: the classic protection endpoint needs Administration read,
which a workflow token cannot be granted, so `strict`, force pushes and deletions printed as
UNVERIFIED on every scheduled run. Moving protection into a ruleset puts the same gates on an
endpoint anyone with read access can see.

## Changed

- GitHub settings: ruleset `main-protection` (id `28351652`, active, targeting `refs/heads/main`,
  empty bypass list) now carries `deletion`, `non_fast_forward` and `required_status_checks` — the
  five contexts pinned to app `15368` with `strict_required_status_checks_policy`. Classic branch
  protection on `main` is off, so the posture is described in one place.
- `agents/protection.expected.json` — adds `ruleset {name, enforcement}`; the contexts, app id and
  four settings keep their meaning.
- `scripts/protection-drift.mjs` — reads `/rules/branches/main` (the effective rules) instead of
  the classic endpoints, and additionally fails when the named ruleset is missing, not `active`,
  or joined by a second one targeting the branch, and when classic protection is switched on
  again.
- `.github/workflows/protection-drift.yml` — same trigger and permissions; comments say which
  values a read token can see and why the posture is a ruleset.
- `AGENTS.md` §7 — the protection and drift paragraphs describe the ruleset, the one remaining
  blind value, and how to change the posture deliberately.
- `agents/tasks.md` — T-029 row. `agents/log/README.md` — index row. This entry.

## Verified

- Before: `/branches/main/protection` → 200 with `strict: true`, five checks at `app_id: 15368`,
  `enforce_admins.enabled: true`, force pushes and deletions disabled; `/rulesets` → `[]`;
  `/rules/branches/main` → `[]`.
- `POST /rulesets` → **201**, `bypass_actors: []`, rules `deletion`, `non_fast_forward`,
  `required_status_checks`. `/rules/branches/main` then returned `strict: true` and the five
  contexts at `integration_id: 15368` — the rules apply before anything was removed.
- `DELETE /branches/main/protection` → **204**; `/branches/main` reports `protection.enabled:
  false`, `GET /branches/main/protection` → **404**, and `/rules/branches/main` still returns the
  three rules.
- `node scripts/protection-drift.mjs` with an admin token → exit **0**:
  `ruleset: "main-protection" (active) — 0 others targeting main`, `classic protection: off`, and
  `OK: … 4 of 4 settings verified`.
- Negative cases, the same script in a temp copy with a modified expected file (the script resolves
  the file relative to itself, so no code changes were needed): `strict: false`,
  `allowForcePushes: true`, `allowDeletions: true`, `enforceAdmins: false`, a dropped context, an
  extra context, `appId: 1`, the wrong ruleset name and `enforcement: "evaluate"` — each exit **1**
  with its own message, e.g. `FAIL: setting allowForcePushes: expected true, live false` and
  `FAIL: ruleset "main-protection" is active, expected evaluate`. The `enforceAdmins: false` case
  is what proves the bypass list is actually read rather than passed over.
- Half-migrated state, live: put a classic protection rule back (`PUT` → 200) with the same five
  contexts → the script printed `classic protection: enabled (must be off)` and
  `FAIL: main still has classic branch protection enabled`, exit **1**; then `DELETE` → **204**,
  `/rules/branches/main` unchanged, and the admin run went back to `4 of 4`, exit **0**.

## Not verified

- `enforceAdmins` still cannot be read by `github.token`: GitHub omits `bypass_actors` for a
  caller without write access to the ruleset, so CI reports **3 of 4** settings — `strict`, force
  pushes, deletions, plus the contexts and the pin — and prints `enforceAdmins` as UNVERIFIED. A
  `PROTECTION_TOKEN` secret with ruleset write access is the only way to close it from CI.
- The workflow's own token has not run against the new state yet; that happens on this pull
  request, which touches all three self-test paths.
- No pull request was deliberately opened with a failing check to watch the ruleset block a merge.
  The gates bind because the merge that lands this change must first pass the five contexts.
- No `typecheck`, `test`, `build` or `test:e2e`: the change is a JSON file, a script importing only
  `node:fs`, comments and Markdown. `node --check scripts/protection-drift.mjs` was run.

## Next step

Confirm the `protection drift` job on this pull request prints `3 of 4 settings verified` with
`enforceAdmins` the only UNVERIFIED value, then merge. If the repository should close that last
gap, add a `PROTECTION_TOKEN` secret with write access to the ruleset.

## Open questions

- A ruleset can also require a pull request before merging, which classic protection here did not.
  Not added — it would change the posture, not preserve it.
- The list endpoint (`GET /rulesets`) returns summaries without `conditions` or `bypass_actors`;
  both need the single-ruleset `GET`. The script fetches each branch ruleset in full for that
  reason, and it cost a wrong first run to find out.
