# Protection moved to a ruleset, so the drift check can see the settings

- Date: 2026-11-29
- Agent: codebuff
- Task: T-029
- Branch: `agent/protection-ruleset` — merged as `1ae4864` (PR #33)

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

## Landed

- PR [#33](https://github.com/UAnirudh/kanso/pull/33) merged as
  [`1ae4864`](https://github.com/UAnirudh/kanso/commit/1ae4864476278e8b739c832ad3d171c99e2c854d)
  at 2026-11-29T20:30:39Z (squash of head `5739c6f`), and its branch was deleted. `5739c6f` carried
  six green checks — the five `ci.yml` contexts and `protection drift`, every one from app `15368` —
  and the pull request sat at `mergeable_state: clean` until it was merged.
- The drift job on that pull request, run
  [46306562761](https://github.com/UAnirudh/kanso/actions/runs/46306562761), job `protection drift`
  green in 7 s (20:27:02Z → 20:27:09Z). Its log, verbatim:

  ```
  ruleset: "main-protection" (active) — 0 others targeting main
  classic protection: off
  ##[warning]enforceAdmins (expected true). GitHub hides these from a token without write access to the ruleset; add a PROTECTION_TOKEN secret with it to verify them.
  OK: 5 required contexts match the file and are all reported; every job required; 3 of 4 settings verified
  ```

  So `github.token` now reads `strict`, force pushes and deletions from the ruleset instead of
  printing three of four as UNVERIFIED, and `enforceAdmins` is the only gap left. The same text is
  published as a `warning` annotation on the pull request, titled "Protection posture partly
  unverified".
- The push run on `main` after the merge, run
  [46306903817](https://github.com/UAnirudh/kanso/actions/runs/46306903817) on `1ae4864`, exited 0
  with all five jobs green: `typecheck · test · build` (38 s), `schema upgrade from previous
  release` (17 s), `npm audit (high)` (9 s), `docker build · volume smoke` (100 s), `playwright
  acceptance` (117 s). The Pages deployment for the same commit,
  [46306903321](https://github.com/UAnirudh/kanso/actions/runs/46306903321), also succeeded, and
  the next merge to `main` (#30, `228ef96`) ran the five again on
  [46307576399](https://github.com/UAnirudh/kanso/actions/runs/46307576399) — green.
- Re-read live on 2026-11-30, after `main` had moved on to `4dbf032`: `GET
  /branches/main/protection` → **404** (classic is still off), and the script with an admin token →
  `rules on main: deletion | non_fast_forward | required_status_checks`,
  `classic protection: off`, `4 of 4 settings verified`, exit **0**.

## The ruleset refuses a red required gate

- Throwaway PR [#35](https://github.com/UAnirudh/kanso/pull/35), branch
  `agent/ruleset-blocks-red-gate` cut from `origin/main`, commit `763791c`. It adds one file,
  `lib/throwaway-gate-proof.ts`, containing
  `export const mergeProofSetting: number = "not a number";` — a deliberate type error and nothing
  else.
- The contexts reported, three green and two red: `schema upgrade from previous release` success,
  `npm audit (high)` success, `playwright acceptance` success, `typecheck · test · build` **failure**,
  `docker build · volume smoke` **failure** (the image runs `next build`, so it hits the same type
  error; the deps-stage trick from T-022 was not needed). No `protection drift` run: that workflow
  is path-filtered and this branch touches neither it nor the expected file.
- `GET /pulls/35` at that point: `state: open`, `mergeable: true`, `mergeable_state: blocked`,
  `merged: false`.
- `PUT /pulls/35/merge` with `{"merge_method":"merge"}` → **405**:

  ```json
  {
    "message": "Repository rule violations found\n\n2 of 5 required status checks are failing.\n\n",
    "documentation_url": "https://docs.github.com/rest/pulls/pulls#merge-a-pull-request",
    "status": "405"
  }
  ```

  The wording is the ruleset's, not classic protection's, and the count comes from its
  `required_status_checks` rule. `GET /pulls/35` afterwards: still `state: open`, `merged: false`,
  `merged_at: null` — the refusal is the merge, not a later correction.
- Closed unmerged (`PATCH /pulls/35 {"state":"closed"}` → `closed`, `merged: false`) and the remote
  branch deleted (`DELETE /git/refs/heads/agent/ruleset-blocks-red-gate` → **204**). `main` was left
  at `4dbf032`, the commit it had before the throwaway branch existed.

## Not verified

- `enforceAdmins` still cannot be read by `github.token`: GitHub omits `bypass_actors` for a caller
  without write access to the ruleset, so CI reports **3 of 4** settings — `strict`, force pushes and
  deletions, plus the contexts and the pin — and prints `enforceAdmins` as UNVERIFIED. A
  `PROTECTION_TOKEN` secret with write access to the ruleset is the only way to close it from CI.
- No scheduled run has executed since the merge; the first is 06:17 UTC. It runs the same job with
  the same token as run 46306562761, so it should print the same `3 of 4`.
- I did not re-enable classic protection and repeat the red-gate attempt to compare the two refusal
  messages. The half-migrated state above was checked with the drift script only, which fails on it.
- No `typecheck`, `test`, `build` or `test:e2e` for this entry: the change is a JSON file, a script
  importing only `node:fs`, comments and Markdown. `node --check scripts/protection-drift.mjs` was
  run.

## Next step

If the repository should reach 4 of 4 in CI, add a `PROTECTION_TOKEN` secret with write access to
the ruleset `main-protection` and confirm the next scheduled run prints `4 of 4`. Nothing else is
outstanding for T-029.

## Open questions

- A ruleset can also require a pull request before merging, which classic protection here did not.
  Not added — it would change the posture, not preserve it.
- The list endpoint (`GET /rulesets`) returns summaries without `conditions` or `bypass_actors`;
  both need the single-ruleset `GET`. The script fetches each branch ruleset in full for that
  reason, and it cost a wrong first run to find out.
- `GET /branches/main` reports `protected: true` while `/branches/main/protection` is 404: the flag
  covers rulesets now. Do not read it as classic protection coming back — the drift script is the
  check for that.
