import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * A workspace shares data and keeps interfaces private, which left every new
 * browser with the generated layout and no way to benefit from a teammate who
 * had already arranged the same application. These tests pin the copy that fixes
 * that: the arrangement moves, the records do not, membership is the
 * authorization, and the result is an ordinary revision of the caller's own
 * interface rather than a write to anyone else's.
 */

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "kanso-member-layouts-"));
process.env.DATABASE_PATH = path.join(directory, "test.db");

let db: typeof import("@/lib/db");
let generation: typeof import("@/lib/services/generation");
let guests: typeof import("@/lib/repo/guests");
let workspaces: typeof import("@/lib/repo/workspaces");
let apps: typeof import("@/lib/repo/apps");
let records: typeof import("@/lib/repo/records");
let service: typeof import("@/lib/interface/service");
let HttpError: typeof import("@/lib/errors").HttpError;

let workspaceId: string;
let appId: string;
let author: ReturnType<typeof guests.resolveGuest>;
let reader: ReturnType<typeof guests.resolveGuest>;

function statusOf(run: () => unknown): number {
  try {
    run();
    return 0;
  } catch (error) {
    return error instanceof HttpError ? error.status : -1;
  }
}

beforeAll(async () => {
  db = await import("@/lib/db");
  generation = await import("@/lib/services/generation");
  guests = await import("@/lib/repo/guests");
  workspaces = await import("@/lib/repo/workspaces");
  apps = await import("@/lib/repo/apps");
  records = await import("@/lib/repo/records");
  service = await import("@/lib/interface/service");
  HttpError = (await import("@/lib/errors")).HttpError;

  workspaceId = workspaces.ensureSharedWorkspace();
  // Two browsers in the one shared workspace: the author arranges, the reader
  // starts from that arrangement.
  author = guests.resolveGuest("a".repeat(32));
  reader = guests.resolveGuest("b".repeat(32));
  appId = generation.generateApplication({
    userId: author.id,
    workspaceId,
    prompt: "Create a project management application with a kanban board and a calendar",
  }).app.id;

  // The author opens it and switches to the dark theme; that is the difference
  // the reader should inherit, and it is a decision the reader never made.
  const access = apps.requireAppAccess(appId, author.id);
  service.loadInterface(access, author.id);
  service.applyInterfaceOperations({
    access,
    userId: author.id,
    operations: [{ op: "setTheme", theme: "dark" }],
    label: "Switched to dark theme",
    kind: "manual",
  });
  service.loadInterface(apps.requireAppAccess(appId, reader.id), reader.id);
});

afterAll(() => {
  db.getDb().close();
  fs.rmSync(directory, { recursive: true, force: true });
});

describe("member layouts", () => {
  it("lists teammates who have opened the app, never the caller", () => {
    const access = apps.requireAppAccess(appId, reader.id);
    const layouts = service.listMemberLayouts(access, reader.id);

    expect(layouts.map((layout) => layout.userId)).toEqual([author.id]);
    expect(layouts[0]).toMatchObject({ name: author.name });
    expect(layouts[0]!.components).toBeGreaterThan(0);
    expect(layouts[0]!.updatedAt).toEqual(expect.any(String));

    // And the author's own request does not offer the author's own layout.
    const own = service.listMemberLayouts(apps.requireAppAccess(appId, author.id), author.id);
    expect(own.map((layout) => layout.userId)).toEqual([reader.id]);
  });

  it("copies the arrangement into the caller's interface and leaves the data alone", () => {
    const access = apps.requireAppAccess(appId, reader.id);
    const before = service.loadInterface(access, reader.id).document;
    expect(before.theme).toBe("light");
    const tasksBefore = records.listRecords(appId, "task").length;
    const historyBefore = service.interfaceHistory(access, reader.id).length;

    const saved = service.adoptMemberLayout({
      access,
      userId: reader.id,
      sourceUserId: author.id,
    });

    expect(saved.document.theme).toBe("dark");
    expect(saved.label).toBe(`Started from ${author.name}'s layout`);

    // A reload sees the adopted layout: it was written, not previewed.
    expect(service.loadInterface(access, reader.id).document.theme).toBe("dark");

    // The rows are shared and were never part of the document.
    expect(records.listRecords(appId, "task")).toHaveLength(tasksBefore);

    // It is an ordinary revision of the reader's own interface, undoable like one.
    const history = service.interfaceHistory(access, reader.id);
    expect(history).toHaveLength(historyBefore + 1);
    expect(history[0]).toMatchObject({ kind: "manual", label: saved.label });

    // The author still owns theirs; adopting is not a write to the source.
    const authorDocument = service.loadInterface(
      apps.requireAppAccess(appId, author.id),
      author.id,
    ).document;
    expect(authorDocument.theme).toBe("dark");
  });

  it("refuses a source the caller cannot see: self, a stranger, or an untouched app", () => {
    const access = apps.requireAppAccess(appId, reader.id);

    expect(
      statusOf(() =>
        service.adoptMemberLayout({ access, userId: reader.id, sourceUserId: reader.id }),
      ),
    ).toBe(400);

    // A different workspace: membership, not a guessed id, is the gate.
    const stranger = guests.resolveGuest("c".repeat(32));
    workspaces.createWorkspace(stranger.id, "Private workspace");
    expect(
      statusOf(() =>
        service.adoptMemberLayout({ access, userId: reader.id, sourceUserId: stranger.id }),
      ),
    ).toBe(404);

    // A member who has never opened this app has no layout to offer.
    const untouched = guests.resolveGuest("d".repeat(32));
    expect(workspaces.getMembership(workspaceId, untouched.id)).not.toBeNull();
    expect(
      statusOf(() =>
        service.adoptMemberLayout({ access, userId: reader.id, sourceUserId: untouched.id }),
      ),
    ).toBe(404);
  });
});
