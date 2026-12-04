# A forced `tar` major, written down instead of hidden

- Date: 2026-12-03
- Agent: codebuff
- Task: T-044
- Branch: `agent/tar-override-adr`

## Goal

`package.json` now pins `"tar": "^8.1.0"` under `@tailwindcss/oxide`'s `^7.4.3`, so the required
audit gate passes. The reason existed only in a pull request description, and a lockfile that
resolves a major outside its parent's declared range reads like a mistake to the next agent. Record
the decision as ADR-27 and hand off what was actually verified.

## Changed

- `ARCHITECTURE.md` — ADR-27: why an `overrides` line rather than `npm audit fix --force` or a
  Tailwind bump, what 8.1.0 can break and who can observe it, the CI evidence, and the removal
  condition.
- `agents/tasks.md` — T-044, claimed then set to `review`, linking here; and T-043 closed as
  `done` once the human confirmed it, pointing at this file.
- `agents/log/README.md` — index row.
- `agents/log/2026-12-03-tar-override.md` — this file.

No code, dependency or lockfile change. The fix landed before this session's documentation work:
#51 was squash-merged as `6641c9b`, and #50 (the `db:backup` alias) was squash-merged as `e81d115`
after `main` was merged into its branch as `4ac14a2`.

## Verified

- `node -e "const t = require('tar'); ..."` → `tar 8.1.0`, `typeof extract: function` — the shape
  `@tailwindcss/oxide`'s postinstall destructures, so its top-level `require('tar')` cannot throw on
  the pinned major.
- `grep -rn 'require("tar")' app lib components scripts tests` → no match: nothing this app ships
  imports the package, which is why the override is confined to the build toolchain.
- `npm audit --audit-level=high` on #50's merge tree (`4ac14a2`, same lockfile as `main` now) →
  exit 0, `found 0 vulnerabilities`; on `main` before #51 it exited 1.
- CI run 47053444445 on `ff72c0d` (#51) and run 47054740556 on `4ac14a2` (#50's merge commit): all
  five required contexts success, `npm audit (high)` included, plus `docker build · volume smoke`,
  which installs from a clean `npm ci` with lifecycle scripts enabled.
- `npm run typecheck` → exit 0; `npm test` → 111 passed in 18 files, including `tests/docs.test.ts`,
  which pins the ADR sequence, the six-cell task rows and that the board and index links resolve.

## Not verified

- The postinstall's download branch was never exercised here. It runs only when the matching
  `@tailwindcss/oxide-<platform>` package does not resolve, and on this Windows host the npm in use
  skipped lifecycle scripts entirely (`npm warn install-scripts … @tailwindcss/oxide@4.1.13
  (postinstall)`), so `extract` was not called. CI's Docker job runs the scripts and passed, but I
  did not add a check that its `extract` branch specifically executed rather than returning early.
- No before/after visual comparison of the app. Tailwind stays on 4.1.13, and the build emits a
  52,650-byte sheet with 784 rules (the 4.3.5 build emitted 52,762 bytes with the same 784) —
  evidence the compiler is where it was, not a rendering diff.
- The Render build is amd64 and was not rebuilt; the Docker job covers the same `npm ci` path.

## Next step

Merge this documentation pull request once the five contexts are green. T-043 is closed on the
board in the same pull request, so nothing is left waiting on a human after it lands.

## Open questions

- None open. T-043 was the only one: it was unowned (`—` owner) and still `todo` although the gate
  it described was green, and `AGENTS.md` §9.4 keeps an agent out of another row's status cell. The
  human asked for it closed, so the row now reads `done` with its owner, branch and a link here.
