# One description of a proposal in the assistant panel

2026-12-07 · `agent/proposal-one-list` · T-057

## What was wrong

The pending proposal showed the same change twice: the **What will change** diff ("Theme changed ·
light → dark", "Progress chart added"), then the raw operation list under it — "Theme → dark", "Add
Progress chart", "Move component". The second list repeated the first in machine vocabulary, said
*less* about what a person would see (it never named the page, and "Move component" does not say
where), and made the panel taller than the decision needed. Two audits flagged it (T-054 review, the
2026-12-07 re-audit).

## What changed

- `components/workspace/AiPanel.tsx` — the operation list is gone; the diff stays and is now always
  rendered, with a single line ("Nothing you can see — this request leaves your interface as it is.")
  for the case where operations validate but the document does not move. Unused `Check` icon and
  `operationLabel` imports removed.
- `lib/interface/templates.ts` — `operationLabel()` deleted: the panel was its only caller.
- `e2e/acceptance.spec.ts` — the first proposal in the acceptance run now asserts the
  **What will change** list is visible and that the raw labels ("Move component", "Update component
  settings") are absent.

Nothing else in the panel changed: the headline, the message, warnings, the provider/latency footer,
Apply, Discard and Preview are untouched. No visual baseline covers the pending proposal
(`e2e/visual.spec.ts` screens the four workspace views), so no snapshot moved.

## Verified

- `npm run typecheck` — 0.
- `npm test` — 131 passing.
- `npm run build` — clean.
- `npx playwright test e2e/acceptance.spec.ts` on Windows — see the PR; the new assertions run in
  the pinned container too.

## Next

If the panel ever needs to explain *why* a proposal was rejected or trimmed, carry that as a warning
string from the engine — not by bringing the operation list back.
