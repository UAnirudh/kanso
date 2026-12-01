# Show what a proposal changes before Apply

- Date: 2026-12-01
- Agent: codebuff
- Task: T-038
- Branch: `agent/proposal-diff`

## Goal
An AI proposal was approved from a summary, a message and a technical operation list. Someone
who does not know the operation vocabulary could not see what the interface would look like
afterwards. T-011's first step: diff the two documents and say it in the preview.

## Changed
- `lib/interface/diff.ts` — pure `diffDocuments(before, after, pages)`: theme, accent, density,
  navigation, home page, page layout and added/removed pages, plus per-component added,
  removed, replaced, renamed, shown/hidden, moved, data-source and settings changes. A reorder
  is only reported when the same components survive, because an add or remove already explains
  the new sequence.
- `components/workspace/AiPanel.tsx` — **What will change** list above the operation list, with
  a +, − or ~ glyph and a colour per tone; the glyph means the tone is not colour-only.
- `components/workspace/WorkspaceClient.tsx` — derives the changes from the authoritative
  document and the proposal, with `props.pages` for page names.
- `tests/interface-diff.test.ts` — 6 cases: no-op, global settings, components, settings/data
  source, pages/layout, and the reorder rule.
- `e2e/acceptance.spec.ts` — the proposal must name **Calendar added** before Apply.
- `README.md` — the preview sentence; `IMPLEMENTATION_PLAN.md` — the diff view is no longer
  entirely future work; board T-038.

## Verified
- `npx vitest run tests/interface-diff.test.ts` → 6/6, 3 ms.
- `npm test` → 13 files, 91/91 passed, 1.18 s.
- `npm run typecheck` → exit 0.

## Not verified
- Playwright locally: another `next dev` owns `.next`. The new assertion, the axe pass over the
  assistant panel and the visual captures run in the pull request's `playwright acceptance` job.
- The diff is not a pixel preview: it names components and their page, not their exact geometry.
  The existing **Preview on the canvas** remains the visual check.

## Next step
Push `agent/proposal-diff`, open the PR and watch the five contexts.

## Open questions
T-011's larger scope — drag-and-drop, per-page presets and starting from another member's
layout — is untouched. This change is the proposal diff only.
