import { describe, expect, it } from "vitest";
import { diffDocuments } from "@/lib/interface/diff";
import type { InterfaceDocument, InterfaceNode } from "@/lib/interface/types";

function node(overrides: Partial<InterfaceNode> = {}): InterfaceNode {
  return {
    id: "cmp_tasks",
    type: "TaskList",
    title: "Tasks",
    visible: true,
    props: { showCompleted: true },
    layout: { column: 1, span: 6 },
    dataSource: "tasks",
    ...overrides,
  };
}

function document(overrides: Partial<InterfaceDocument> = {}): InterfaceDocument {
  return {
    schemaVersion: 1,
    theme: "light",
    accent: "indigo",
    density: "comfortable",
    nav: { collapsed: false, width: "default" },
    homePage: "work",
    pages: {
      work: {
        pageId: "work",
        layout: "grid",
        components: [node(), node({ id: "cmp_notes", type: "NotesPanel", title: "Notes", span: 4 })],
      },
    },
    ...overrides,
  };
}

const pages = [
  { key: "work", title: "Work" },
  { key: "calendar", title: "Calendar" },
];

describe("interface document diff", () => {
  it("reports nothing for two equal documents", () => {
    expect(diffDocuments(document(), document(), pages)).toEqual([]);
  });

  it("describes theme, accent, density and navigation changes", () => {
    const after = document({
      theme: "dark",
      accent: "teal",
      density: "compact",
      nav: { collapsed: true, width: "compact" },
      homePage: "calendar",
      pages: {
        ...document().pages,
        calendar: { pageId: "calendar", layout: "stack", components: [] },
      },
    });

    const changes = diffDocuments(document(), after, pages);
    expect(changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ title: "Theme changed", detail: "light → dark" }),
        expect.objectContaining({ title: "Accent changed", detail: "indigo → teal" }),
        expect.objectContaining({ title: "Density changed", detail: "comfortable → compact" }),
        expect.objectContaining({ title: "Sidebar collapsed" }),
        expect.objectContaining({ title: "Sidebar width changed", detail: "default → compact" }),
        expect.objectContaining({ title: "Home page changed", detail: "Work → Calendar" }),
      ]),
    );
  });

  it("names added, removed, renamed, hidden and moved components on their page", () => {
    const base = document();
    const after = document({
      pages: {
        work: {
          pageId: "work",
          layout: "grid",
          components: [
            node({ title: "My tasks", visible: false, layout: { column: 5, span: 8 } }),
            node({ id: "cmp_calendar", type: "Calendar", title: "Calendar", span: 4 }),
          ],
        },
      },
    });

    const changes = diffDocuments(base, after, pages);
    expect(changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ tone: "added", title: "Calendar added", detail: "Work" }),
        expect.objectContaining({ tone: "removed", title: "Notes removed", detail: "Work" }),
        expect.objectContaining({ title: "“Tasks” renamed to “My tasks”" }),
        expect.objectContaining({ title: "My tasks hidden" }),
        expect.objectContaining({
          title: "My tasks moved",
          detail: "Work · column 1 → 5, span 6 → 8",
        }),
      ]),
    );
  });

  it("summarises settings and data-source changes without listing every value", () => {
    const base = document();
    const after = document({
      pages: {
        work: {
          pageId: "work",
          layout: "grid",
          components: [
            node({
              props: { showCompleted: false, density: "tight", columns: 3, nested: { a: 1 } },
              dataSource: "notes",
            }),
            base.pages.work!.components[1]!,
          ],
        },
      },
    });

    const changes = diffDocuments(base, after, pages);
    const settings = changes.find((change) => change.title === "Tasks settings changed");
    expect(settings?.detail).toBe("Work · columns, density, nested…");
    expect(changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          title: "Tasks data source",
          detail: "Work · tasks → notes",
        }),
      ]),
    );
  });

  it("reports a page layout change and added or removed pages", () => {
    const base = document();
    const after = document({
      pages: {
        work: { ...base.pages.work!, layout: "stack" },
        calendar: { pageId: "calendar", layout: "grid", components: [] },
      },
    });

    const changes = diffDocuments(base, after, pages);
    expect(changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ title: "Work layout changed", detail: "grid → stack" }),
        expect.objectContaining({ tone: "added", title: "Page “Calendar” added" }),
      ]),
    );

    const removedPage = diffDocuments(after, base, pages);
    expect(removedPage).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ tone: "removed", title: "Page “Calendar” removed" }),
      ]),
    );
  });

  it("only reports a reorder when the same components survive", () => {
    const base = document();
    const [first, second] = base.pages.work!.components;
    const reordered = document({
      pages: {
        work: { ...base.pages.work!, components: [second!, first!] },
      },
    });

    expect(diffDocuments(base, reordered, pages)).toEqual([
      expect.objectContaining({ title: "Work order changed" }),
    ]);

    // With a removal, the new sequence is already explained by the removal.
    const withRemoval = document({
      pages: {
        work: { ...base.pages.work!, components: [second!] },
      },
    });
    expect(diffDocuments(base, withRemoval, pages).some((change) => change.id.endsWith(":order"))).toBe(
      false,
    );
  });
});
