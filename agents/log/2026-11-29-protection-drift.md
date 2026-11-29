# Protection drift: a scheduled check that the required contexts still exist

- Date: 2026-11-29
- Agent: codebuff
- Task: T-027
- Branch: `agent/protection-drift`

## Goal

`main`'s five required contexts are literal strings copied from `ci.yml`'s job `name:` fields, and
nothing on GitHub's side checks them against the checks the workflow reports. Two failures follow
from that, and neither shows up as a red check: renaming a job leaves protection waiting for a
context nothing reports, so every pull request is `BLOCKED` forever with nothing to point at, and a
new job nobody adds to protection runs green while gating nothing — exactly how `migrations`,
`docker` and `audit` stayed advisory until T-022. This session adds a scheduled check that compares
both sides and fails on either direction.

## Changed

- `scripts/protection-drift.mjs` — reads the required contexts (classic protection, falling back to
  the branch endpoint because `GITHUB_TOKEN` cannot be granted Administration read, and aborting
  rather than passing blind if neither is readable; ruleset-required contexts are unioned in) and the
  job names of `ci.yml`'s latest completed push run on `main`, then fails on: a required context no
  job reports, a job no context requires, an empty required set, or a required context no longer
  pinned to the GitHub Actions app (15368). `diffProtection` is a pure function so both directions
  can be exercised without the API.
- `.github/workflows/protection-drift.yml` — `schedule` (06:17 UTC) + `workflow_dispatch` +
  `pull_request` scoped to this workflow and the script, so a change to either is exercised on its own
  pull request rather than on tomorrow's run. `permissions: contents: read, actions: read`, no
  secret, and two steps: `actions/checkout` plus the script. `setup-node` and `npm ci` are gone —
  the image already ships Node (v24 on this runner) and the script imports nothing, so they pinned
  a version it never used. Dropping `checkout` too was tried and fails in four seconds with
  `Cannot find module '/home/runner/work/kanso/kanso/scripts/protection-drift.mjs'`: the check is a
  file that has to be on disk, not only API calls. The branch and workflow are constants in the
  script (`main`, `ci.yml`): nothing ever set the `PROTECTION_BRANCH`/`CI_WORKFLOW` knobs I first
  added, so they are gone rather than undocumented.
- `AGENTS.md` §7 — a paragraph naming the check and what a drift failure means: renaming a job means
  updating protection in the same change.
- `agents/tasks.md` — T-025 row. `agents/log/README.md` — index row. This entry.

## Verified

- `node scripts/protection-drift.mjs` against the live repository (admin token, so the classic
  endpoint answered) → exit **0**:
  `required (main protection): typecheck · test · build | playwright acceptance | schema upgrade from
  previous release | docker build · volume smoke | npm audit (high)` and
  `reported (ci.yml run 46300947937, 5edec68):` the same five job names,
  `OK: 5 required contexts all reported, and every job required`.
- `diffProtection` exercised directly, both directions: identical sets → `{missing:[],extra:[]}`;
  a renamed job (`b` → `B`) → `{missing:["b"],extra:["B"]}`; a new unrequired job → `{extra:["c"]}`.
  So a rename fails on both counts in one run, which is the message the next agent needs.
- CI, on this change (PR #29, `c54ba02`): the `protection drift` job
  ([46301258353](https://github.com/UAnirudh/kanso/actions/runs/46301258353/job/141466482495), 7 s)
  printed the five required contexts, the five reported job names from run 46300947937, the line
  `note: app pinning not readable with this token; checked contexts only` and
  `OK: 5 required contexts all reported, and every job required`. That is the fallback path proven:
  the job token holds only `Actions: read, Contents: read, Metadata: read`, the classic endpoint
  refused it, and the branch endpoint answered — so the contexts are real, not an empty set that
  passed by accident. The other five checks were green on the same commit.
- The scheduled job cannot be observed firing from here; what is verified is the script against the
  real repository, which is the only part that can be wrong.
- Separate, requested check: `main`'s push run for the #27 merge (`5edec68`) is green — CI run
  [46300947937](https://github.com/UAnirudh/kanso/actions/runs/46300947937) `success`, pages build and
  deployment `success`. PR #27 was squash-merged as `5edec68` and `agent/strict-required-checks`
  deleted.

## Not verified

- **App pinning is not checked in CI.** `github.token` cannot be granted Administration read, so the
  run reads contexts from the branch endpoint, which omits `app_id`; the script says so on its own
  line rather than implying the pin was checked. The pinning check runs only with an admin token,
  as it did locally. Making CI check it would mean adding an `Administration: read` token as a
  secret, which nobody has asked for.
- Drift was not injected into the live repository: renaming a job in `ci.yml` or editing protection to
  a bogus context would have to be undone, and would leave `main` unmergeable in between. The
  detection is verified by the pure-function cases above, not by a real drift event.
- Nothing local beyond `node`: no `npm ci`, `typecheck`, `test`, `build` or `test:e2e` — the script is
  plain ESM with no dependencies, and no application code changed.

## Next step

Merge this pull request once its five `ci.yml` checks and its own `protection drift` job are green.
After the merge, the daily run is the standing guard; if a future change renames a job, the pull
request that does it will fail `protection drift` before `main` ever becomes unmergeable.

## Open questions

- (none)
