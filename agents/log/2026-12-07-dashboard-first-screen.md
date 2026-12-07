# 2026-12-07 — the dashboard at phone width, and one owner for provider wording

Task: T-048, branch `agent/dashboard-first-screen`, off `main` at `b9dcdf4`.

## Why

An audit of the tester-facing build measured the dashboard, the first screen a beta tester meets,
at a 390 px viewport: `document.documentElement.scrollWidth` was 420, so the page scrolled
sideways and the identity chip was clipped. The same pass found the empty state telling a tester to
describe an application "on the right" while the generate form is below the fold below 1024 px, a
placeholder guest greeted as "Guest, here is what you can shape.", and the provider labelled three
ways across four files, one of which named `GROQ_API_KEY` and `.env.local` to a tester.

## What changed

- `app/dashboard/page.tsx` — the header row now fits 320–430 px: the Metrics pill is `hidden` below
  `sm`, the save control reads "Save" below `sm` (with `aria-label="Save this browser"` for the
  accessible name), the identity chip can shrink and its name is capped at 72 px below `sm`, and the
  cluster uses a 2-unit gap below `sm`. The empty state points at the Generate panel rather than a
  side. A minted placeholder (`Guest A630`) is no longer split into a first name, so the heading is
  "Here is what you can shape." for a guest and still "Audit, here is what you can shape." for an
  account.
- `lib/ai/provider.ts` — `providerLabel()` and `providerSentence()` are the one place the provider is
  put into words. They never mention an environment variable.
- `app/metrics/page.tsx`, `app/sign-in/page.tsx`, `components/workspace/AiPanel.tsx` — read that
  helper instead of re-phrasing; the assistant panel and the proposal footer say "Plan engine".
- `lib/ai/local-planner.ts` — the proposal message no longer names `GROQ_API_KEY`; it says no AI
  model is connected in this build.
- `tests/provider-wording.test.ts` — pins the model label and that neither string mentions
  `GROQ_API_KEY`, `.env` or "API key".

## Verified

- `npm run typecheck` clean; `npm test` — see the run recorded in the pull request.
- Measured in Chromium at 390 px and 320 px: `/dashboard` `scrollWidth` equals the viewport, the
  heading reads "Here is what you can shape." for a guest, and no `GROQ_API_KEY` text is rendered.

## Not verified

- The live Groq path (no key in this environment) — only the local-plan-engine branch was rendered.
- Visual regression baselines were not re-baselined; no colours, spacing scale or components moved.

## Next action

Merge after the five required contexts are green, then point the tester guide at the new wording.