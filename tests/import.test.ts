import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

/**
 * An export was a dead end: ADR-24 shipped `kanso.export.v1` and said nothing
 * imported it, so restoring meant putting a database file back. These tests pin
 * that a file round-trips into a *new* application, that the ids inside it are
 * not reused, that the untrusted documents are repaired, and that importing
 * cannot become a second, uncapped way to fill the shared workspace.
 */

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "kanso-import-"));
process.env.DATABASE_PATH = path.join(directory, "test.db");

let db: typeof import("@/lib/db");
let guests: typeof import("@/lib/repo/guests");
let workspaces: typeof import("@/lib/repo/workspaces");
let apps: typeof import("@/lib/repo/apps");
let records: typeof import("@/lib/repo/records");
let store: typeof import("@/lib/interface/store");
let interfaces: typeof import("@/lib/interface/service");
let generation: typeof import("@/lib/services/generation");
let exporter: typeof import("@/lib/services/export");
let importer: typeof import("@/lib/services/import");
let HttpError: typeof import("@/lib/errors").HttpError;

const PROMPT = "Create a project management application with a kanban board and analytics";

let workspaceId: string;
let ownerId: string;
let appId: string;
let payload: ReturnType<typeof import("@/lib/services/export").buildAppExport>;

function statusOf(run: () => unknown): number {
  try {
    run();
    return 0;
  } catch (error) {
    return error instanceof HttpError ? error.status : -1;
  }
}

function countApps(): number {
  return (db.getDb().prepare("SELECT COUNT(*) AS count FROM apps").get() as { count: number })
    .count;
}

function countRevisions(app: string, userId: string): number {
  return store.listRevisions(app, userId).length;
}

beforeAll(async () => {
  db = await import("@/lib/db");
  guests = await import("@/lib/repo/guests");
  workspaces = await import("@/lib/repo/workspaces");
  apps = await import("@/lib/repo/apps");
  records = await import("@/lib/repo/records");
  store = await import("@/lib/interface/store");
  interfaces = await import("@/lib/interface/service");
  generation = await import("@/lib/services/generation");
  exporter = await import("@/lib/services/export");
  importer = await import("@/lib/services/import");
  HttpError = (await import("@/lib/errors")).HttpError;

  workspaceId = workspaces.ensureSharedWorkspace();
  ownerId = guests.resolveGuest("1".repeat(32)).id;
  appId = generation.generateApplication({
    userId: ownerId,
    workspaceId,
    prompt: PROMPT,
    name: "Launch plan / Q3",
  }).app.id;

  // A restored file must bring the arrangement back, not just the data, so the
  // export is taken after a deliberate change to the owner's own document.
  interfaces.applyInterfaceOperations({
    access: apps.requireAppAccess(appId, ownerId),
    userId: ownerId,
    operations: [{ op: "setTheme", theme: "dark" }],
    label: "Dark theme",
    kind: "manual",
  });

  payload = exporter.buildAppExport({ appId, userId: ownerId });
});

beforeEach(() => {
  // The app-create bucket is shared with generation; each case starts with none.
  db.getDb().prepare("DELETE FROM rate_limit_events").run();
});

afterAll(() => {
  db.getDb().close();
  fs.rmSync(directory, { recursive: true, force: true });
});

describe("importing an export", () => {
  it("restores the app, its pages and every record as a new application", () => {
    const sourcePages = apps.getPages(appId);
    const sourceRecords = records.listRecords(appId);

    const result = importer.importAppExport({ userId: ownerId, payload });

    expect(result.app.id).not.toBe(appId);
    expect(result.app.name).toBe("Launch plan / Q3");
    expect(result.app.workspaceId).toBe(workspaceId);
    expect(result.records).toBe(sourceRecords.length);

    const pages = apps.getPages(result.app.id);
    expect(pages.map((page) => [page.key, page.title, page.icon])).toEqual(
      sourcePages.map((page) => [page.key, page.title, page.icon]),
    );

    const restored = records.listRecords(result.app.id);
    expect(restored.map((record) => record.title)).toEqual(
      sourceRecords.map((record) => record.title),
    );
    expect(restored.map((record) => record.kind)).toEqual(
      sourceRecords.map((record) => record.kind),
    );
    expect(restored.map((record) => record.status)).toEqual(
      sourceRecords.map((record) => record.status),
    );
    expect(restored.map((record) => record.dueDate)).toEqual(
      sourceRecords.map((record) => record.dueDate),
    );
    expect(restored.map((record) => record.position)).toEqual(
      sourceRecords.map((record) => record.position),
    );

    // Ids from the exporting database name nothing here, so every row is new and
    // the file's guest ids are never written as authors or assignees.
    expect(restored.map((record) => record.id)).not.toContain(sourceRecords[0]!.id);
    expect(restored.every((record) => record.createdBy === ownerId)).toBe(true);
    expect(restored.every((record) => record.assigneeId === null)).toBe(true);
    expect(pages.map((page) => page.id)).not.toContain(sourcePages[0]!.id);
  });

  it("brings back the interface and the base document, with one starting revision", () => {
    const result = importer.importAppExport({ userId: ownerId, payload });
    const restored = store.readUserInterfaceDocument(result.app.id, ownerId);

    expect(restored).not.toBeNull();
    expect(restored!.theme).toBe("dark");
    for (const [key, page] of Object.entries(payload.interface.pages)) {
      expect(restored!.pages[key]?.components.map((node) => node.type)).toEqual(
        page.components.map((node) => node.type),
      );
    }

    const pages = apps.getPages(result.app.id);
    const base = store.readBaseDocument(result.app.id, pages);
    for (const [key, page] of Object.entries(payload.base.pages)) {
      expect(base.pages[key]?.components.map((node) => node.type)).toEqual(
        page.components.map((node) => node.type),
      );
    }

    const history = store.listRevisions(result.app.id, ownerId);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      kind: "init",
      label: "Restored from an export",
    });
    expect(countRevisions(result.app.id, ownerId)).toBe(1);
  });

  it("spends the application-creation budget and refuses before writing anything", () => {
    const before = countApps();

    for (let index = 0; index < 5; index += 1) {
      importer.importAppExport({ userId: ownerId, payload });
    }
    expect(countApps()).toBe(before + 5);

    expect(statusOf(() => importer.importAppExport({ userId: ownerId, payload }))).toBe(429);
    expect(countApps()).toBe(before + 5);
  });

  it("refuses a viewer, an outsider and a file that is not an export", () => {
    const viewerId = guests.resolveGuest("2".repeat(32)).id;
    workspaces.updateMemberRole(workspaceId, viewerId, "viewer");
    expect(statusOf(() => importer.importAppExport({ userId: viewerId, payload }))).toBe(403);

    const outsiderId = guests.resolveGuest("3".repeat(32)).id;
    workspaces.removeMember(workspaceId, outsiderId);
    expect(statusOf(() => importer.importAppExport({ userId: outsiderId, payload }))).toBe(404);

    const before = countApps();
    expect(
      statusOf(() =>
        importer.importAppExport({
          userId: ownerId,
          payload: { ...payload, format: "kanso.export.v2" },
        }),
      ),
    ).toBe(400);
    expect(
      statusOf(() =>
        importer.importAppExport({
          userId: ownerId,
          payload: { ...payload, pages: [payload.pages[0], payload.pages[0]] },
        }),
      ),
    ).toBe(400);
    expect(
      statusOf(() =>
        importer.importAppExport({
          userId: ownerId,
          payload: {
            ...payload,
            records: Array.from({ length: importer.IMPORT_LIMITS.records + 1 }, (_, index) => ({
              kind: "task",
              title: `Task ${index}`,
              description: "",
              status: "todo",
              priority: "low",
              dueDate: null,
              position: index,
            })),
          },
        }),
      ),
    ).toBe(400);
    expect(
      statusOf(() =>
        importer.importAppExport({
          userId: ownerId,
          payload: { ...payload, records: [{ ...payload.records[0], title: "x".repeat(200) }] },
        }),
      ),
    ).toBe(400);
    expect(statusOf(() => importer.importAppExport({ userId: ownerId, payload: null }))).toBe(400);
    expect(countApps()).toBe(before);
  });

  it("imports into the workspace the caller names, not the one in the file", () => {
    const privateWorkspace = workspaces.createWorkspace(ownerId, "Owner's private workspace");

    const result = importer.importAppExport({
      userId: ownerId,
      workspaceId: privateWorkspace.id,
      payload,
    });

    expect(result.app.workspaceId).toBe(privateWorkspace.id);
    expect(result.app.workspaceId).not.toBe(payload.app.workspaceId);

    const teammateId = guests.resolveGuest("4".repeat(32)).id;
    expect(
      statusOf(() =>
        importer.importAppExport({
          userId: teammateId,
          workspaceId: privateWorkspace.id,
          payload,
        }),
      ),
    ).toBe(404);
  });

  it("repairs an untrusted document instead of storing what it says", () => {
    const tampered = JSON.parse(JSON.stringify(payload)) as {
      interface: { pages: Record<string, { components: Array<Record<string, unknown>> }> };
    };
    const firstPage = Object.keys(tampered.interface.pages)[0]!;
    tampered.interface.pages[firstPage]!.components.push({
      id: "cmp_injected",
      type: "RunModelCode",
      title: "Injected",
      visible: true,
      props: {},
      layout: { column: 1, span: 6 },
      dataSource: null,
    });

    const result = importer.importAppExport({ userId: ownerId, payload: tampered });
    const restored = store.readUserInterfaceDocument(result.app.id, ownerId)!;
    const types = Object.values(restored.pages).flatMap((page) =>
      page.components.map((node) => node.type),
    );

    expect(types).not.toContain("RunModelCode");
    expect(result.warnings.some((warning) => warning.includes("RunModelCode"))).toBe(true);
  });

  it("falls back to a known icon and page key vocabulary", () => {
    const withoutIcon = {
      ...payload,
      pages: payload.pages.map((page) => ({ key: page.key, title: page.title })),
    };

    const result = importer.importAppExport({ userId: ownerId, payload: withoutIcon });

    expect(result.pages.map((page) => page.icon)).toEqual(
      payload.pages.map(() => "layout-dashboard"),
    );

    expect(
      statusOf(() =>
        importer.importAppExport({
          userId: ownerId,
          payload: { ...payload, pages: [{ key: "../etc/passwd", title: "Broken" }] },
        }),
      ),
    ).toBe(400);
  });
});
