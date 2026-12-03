# The verified backup gets the `npm run db:backup` alias its docs assumed

- Date: 2026-12-03
- Agent: codebuff
- Task: T-042
- Branch: `agent/db-backup-alias`

## Goal

`scripts/backup.mjs` landed with #43 (`e049111`) but `package.json` never gained a `db:backup`
script, so the `npm run db:backup` alias that #10 promised and that the `db:*` naming implies does
not exist. Add it and point the README and `AGENTS.md` command lines at it, keeping the raw
`node scripts/backup.mjs` path documented for the directory argument.

## Changed

- `package.json` — `"db:backup": "node scripts/backup.mjs"`, next to `db:migrate` and `db:reset`.
  The script is unchanged; this only names it the way the other database commands are named.
- `README.md` — the scripts table row and the "Backup, restore and export" block use
  `npm run db:backup`, with `npm run db:backup -- <dir>` for a destination and the
  `DATABASE_PATH=… npm run db:backup -- …` form for a container or Render shell. The known-limitation
  line names the alias too.
- `AGENTS.md` §3 — the command block row is `npm run db:backup`, with `-- <dir>` noted for another
  destination, so the two command lists no longer disagree.
- `agents/tasks.md` — T-042 claimed, then set to `review` with a link here.

No behaviour, schema, dependency or test change: the script already took a positional destination
directory, and `npm run … -- <dir>` passes it through unchanged.

## Verified

- `npm run db:backup -- backups/verify` against the local `.data/kanso.db` → exit 0, wrote
  `backups/verify/kanso-<stamp>.db`; the temporary directory was removed afterwards.
- `npm run typecheck` → exit 0.
- `npm test` → the suite including `tests/docs.test.ts`, which pins that every task row has six
  cells, that ids are unique, and that the board and the log index link only files that exist.
- Not run: `npm run test:e2e` (docs and a package script only), `npm run build`, and the Docker
  path — the image copies `package.json` and `scripts/`, so the alias resolves inside it, but that
  was not executed here.

## Not verified

- No restore was performed; the snapshot was written and discarded.
- The Render shell form (`DATABASE_PATH=… npm run db:backup -- …`) was not run in a container.

- CI on `a3e96b4`: `typecheck . test . build`, `playwright acceptance`, the schema job and the Docker smoke are green; `npm audit (high)` is red for `tar@7.5.23`, which this branch does not touch - recorded as T-043 on the board.

## Next step

Merge the pull request once the five required contexts are green; nothing depends on it beyond the
convenience of `npm run db:backup`.

## Open questions

None.
