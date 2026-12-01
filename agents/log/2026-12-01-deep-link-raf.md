# Deep link: the workspace is in the document, not behind a streamed boundary

- Date: 2026-12-01
- Agent: Codebuff (Buffy)
- Task: T-033
- Branch: `agent/deep-link-raf` (pull request)

## Goal

Chase the one failure the local production rehearsal left behind: a hard load of `/apps/<id>` stayed
on "Loading your interface…" while the server had already sent the complete HTML. T-001 closed this
as "not reproducible" on 2026-11-24; this session root-causes it, fixes it, and adds the e2e spec
that hard loads the route so CI can catch it.

## Root cause

React was streaming the workspace. `app/apps/[appId]/page.tsx` wrapped the async `WorkspaceScreen`
in `<Suspense fallback={<WorkspaceSkeleton />}>`, so Fizz put the whole interface in a hidden
`<div id="S:0">` and revealed it from an inline `$RC("B:0","S:0")` script. That script's reveal is
scheduled **only** from `requestAnimationFrame` when the document has not painted yet:

```
function(a,b){if(b=document.getElementById(b))(a=document.getElementById(a))?
  (a.previousSibling.data="$~",$RB.push(a,b),2===$RB.length&&
   ("number"!==typeof $RT?requestAnimationFrame($RV.bind(null,$RB))
                        :(a=performance.now(),setTimeout($RV.bind(null,$RB),…)))):b.parentNode.removeChild(b)}
```

`$RT` is set by another inline script's own `requestAnimationFrame(...)`. Chromium does not service
rAF in a document it reports as `hidden` — a background tab, an occluded window, an embedded preview
panel — so `$RT` stays `undefined`, the reveal is parked in a frame that never arrives, and the
fallback stays on screen with the interface already in the response. Nothing errors, every chunk
answers `200`, and the accessibility tree shows only the skeleton, which is why DOM/`curl` probes
kept calling it fine.

Measured on that stuck page: `document.visibilityState === "hidden"`, `window.$RT === undefined`, and
a probe `requestAnimationFrame` callback had still not fired after 1.2 s. The same URL in Playwright's
own Chromium (default, `deviceScaleFactor: 2` at 1281×720, `America/Los_Angeles`, and a persistent
profile) rendered 4/4 — a visible document has rAF.

## Changed

- `app/apps/[appId]/page.tsx` — no `Suspense`, no async child: the access check still runs before
  anything renders (a missing app is still a real `404`), then every read is synchronous SQLite, so
  the workspace is rendered into the document the server sends.
- `components/workspace/WorkspaceSkeleton.tsx` — deleted; nothing else referenced it.
- `e2e/deep-link.spec.ts` — new. A hard load by URL, a hard load with JavaScript disabled, and the
  raw document the server sends.
- `AGENTS.md` — invariant 11 restated for the measured reason (no `loading.tsx`, and no streamed
  boundary either), §5 route line, "last reviewed" → 2026-12-01.
- `agents/tasks.md`, `agents/log/README.md` — T-032 and the index row.

## Verified

- Reproduction, production build (`npm run build` exit 0) + `next start -p 3210` on `127.0.0.1`, fresh
  `.data/repro.db`, Node v24.22.3 (win32/arm64): `/apps/app_ac72e07711fe44f4a36c` → HTML 46,919 bytes,
  `document.body.innerText` 39 characters, `<main>` 0×0, zero console messages, nine chunks `200`, and
  `$RB.length === 2` waiting on the frame.
- After the change, the same production server: HTML 44,016 bytes, no `id="S:0"`, no
  "Loading your interface", `data-node-type="StatSummary"` present. The preview panel — the same
  Electron document Chromium reports as `hidden`, the one that was stuck — now renders the whole
  workspace on a hard load (accessibility tree: sidebar, "Today", 5 metric tiles, 4 tasks,
  scratchpad, assistant panel).
- `e2e/deep-link.spec.ts`, before the fix: **1 passed, 2 failed** — the JavaScript-off load stayed on
  the skeleton and the raw document carried the pending state. After the fix: **3 passed**. Re-checked
  in the final shape by reverting the page to the `Suspense` version again: **2 failed, 1 passed**,
  then restored.
- `npm run typecheck` exit 0 · `npm test` 67/67 · `npm run build` exit 0 · full `npx playwright test`:
  **13 passed, 2 skipped, 1.8 min**. The two skips are the visual-regression specs, which are skipped
  off Linux by design (`e2e/visual.spec.ts`, ADR-17). The whole suite ran, so removing the boundary
  is not silently covered by the new spec alone.
- The first test in the new spec passes either way by design: a hard load in a tab that can paint was
  never broken, and it is there to keep the normal path asserted next to the regression.

## Not verified

- A real background tab on a visible desktop. Headless Chromium reports every tab as `visible`, so a
  background tab cannot be staged in Playwright; the JavaScript-disabled load stands in for "no script
  can rescue the first paint", which is the same rule the hidden document was under. Suppressing
  `requestAnimationFrame` globally was tried and **does not** reproduce it — hydration still delivers
  the content — so that variant was dropped rather than kept as a test that passes both ways.
- Whether Chromium runs the parked reveal when a hidden document becomes visible (it schedules one
  rAF). Not observed; the fix removes the dependency instead of relying on it.
- The visual baselines were not compared on this machine: those specs skip off Linux (they are
  rendered by the Playwright image in CI). The DOM after load is unchanged, but no pixel comparison
  was made here.
- No Docker build, no amd64 build, no Render deploy: the render path changed, the image did not.
- The Render Blueprint is still unapplied; the post-deploy hard load is still to be run against the
  live URL.

## Next step

Apply the Render Blueprint with `GROQ_API_KEY` blank once the human is signed in, then first check a
hard load of the deployed `/apps/<id>` — it should now be the document, not a skeleton.

## Open questions

None.
