import { readFileSync, writeFileSync } from "node:fs";

const path = "agents/tasks.md";
const raw = readFileSync(path, "utf8");
const crlf = raw.includes("\r\n");
const lines = raw.split(/\r?\n/);

const ROW =
  "| T-050 | The workspace assistant panel still said `Local planner · no API key` while the dashboard, metrics and sign-in had moved onto `providerLabel` (T-049), because the panel header sits inside the frames the visual gate photographs and its baselines can only be rendered by linux/amd64 Playwright — this host is arm64. **Resolved 2026-12-07:** `AiPanel`'s header and proposal footer read `providerLabel`; `.github/workflows/visual-baselines.yml` re-renders the 14 snapshots inside the pinned Playwright image when a pull request carries the `refresh-baselines` label and uploads them, and the re-rendered baselines are committed with the copy change. `tests/provider-wording.test.ts` fails if the panel stops using the helper or reintroduces `API key`. | codebuff | `agent/workspace-provider-wording` | review | `agents/log/2026-12-07-workspace-provider-wording.md` |";

const out = [];
let rowInserted = false;
for (let i = 0; i < lines.length; i += 1) {
  const line = lines[i];
  // The parked backlog note is now shipped; drop the four-line bullet.
  if (line.startsWith('- The workspace assistant panel still says "Local planner')) {
    i += 3;
    continue;
  }
  out.push(line);
  if (!rowInserted && line.includes("| T-049 |")) {
    out.push(ROW);
    rowInserted = true;
  }
}

if (!rowInserted) throw new Error("T-049 row not found");
const text = out.join(crlf ? "\r\n" : "\n");
if (text.includes("Local planner · no API key")) throw new Error("stale bullet remains");
writeFileSync(path, text);
console.log("row added, backlog bullet removed, bytes", Buffer.byteLength(text));
