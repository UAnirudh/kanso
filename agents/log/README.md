# Handoff log

One file per working session, so two agents appending at the same time never touch the same file and
never produce a merge conflict.

## Naming

```
agents/log/YYYY-MM-DD-<short-slug>.md
```

Use the date you *finished* and a slug that names the work, e.g.
`2026-11-20-docker-persistence.md`. If a slug already exists, add `-2`.

## Rules

- **Append-only.** Never edit or delete an entry written by someone else. Add a new file instead.
- **Link it** from your row in `agents/tasks.md`.
- **No secrets, no key values, no personal data.** Reference variable *names* only.
- **Be literal about verification.** Copy the command and its actual result. If you did not run it,
  write "not run" — a later agent will trust this file.

## Template

```markdown
# <Title>

- Date: YYYY-MM-DD
- Agent: <name/model>
- Task: <id from agents/tasks.md, or "none">
- Branch: <branch or working tree>

## Goal
One or two sentences: what this session was meant to achieve.

## Changed
- `path` — what changed and why (link the reason, not just the diff).

## Verified
- `command` → result (exit code, counts, status codes, timings).
- What you observed in the browser or container, if anything.

## Not verified
- What you did not run, and why (no keys, no Docker, arm64 vs amd64, needs a second browser, …).

## Next step
The single next action, concrete enough to start without re-reading this session.

## Open questions
Anything that needs the human's decision. Leave it empty rather than guessing.
```

## Index

| Date | Entry | Task |
| --- | --- | --- |
| 2026-11-20 | [Agent docs and collaboration setup](2026-11-20-agent-docs.md) | — |
| 2026-11-20 | [Docker image, volume persistence, Render review](2026-11-20-docker-persistence.md) | T-002 |
| 2026-11-24 | [Deep-link skeleton: not reproducible, `loading.tsx` removed](2026-11-24-deep-link-skeleton.md) | T-001 |
| 2026-11-24 | [Docker smoke test committed as the engine test](2026-11-24-docker-smoke-test.md) | T-003 |
| 2026-11-24 | [Dependency advisory triage: production tree to zero](2026-11-24-npm-advisory-triage.md) | T-005 |
| 2026-11-24 | [E2E confirmation for the zod 4 tree](2026-11-24-e2e-zod4-verification.md) | T-005 |
| 2026-11-24 | [Vitest 4.1.12: dev-tree advisories to zero](2026-11-24-vitest-advisory-bump.md) | T-006 |
| 2026-11-25 | [CI gate: typecheck, unit tests and build on every push](2026-11-25-ci-gate.md) | T-007 |
| 2026-11-25 | [CI part 2: first green run, Playwright acceptance job](2026-11-25-ci-playwright.md) | T-007 |
| 2026-11-25 | [CI part 3: e2e green on the runner, pull request trigger](2026-11-25-ci-pr-trigger.md) | T-007 |
| 2026-11-25 | [Branch protection: both CI jobs required on main](2026-11-25-required-checks.md) | T-013 |
| 2026-11-25 | [Global daily AI token cap](2026-11-25-ai-spend-cap.md) | T-008 |
| 2026-11-25 | [Metrics endpoint and the created_at index](2026-11-25-ai-metrics.md) | T-014 |
| 2026-11-25 | [A read-only metrics page](2026-11-25-metrics-page.md) | T-017 |
| 2026-11-25 | [PRD acceptance semantics and time to first personalization](2026-11-25-metrics-semantics.md) | T-018 |
| 2026-11-25 | [Security headers and their e2e assertions](2026-11-25-security-headers.md) | T-016 |
| 2026-11-25 | [CI gates for the three deploy failures](2026-11-25-ci-deploy-gates.md) | T-015 |
| 2026-11-26 | [CI runs once per PR push: push trigger scoped to main](2026-11-26-ci-main-only-push.md) | T-007 |
| 2026-11-26 | [First push to main under the main-only trigger: green](2026-11-26-ci-main-push-verified.md) | T-007 |
| 2026-11-27 | [Accessibility gate: axe on three surfaces](2026-11-27-a11y-gate.md) | T-012 |
| 2026-11-27 | [Playwright cache restores on a pull request run](2026-11-27-playwright-cache-pr-hit.md) | T-007 |
| 2026-11-27 | [Accessibility gate: both interface themes](2026-11-27-a11y-dark.md) | T-019 |
| 2026-11-27 | [Deploy gates brought up to date and green on current main](2026-11-27-ci-deploy-gates-unstick.md) | T-015 |
| 2026-11-27 | [Accessibility gate: every workspace page](2026-11-27-a11y-pages.md) | T-020 |
| 2026-11-27 | [E2E runs in the pinned Playwright container](2026-11-27-playwright-container-e2e.md) | T-021 |
| 2026-11-28 | [All five CI gates required on main](2026-11-28-required-deploy-checks.md) | T-022 |
| 2026-11-27 | [Accessibility gate: the personal template's pages](2026-11-27-a11y-personal.md) | T-023 |
| 2026-11-29 | [A red Docker gate refuses the merge](2026-11-29-required-gate-proof.md) | T-022 |
| 2026-11-29 | [`strict` required checks: a stale base can no longer merge](2026-11-29-strict-required-checks.md) | T-024 |
| 2026-11-29 | [Protection drift: a scheduled check that the required contexts still exist](2026-11-29-protection-drift.md) | T-027 |
| 2026-11-29 | [Visual-regression gate: both templates, both themes](2026-11-29-visual-regression.md) | T-025 |
| 2026-11-29 | [Protection posture: a settings change cannot weaken main quietly](2026-11-29-protection-posture.md) | T-028 |
| 2026-11-29 | [Protection moved to a ruleset, so the drift check can see the settings](2026-11-29-protection-ruleset.md) | T-029 |
| 2026-11-29 | [Accessibility gate: overlays and the phone layout](2026-11-29-a11y-states.md) | T-030 |
| 2026-11-29 | [Calendar chips truncate with an ellipsis](2026-11-29-calendar-chips.md) | T-026 |
| 2026-11-30 | [PROTECTION_TOKEN: CI now verifies all four protection settings](2026-11-30-protection-token.md) | T-031 |
| 2026-12-01 | [Visual gate: an absolute pixel budget, and a pinned guest](2026-12-01-visual-tolerance.md) | T-032 |
| 2026-12-01 | [Model path: replay recorded Groq transcripts in CI](2026-12-01-model-path-fixture.md) | T-004 |
| 2026-12-01 | [App generation gets a per-guest budget](2026-12-01-generation-limit.md) | T-033 |
| 2026-12-01 | [A delete is a tombstone, with a restore path](2026-12-01-record-trash.md) | T-034 |
| 2026-12-01 | [Deep link: the workspace is in the document, not behind a streamed boundary](2026-12-01-deep-link-raf.md) | T-035 |
| 2026-12-01 | [Boundary audit: no other UI is revealed from a script](2026-12-01-boundary-audit.md) | T-035 |
| 2026-12-01 | [Administration leaves a trail, not just a result](2026-12-01-audit-trail.md) | T-037 |
| 2026-12-01 | [Show what a proposal changes before Apply](2026-12-01-interface-diff.md) | T-038 |
| 2026-12-01 | [Recovery: a verified snapshot, a documented restore, and a JSON export](2026-12-01-backup-export.md) | T-009 |
| 2026-12-01 | [Version history explains itself](2026-12-01-revision-diff.md) | T-039 |
| 2026-12-01 | [The missing-app 404 is in the document, not only in the payload](2026-12-01-missing-app-404.md) | T-036 |
| 2026-12-01 | [The board's ADR reference was wrong, and nothing read the prose](2026-12-01-adr-reference-guard.md) | T-040 |
| 2026-12-01 | [An export can be restored, not just downloaded](2026-12-01-app-import.md) | T-041 |
| 2026-12-03 | [The verified backup gets the `npm run db:backup` alias](2026-12-03-db-backup-alias.md) | T-042 |
| 2026-12-03 | [A forced `tar` major, written down instead of hidden](2026-12-03-tar-override.md) | T-044 |
| 2026-12-04 | [The tester guide walked end to end; identity minting keeps the deep link](2026-12-04-tester-walkthrough.md) | T-045 |
| 2026-12-04 | [The board closes both rows, and the tester link is live again](2026-12-04-beta-prep.md) | T-044, T-045 |
| 2026-12-04 | [The ten-minute pass, walked in a browser on the live tunnel](2026-12-04-beta-walkthrough.md) | T-045 |
| 2026-12-06 | [Start from a teammate's layout](2026-12-06-member-layouts.md) | T-046 |
| 2026-12-06 | [A guest's placeholder name no longer becomes the account's name](2026-12-06-identity-roster.md) | T-047 |
| 2026-12-07 | [A member's name is their own label](2026-12-07-display-names.md) | T-048 |
| 2026-12-08 | [Every 500 gets a reference a tester can quote](2026-12-08-request-references.md) | T-058 |
| 2026-12-09 | [The tester link is live again, and a failure on it carries a reference](2026-12-09-tester-tunnel.md) | T-059 |
| 2026-12-09 | [A dead tester link is caught by a scheduled check, not by a tester](2026-12-09-tester-url-check.md) | T-060 |
