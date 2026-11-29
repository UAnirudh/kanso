# `strict` required checks: a stale base can no longer merge

- Date: 2026-11-29
- Agent: codebuff
- Task: T-024
- Branch: `agent/strict-required-checks`

## Goal

T-022 made all five CI contexts required, so a red gate cannot merge. It left `strict` off, which
means the five checks only have to have passed against *some* base: a pull request opened a day
earlier, green against a `main` that has since moved, could merge and land code the gates never ran
against today's tree. This session turns `strict` on and writes the resulting workflow rule into
AGENTS.md so the next agent merges `main` instead of re-running jobs.

The earlier request — merge PR #25 and delete its branch — is recorded here too, because #25 needed
the same treatment this rule describes.

## Changed

- Branch protection on `main` (repository settings, not a tracked file): `strict` is now `true` with
  the same five contexts, each still pinned to `app_id: 15368`. The payload was built from a read of
  the live protection object rather than re-typed, so the app pinning could not drift, and the
  script aborts if no pinned checks are returned. `enforce_admins` stays on; force pushes and
  deletions stay blocked.
- `AGENTS.md` §7 — the protection paragraph now states the `strict` rule: the checks must have run
  against the tree that would land, a branch behind `main` is refused however green it is, and the
  fix is to merge `main` into the branch (never rebase or force-push) and wait for the five contexts
  again.
- `agents/tasks.md` — new T-024 row. `agents/log/README.md` — index row. This entry.
- No source, workflow, Dockerfile or dependency change.

## Verified

- **Before:** `GET /branches/main/protection` → `strict: false`, five checks
  (`typecheck · test · build`, `playwright acceptance`, `schema upgrade from previous release`,
  `docker build · volume smoke`, `npm audit (high)`), each `app_id: 15368`, `enforce_admins: true`,
  `allow_force_pushes: false`, `allow_deletions: false`.
- **The write:** `PATCH /branches/main/protection/required_status_checks` with `{"strict": true,
  "checks": [<the five, unchanged>]}` → **HTTP 200**, response `strict: true`, same five checks and
  app ids.
- **After,** three independent reads agree: `/protection/required_status_checks` → `strict: true`
  and the five pinned contexts; `/branches/main` → `protection.enabled: true`;
  `/protection` → `enforce_admins True`, `allow_force_pushes False`, `allow_deletions False`,
  `strict True`. `GET /rules/branches/main` → `0` rules, so classic protection is still the only
  layer.
- **PR #25 and its branch:** [#25](https://github.com/UAnirudh/kanso/pull/25) was refused first —
  `Cannot merge PR #25 … Pull Request has merge conflicts` — because `main` had gained PR #26
  (`244a886`, which marked T-021 and T-022 done) after this branch's last run. `main` was merged into
  the branch (`5a93127`); the only conflict was in `agents/tasks.md`, resolved by keeping `main`'s
  T-021 row (`done`) and this branch's fuller T-022 row (both log entries). Run
  [46299722875](https://github.com/UAnirudh/kanso/actions/runs/46299722875) on `5a93127` → all five
  checks green (`npm audit (high)` 7 s, `schema upgrade from previous release` 24 s,
  `typecheck · test · build` 41 s, `playwright acceptance` 112 s, `docker build · volume smoke` 102 s).
  Squash-merged as `a04b8f9`; `heads/agent/required-gate-proof` deleted and `git ls-remote --heads`
  now reports zero branches matching it.
- This docs change is its own pull request, whose five checks must now pass against a branch that
  already contains `a04b8f9` — the first exercise of the new rule.

## Not verified

- **No pull request was observed being refused for being behind `main`.** `main` did not move while a
  pull request was open during this session, and opening a deliberately stale branch would only
  demonstrate GitHub's documented `strict` behaviour, not a real race. The setting is verified by
  read-back; the block itself rests on GitHub's semantics, so the first genuine race is the real
  test.
- The conflicted merge above happened with `strict` still off; it shows the conflict path, not the
  `strict` path.
- Nothing ran locally beyond `git` and the protection API: docs and a repository setting only, so no
  `typecheck`, `npm test`, `build` or `test:e2e`.
- The protection API was called with the credential already stored for `git push` on this machine; no
  new token was created and none was written to a file.

## Next step

Merge this docs pull request once its five checks are green. After that, the first PR that loses a
race with `main` needs `git merge origin/main` plus one more run — not a re-run of the old one.

## Open questions

- (none)
