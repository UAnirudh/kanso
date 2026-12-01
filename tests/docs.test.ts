import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The docs cite each other by number — `ADR-22`, `T-034` — and those citations
 * are the only index a reader gets. Three of the ADRs landed on 2026-12-01 from
 * branches that each picked "the next number" against a `main` that had since
 * moved, so numbers collided and had to be renumbered on merge; a citation that
 * pointed at the old number would have survived every test in this repository,
 * because nothing read the prose.
 *
 * A reference that is wrong but exists (`ADR-24` cited where the tombstone is
 * `ADR-22`, T-040) still needs a human who knows both decisions. A reference
 * that has no heading at all is mechanical, and that is what is pinned here:
 * `npm test` fails when an ADR is missing, duplicated or out of sequence, when a
 * live doc cites a number no heading defines, or when the task board loses a
 * cell, repeats an id or links a handoff that was never written.
 */

const root = process.cwd();

const read = (relative: string) => fs.readFileSync(path.join(root, relative), "utf8");

/** Documents that are edited in place; `agents/log/*` is append-only history. */
const LIVE_DOCS = ["ARCHITECTURE.md", "AGENTS.md", "README.md", "agents/tasks.md"];

const adrHeadings = () =>
  Array.from(read("ARCHITECTURE.md").matchAll(/^\*\*ADR-(\d+) —/gm), (match) => Number(match[1]));

type TaskRow = { id: string; cells: string[]; line: number };

const taskRows = (): TaskRow[] =>
  read("agents/tasks.md")
    .split("\n")
    .map((text, index) => ({ text, line: index + 1 }))
    .filter(({ text }) => /^\| T-\d+ \|/.test(text))
    .map(({ text, line }) => {
      // `| id | scope | owner | branch | status | log |` splits into a leading
      // and a trailing empty cell, so the row itself is everything between them.
      const cells = text.split("|").slice(1, -1).map((cell) => cell.trim());
      return { id: cells[0], cells, line };
    });

describe("the ADR log", () => {
  it("numbers every decision once, in sequence, with no gap", () => {
    const numbers = adrHeadings();
    expect(numbers.length).toBeGreaterThan(0);
    // A duplicate is how two branches lose a decision: one heading overwrites
    // the other on merge and the citation left behind points at the survivor.
    expect(numbers).toEqual(Array.from({ length: numbers.length }, (_, index) => index + 1));
  });

  it("defines every ADR the live docs cite", () => {
    const defined = new Set(adrHeadings());
    const dangling: string[] = [];

    for (const doc of LIVE_DOCS) {
      const text = read(doc);
      for (const match of text.matchAll(/ADR-(\d+)/g)) {
        if (!defined.has(Number(match[1]))) {
          // Report the line so the fix is a jump, not a grep.
          const line = text.slice(0, match.index).split("\n").length;
          dangling.push(`${doc}:${line} cites ADR-${match[1]}`);
        }
      }
    }

    expect(dangling).toEqual([]);
  });
});

describe("the task board", () => {
  it("keeps six cells and one row per id", () => {
    const rows = taskRows();
    expect(rows.length).toBeGreaterThan(0);

    const wrongShape = rows.filter((row) => row.cells.length !== 6).map((row) => `line ${row.line}: ${row.id}`);

    const seen = new Map<string, number>();
    const duplicates: string[] = [];
    for (const row of rows) {
      const first = seen.get(row.id);
      if (first === undefined) seen.set(row.id, row.line);
      else duplicates.push(`${row.id} on lines ${first} and ${row.line}`);
    }

    expect({ wrongShape, duplicates }).toEqual({ wrongShape: [], duplicates: [] });
  });

  it("links only handoffs that exist", () => {
    const missing: string[] = [];

    for (const row of taskRows()) {
      const log = row.cells[5] ?? "";
      for (const match of log.matchAll(/agents\/log\/[A-Za-z0-9._-]+\.md/g)) {
        if (!fs.existsSync(path.join(root, match[0]))) missing.push(`${row.id} → ${match[0]}`);
      }
    }

    expect(missing).toEqual([]);
  });

  it("has an index row whose links resolve", () => {
    const index = read("agents/log/README.md");
    const dangling = Array.from(index.matchAll(/\]\(([A-Za-z0-9._-]+\.md)\)/g), (match) => match[1]).filter(
      (file) => !fs.existsSync(path.join(root, "agents", "log", file)),
    );

    expect(dangling).toEqual([]);
  });
});
