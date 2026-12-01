import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * The version drawer lists labels and times; these tests pin that each entry
 * also carries a delta from the revision before it, so the deltas are not
 * cumulative and the starting point has none.
 */

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "kanso-revision-diff-"));
process.env.DATABASE_PATH = path.join(directory, "test.db");

let db: typeof import("@/lib/db");
let generation: typeof import("@/lib/services/generation");
let guests: typeof import("@/lib/repo/guests");
let workspaces: typeof import("@/lib/repo/workspaces");
let apps: typeof import("@/lib/repo/apps");
let service: typeof import("@/lib/interface/service");

let access: ReturnType<typeof apps.requireAppAccess>;
let userId: string;
let pageKey: string;
let pageTitle: string;

beforeAll(async () => {
  db = await import("@/lib/db");
  generation = await import("@/lib/services/generation");
  guests = await import("@/lib/repo/guests");
  workspaces = await import("@/lib/repo/workspaces");
  apps = await import("@/lib/repo/apps");
  service = await import("@/lib/interface/service");

  const workspaceId = workspaces.ensureSharedWorkspace();
  const guest = guests.resolveGuest("d".repeat(32));
  userId = guest.id;
  const appId = generation.generateApplication({
    userId,
    workspaceId,
    prompt: "Create a project management application with a kanban board and a calendar",
  }).app.id;
  access = apps.requireAppAccess(appId, userId);
});

afterAll(() => {
  db.getDb().close();
  fs.rmSync(directory, { recursive: true, force: true });
});

describe("revision history diff", () => {
  it("puts a delta from the previous revision on every entry", () => {
    const before = service.loadInterface(access, userId);
    pageKey = before.pages[0]!.key;
    pageTitle = before.pages[0]!.title;
    const theme = before.document.theme === "dark" ? "light" : "dark";

    service.applyInterfaceOperations({
      access,
      userId,
      operations: [{ op: "setTheme", theme }],
      label: "Theme change",
      kind: "manual",
    });
    service.applyInterfaceOperations({
      access,
      userId,
      operations: [{ op: "addComponent", page: pageKey, type: "Calendar" }],
      label: "Calendar added",
      kind: "manual",
    });

    const history = service.interfaceHistory(access, userId);

    // Newest first: the calendar entry talks only about the calendar, not the
    // theme that came before it, and the theme entry talks only about the theme.
    expect(history[0]!.label).toBe("Calendar added");
    expect(history[0]!.changes).toEqual([
      expect.objectContaining({
        tone: "added",
        title: "Calendar added",
        detail: pageTitle,
      }),
    ]);
    expect(history[1]!.label).toBe("Theme change");
    expect(history[1]!.changes).toEqual([
      expect.objectContaining({
        title: "Theme changed",
        detail: `${before.document.theme} → ${theme}`,
      }),
    ]);
    expect(history[2]!.changes).toEqual([]); // the generated starting point
  });

  it("describes a restore as a delta back to the older document", () => {
    const history = service.interfaceHistory(access, userId);
    const themeRevision = history.find((revision) => revision.label === "Theme change")!;

    service.restoreInterfaceVersion({
      access,
      userId,
      revisionId: themeRevision.id,
    });

    const restored = service.interfaceHistory(access, userId)[0]!;
    expect(restored.kind).toBe("restore");
    expect(restored.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ tone: "removed", title: "Calendar removed" }),
      ]),
    );
  });
});
