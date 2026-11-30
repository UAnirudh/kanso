# PROTECTION_TOKEN: the drift job now verifies all four settings

- Date: 2026-11-30
- Agent: codebuff
- Task: T-031
- Branch: `agent/protection-token`

## Goal

The drift job read `strict`, force pushes and deletions from the ruleset with its own
`GITHUB_TOKEN`, but GitHub omits `bypass_actors` unless the caller can write to the ruleset, so
`enforceAdmins` printed as UNVERIFIED and the job ended `3 of 4 settings verified`. Add a
repository secret with that access and confirm CI reports `4 of 4`.

## Changed

- GitHub secret `PROTECTION_TOKEN` (repository setting) — set with a token that can write the
  `main-protection` ruleset. The value was passed through the process environment only; it was
  never written into the repository, a tracked file or this log.
- `AGENTS.md` §7 — the drift paragraph now says CI verifies all four settings, and that a fork
  pull request (which receives no secrets) still prints the gap as a warning.
- `agents/tasks.md` — T-031. `agents/log/README.md` — index row. This entry.

No workflow, script or expected file changed: the workflow already read
`secrets.PROTECTION_TOKEN` and the script already preferred it over `GITHUB_TOKEN`.

## Verified

- `PUT /repos/UAnirudh/kanso/actions/secrets/PROTECTION_TOKEN` → **201 Created**; the secret list
  then returned `['PROTECTION_TOKEN']` with `updated_at: 2026-11-30T15:18:16Z`.
- `POST /repos/UAnirudh/kanso/actions/workflows/434907401/dispatches` with `{"ref":"main"}` →
  **204**.
- Run [46448761110](https://github.com/UAnirudh/kanso/actions/runs/46448761110), event
  `workflow_dispatch`, head `86372bd`, `completed / success` at 15:18:18Z; job `protection drift`
  (id `141953190462`) green. The log, verbatim:

  ```
  ruleset: "main-protection" (active) — 0 others targeting main
  classic protection: off
  required (main): typecheck · test · build | playwright acceptance | schema upgrade from previous release | docker build · volume smoke | npm audit (high)
  expected: 5 contexts pinned to app 15368, strict=true, enforceAdmins=true, allowForcePushes=false, allowDeletions=false
  OK: 5 required contexts match the file and are all reported; every job required; 4 of 4 settings verified
  ```

  The `##[warning]` line from run 46306562761 is gone: nothing was left unverified.
- The job compared against `ci.yml` push run 46344217051 on `86372bd`, whose five jobs were all
  `success`.

## Not verified

- No scheduled run has executed with the secret yet; the next is 06:17 UTC on 2026-12-01. The
  dispatched run uses the same workflow, job and secret plumbing, so it is the same check.
- No fork pull request was opened to observe the no-secret path; that branch is the one exercised
  by run 46306562761 before the secret existed.
- The secret holds the repository-admin credential available to this session rather than a
  purpose-made fine-grained PAT. It can be rotated without a code change: replace the secret value
  with a fine-grained token limited to this repository with Administration read and write.

## Next step

After 06:17 UTC on 2026-12-01, read the scheduled run and confirm it also prints `4 of 4 settings
verified`. Rotate `PROTECTION_TOKEN` to a repository-scoped fine-grained token when convenient.

## Open questions

- Should the ruleset also require a pull request before merging? It would change the posture, so it
  was not added here.
