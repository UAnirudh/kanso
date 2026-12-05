# The ten-minute pass, walked in a browser on the live tunnel

- Date: 2026-12-04
- Agent: codebuff
- Task: T-045 follow-up (the guide, re-walked on the merged build)
- Branch: `main` (log only)

## Goal

The URL in `Kanso — tester guide` had only been checked with `curl` since the tunnel was restored.
Walk the guide's ten-minute pass in a real browser on the merged `main` build, so "the link works" is
an observation rather than an inference.

## Verified

Against `https://ascii-store-transparency-immunology.trycloudflare.com`, Chromium, empty database:

1. **Open the link** — `/dashboard` as `Guest 8E96`: greeting, "No applications yet", "Local planner
   (no API key)" in both the header chip and the assistant card, and the Generate card with two
   suggestion chips. No redirect loop.
2. **Generate** — "a project workspace for a small design team" → `/apps/app_973020211e514f11a521`:
   four pages (Overview, Board, Calendar, Analytics), 8 tasks, 2 notes, 1 version, Admin access.
3. **Use it** — new task "Tester pass: check invite flow" → `POST …/records` 201, 8 → 9 of 9;
   "Mark done" → `PATCH …/records/rec_6dec85…` 200 and the task moved under DONE (3); a note saved
   (`POST …/records` 201). A hard reload kept all three (9/9, task in DONE, note present).
4. **Ask the assistant** — the guide's sentence produced "PROPOSED CHANGE · Dark theme, add progress
   chart, move a component left", "nothing has changed yet", **What will change** listing `Theme
   changed · light → dark`, `Progress added · Overview`, `Move component`, and "local planner · 94ms".
   `POST …/ai` → 200.
5. **Apply, undo, restore** — Apply wrote the document (`theme: dark`) and appended revision 2
   ("Dark theme, add progress chart, move a component left"). Version history → Undo last change
   returned light and appended revision 3 ("Undid the last interface change"). Restore of "Generated
   from your description" appended revision 4 ("Restored …"), still light. Four versions, no reload,
   and the invariant holds — nothing was overwritten.
6. **Second browser** — a fresh private window deep-linked to `/apps/app_973020211e514f11a521` stayed
   on that app (the #53 fix, on the merged build), saw the same 9 tasks and the note, and its own
   interface at 1 version while the first browser was at 4.
7. **Export and restore** — `GET …/export` → 200, `attachment; filename="kanso-project-workspace.json"`,
   11 236 bytes, `kanso.export.v1`, 4 pages, 12 records. `POST /api/apps/import` with that payload →
   201, `app_9b13dd8acb9c4967a02f`, 4 pages, 12 records, fresh ids, no warnings.
8. **Phone width** — 390 × 844: `innerWidth` 390, `scrollWidth` 390 (no page-level overflow), the nav
   collapses to "Open navigation", the assistant is not rendered, and the board is its own horizontal
   scroller (686 px of columns inside 294 px).

- `/api/health` → `200 {"ok":true,"db":"up"}` before and after the pass; `kanso` container `healthy`.

## Not verified

- **No screenshots.** The Freebuff window was minimised/occluded, so `preview_screenshot` refused
  ("it has not been drawn yet"). Everything above is from the accessibility tree, `preview_evaluate`
  reads of the live DOM, the page's own network log and read-only queries against `/var/data/kanso.db`.
- **The file-picker half of step 7.** Export was read from the page and posted back to
  `/api/apps/import` from the same browser session (same cookie, same origin), so the server path and
  authorization were exercised, but the dashboard's own "Restore from file" input was not clicked.
- **Not a defect, but worth knowing:** in the embedded preview panel the assistant's "Send request"
  button sits under that panel's own bottom-right badge, so a synthetic click at its centre hits the
  badge. Sending was driven through the button's own handler instead. A normal browser window has no
  such overlay.
- The live Groq path is still unverified (no `GROQ_API_KEY`); every step used the labelled local
  planner.

## Cleaned up

The pass created two applications, 12 records, 4 interface revisions and 3 guest identities. All of
it was removed afterwards, so the tester URL is back at "No applications yet": `apps 0`,
`app_records 0`, `interface_definitions 0`, `interface_revisions 0`, `ai_requests 0`, `users 2` (the
seeded owner and the one pre-existing guest), `workspace_members 2`.

## Next step

Send testers the guide. If the tunnel is restarted, its quick-tunnel hostname changes — see
`agents/log/2026-12-04-beta-prep.md` for the loop that runs it and what to update.

## Afterwards: the host moved again

At 15:43 the host above stopped answering (`/api/health` empty, `/dashboard` 530) while the app was
still `200` on `127.0.0.1:3211`: `cloudflared.log` showed `failed to dial to edge with quic: timeout:
no recent network activity` on every retry, and plain internet access was fine, so the QUIC path was
the problem, not the app or the network. cloudflared was restarted pinned to `--protocol http2` and
came up at `https://tulsa-vacancies-indianapolis-swap.trycloudflare.com` (`Registered tunnel
connection`, `/api/health` 200 three times, the seeded guest's dashboard 200 "No applications yet",
no new identity row). Every check in this entry was run on the earlier host; the guide's URL line now
names this one.
