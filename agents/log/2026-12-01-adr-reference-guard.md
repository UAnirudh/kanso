# T-040 — the board's ADR reference was wrong, and nothing read the prose

- Date: 2026-12-01
- Agent: codebuff
- Task: T-040
- Branch: `agent/adr-reference-guard`

## Goal

T-034 cited `ADR-24` for the record tombstone; `ADR-24` is the recovery/export decision and the
tombstone is `ADR-22`. Correct the row, and make the mechanical half of that failure class — a
citation with no heading behind it — a test instead of a reviewer's memory.

## Changed

- `agents/tasks.md` — T-034 now cites `ADR-22`. T-040 is claimed and resolved with the guard below.
- `tests/docs.test.ts` — new. Fails when ADR headings are not `1..N` unique and contiguous, when a
  live doc (`ARCHITECTURE.md`, `AGENTS.md`, `README.md`, `agents/tasks.md`) cites an `ADR-N` with no
  heading, when a task row does not have six cells, when two rows share an id, when a row links a
  handoff file that does not exist, or when the log index links one that does not.
- `agents/log/README.md` — index row for this file.

Not changed on purpose: the wrong-but-existing citation itself is only findable by reading the two
decisions, which a test cannot do; T-040's text says so.

## Verified

- `npm run typecheck` → exit 0.
- `npm test` → 16 files before, 17 after; see the run recorded in the PR.
- The guard fails when it should: renaming `**ADR-22 —` to `**ADR-26 —` in `ARCHITECTURE.md` makes
  both the sequence test and the citation test fail; restoring it passes.
- Nothing else pins the board, so no other test needed changing.

## Not verified

- No e2e run: the change touches no route, component, service or schema.
- No check that an existing-but-wrong citation is caught — it is not, by design.

## Next

Nothing. ADR renumbering during a merge now turns `npm test` red instead of leaving a citation
pointing at a decision that moved.
