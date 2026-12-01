import type { AppPage, InterfaceDocument, InterfaceNode } from "./types";

/**
 * A proposal is approved from a summary and a list of operations, which describe
 * *how* the document changes but not what the person will see. This diff compares
 * the two documents instead, so the preview can say "Calendar added to Work"
 * rather than "Add Calendar", and a rename or a move is visible before Apply.
 *
 * It is deliberately pure and UI-free: the assistant panel renders it, and the
 * unit tests pin the vocabulary without booting React.
 */

export type ChangeTone = "added" | "removed" | "changed";

export interface DocumentChange {
  /** Stable React key; ids are derived from the field/node they describe. */
  id: string;
  tone: ChangeTone;
  /** One short sentence, e.g. "Calendar added" or "Theme changed". */
  title: string;
  /** Where and how, e.g. "Work · column 1 → 5". */
  detail?: string;
}

type PageRef = Pick<AppPage, "key" | "title">;

function nodeLabel(node: InterfaceNode): string {
  return node.title.trim() || node.type;
}

function pageName(key: string, titles: Map<string, string>): string {
  return titles.get(key) ?? key;
}

function changedPropKeys(before: InterfaceNode["props"], after: InterfaceNode["props"]): string[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys]
    .filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
    .sort();
}

function pageDiff(
  key: string,
  before: InterfaceDocument["pages"][string],
  after: InterfaceDocument["pages"][string],
  name: string,
): DocumentChange[] {
  const changes: DocumentChange[] = [];

  if (before.layout !== after.layout) {
    changes.push({
      id: `page:${key}:layout`,
      tone: "changed",
      title: `${name} layout changed`,
      detail: `${before.layout} → ${after.layout}`,
    });
  }

  const previous = new Map(before.components.map((node) => [node.id, node]));
  const current = new Map(after.components.map((node) => [node.id, node]));

  for (const node of after.components) {
    const old = previous.get(node.id);
    if (!old) {
      changes.push({
        id: `page:${key}:node:${node.id}:added`,
        tone: "added",
        title: `${nodeLabel(node)} added`,
        detail: name,
      });
      continue;
    }

    if (old.type !== node.type) {
      changes.push({
        id: `page:${key}:node:${node.id}:type`,
        tone: "changed",
        title: `${nodeLabel(old)} replaced`,
        detail: `${name} · ${old.type} → ${node.type}`,
      });
      continue;
    }

    if (old.title !== node.title) {
      changes.push({
        id: `page:${key}:node:${node.id}:title`,
        tone: "changed",
        title: `“${nodeLabel(old)}” renamed to “${nodeLabel(node)}”`,
        detail: name,
      });
    }

    if (old.visible !== node.visible) {
      changes.push({
        id: `page:${key}:node:${node.id}:visible`,
        tone: "changed",
        title: `${nodeLabel(node)} ${node.visible ? "shown" : "hidden"}`,
        detail: name,
      });
    }

    const layout: string[] = [];
    if (old.layout.column !== node.layout.column) {
      layout.push(`column ${old.layout.column} → ${node.layout.column}`);
    }
    if (old.layout.span !== node.layout.span) {
      layout.push(`span ${old.layout.span} → ${node.layout.span}`);
    }
    if (layout.length > 0) {
      changes.push({
        id: `page:${key}:node:${node.id}:layout`,
        tone: "changed",
        title: `${nodeLabel(node)} moved`,
        detail: `${name} · ${layout.join(", ")}`,
      });
    }

    if (old.dataSource !== node.dataSource) {
      changes.push({
        id: `page:${key}:node:${node.id}:data`,
        tone: "changed",
        title: `${nodeLabel(node)} data source`,
        detail: `${name} · ${old.dataSource ?? "none"} → ${node.dataSource ?? "none"}`,
      });
    }

    const props = changedPropKeys(old.props, node.props);
    if (props.length > 0) {
      changes.push({
        id: `page:${key}:node:${node.id}:props`,
        tone: "changed",
        title: `${nodeLabel(node)} settings changed`,
        detail: `${name} · ${props.slice(0, 3).join(", ")}${props.length > 3 ? "…" : ""}`,
      });
    }
  }

  for (const node of before.components) {
    if (!current.has(node.id)) {
      changes.push({
        id: `page:${key}:node:${node.id}:removed`,
        tone: "removed",
        title: `${nodeLabel(node)} removed`,
        detail: name,
      });
    }
  }

  // A reorder only makes sense when both pages hold the same components; an add
  // or remove already explains the new sequence.
  const beforeIds = before.components.map((node) => node.id);
  const afterIds = after.components.map((node) => node.id);
  const sameSet =
    beforeIds.length === afterIds.length && beforeIds.every((id) => current.has(id));
  if (sameSet && beforeIds.some((id, index) => id !== afterIds[index])) {
    changes.push({
      id: `page:${key}:order`,
      tone: "changed",
      title: `${name} order changed`,
    });
  }

  return changes;
}

export function diffDocuments(
  before: InterfaceDocument,
  after: InterfaceDocument,
  pages: PageRef[] = [],
): DocumentChange[] {
  const titles = new Map(pages.map((page) => [page.key, page.title]));
  const name = (key: string) => pageName(key, titles);
  const changes: DocumentChange[] = [];

  if (before.theme !== after.theme) {
    changes.push({
      id: "theme",
      tone: "changed",
      title: "Theme changed",
      detail: `${before.theme} → ${after.theme}`,
    });
  }
  if (before.accent !== after.accent) {
    changes.push({
      id: "accent",
      tone: "changed",
      title: "Accent changed",
      detail: `${before.accent} → ${after.accent}`,
    });
  }
  if (before.density !== after.density) {
    changes.push({
      id: "density",
      tone: "changed",
      title: "Density changed",
      detail: `${before.density} → ${after.density}`,
    });
  }
  if (before.nav.collapsed !== after.nav.collapsed) {
    changes.push({
      id: "nav:collapsed",
      tone: "changed",
      title: after.nav.collapsed ? "Sidebar collapsed" : "Sidebar expanded",
    });
  }
  if (before.nav.width !== after.nav.width) {
    changes.push({
      id: "nav:width",
      tone: "changed",
      title: "Sidebar width changed",
      detail: `${before.nav.width} → ${after.nav.width}`,
    });
  }
  if (before.homePage !== after.homePage) {
    changes.push({
      id: "home",
      tone: "changed",
      title: "Home page changed",
      detail: `${name(before.homePage)} → ${name(after.homePage)}`,
    });
  }

  const pageKeys = [...Object.keys(after.pages), ...Object.keys(before.pages)].filter(
    (key, index, keys) => keys.indexOf(key) === index,
  );
  for (const key of pageKeys) {
    const oldPage = before.pages[key];
    const newPage = after.pages[key];
    if (!oldPage && newPage) {
      changes.push({
        id: `page:${key}:added`,
        tone: "added",
        title: `Page “${name(key)}” added`,
      });
      continue;
    }
    if (oldPage && !newPage) {
      changes.push({
        id: `page:${key}:removed`,
        tone: "removed",
        title: `Page “${name(key)}” removed`,
      });
      continue;
    }
    if (oldPage && newPage) {
      changes.push(...pageDiff(key, oldPage, newPage, name(key)));
    }
  }

  return changes;
}
