# A red Docker gate refuses the merge: the deliberate proof

- Date: 2026-11-29
- Agent: codebuff
- Task: T-022
- Branch: `agent/required-gate-proof` (docs only; the proof itself ran on `agent/docker-gate-proof`, since deleted)

## Goal

T-022 made all five CI contexts required and demonstrated the wiring two ways: the protection API
read back with five pinned contexts, and PR #22 moving from `blocked` to `clean` only once the five
checks reported. Neither showed that a *red* gate refuses the merge. This session merges the #22
docs change, then opens a throwaway pull request whose Docker job genuinely fails and records what
GitHub does with it.

## Changed

- `agents/log/2026-11-29-required-gate-proof.md` — this entry, the only record of the deliberately
  red run other than the evidence comment on the closed pull request.
- `agents/tasks.md` — T-022 moves `review` → `done` and links this entry.
- `agents/log/README.md` — index row.
- No source, workflow, Dockerfile or dependency change is tracked. The `RUN false` line existed only
  on the throwaway branch and is gone with it.

## Verified

- PR [#22](https://github.com/UAnirudh/kanso/pull/22) squash-merged as `2d64fa1`; the `main` push run
  for it was green on all five checks plus `build`, `deploy` and `report-build-status`. The branch
  `agent/required-deploy-checks` was deleted on the remote and locally.
- Throwaway PR [#23](https://github.com/UAnirudh/kanso/pull/23), `[DO NOT MERGE] Deliberately red
  docker check (throwaway)`, from `agent/docker-gate-proof`. It broke the image build the way a real
  regression would — `RUN false` in the `deps` stage of `Dockerfile` — rather than adding an `exit 1`
  step that only pretends to fail. Run
  [46125249762](https://github.com/UAnirudh/kanso/actions/runs/46125249762):
  - `docker build · volume smoke` → **failure**, at `bash docker/smoke-test.sh`, 10 s.
  - `typecheck · test · build`, `playwright acceptance`, `schema upgrade from previous release` and
    `npm audit (high)` → **success**, so the PR was not red for an unrelated reason.
- Before the merge attempt the pull request read `mergeable: MERGEABLE` and
  `mergeStateStatus: BLOCKED` — mergeable in the git sense, held back only by protection.
- The merge was refused with exactly:

  > Required status check "docker build · volume smoke" is failing.

  So the context named in protection matches the check the Docker job actually reports; a typo would
  instead have left the PR permanently `BLOCKED` with no failing context to name.
- #23 was closed **unmerged** (`merged: false`) with a comment carrying the run URL and the refusal
  text; `agent/docker-gate-proof` was deleted on the remote and locally.
- Afterwards `main` was still at `2d64fa1` (no accidental merge), and
  `grep "RUN false" Dockerfile` on the working tree returned nothing, so the broken build did not
  survive the branch.
- This docs change is PR [#25](https://github.com/UAnirudh/kanso/pull/25); run 46298879498 on
  `b8ba365` → all five checks green (`docker build · volume smoke` 103 s, `playwright acceptance`
  114 s, `typecheck · test · build` 35 s, `schema upgrade from previous release` 22 s,
  `npm audit (high)` 10 s) and the PR read `mergeable_state: clean`.

## Not verified

- The failure was injected at the image-build layer, not observed from a real Docker regression. The
  gate is proven to block *a* red Docker job; the smoke test's own assertions were not the thing that
  went red.
- The other four gates were not individually broken. Only the Docker context was shown to refuse a
  merge, but all five are configured identically (pinned to app 15368), so the wiring is shared.
- Nothing ran locally: no code changed, so no `typecheck`, `npm test`, `build` or `test:e2e`. The
  checks were `git log`/`git diff` and the `grep` above.
- The merge was not attempted through the web UI, only through the API's merge endpoint; the refusal
  message is the API's.

## Next step

Review and merge PR #25; it is docs only and its five checks are green. After that, nothing remains
on T-022. The next CI-shaped gap is coordination, not coverage: `strict` is off, so a pull request
can merge untested against today's `main` — enabling `strict` (require branches to be up to date) is
the smallest change with the largest remaining risk reduction.

## Open questions

- (none)
