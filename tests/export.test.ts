import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * An export is the only way out of this app: records are hard-deleted, the disk
 * is not a backup, and the interface document is per user. These tests pin what
 * the payload must contain, that a teammate gets their own view rather than
 * somebody else's, and that the membership check cannot be skipped by calling the
 * service directly.
 */

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "kanso-export-"));
process.env.DATABASE_PATH = path.join(directory, "test.db");

let db: typeof import("@/lib/db");
let guests: typeof import("@/lib/repo/guests");
let workspaces: typeof import("@/lib/repo/workspaces");
let generation: typeof import("@/lib/services/generation");
let exporter: typeof import("@/lib/services/export");
let HttpError: typeof import("@/lib/errors").HttpError;

let workspaceId: string;
let ownerId: string;
let appId: string;

const PROMPT = "Create a project management application with a kanban board and analytics";

beforeAll(async () => {
  db = await import("@/lib/db");
  guests = await import("@/lib/repo/guests");
  workspaces = await import("@/lib/repo/workspaces");
  generation = await import("@/lib/services/generation");
  exporter = await import("@/lib/services/export");
  HttpError = (await import("@/lib/errors")).HttpError;

  workspaceId = workspaces.ensureSharedWorkspace();
  ownerId = guests.resolveGuest("7".repeat(32)).id;
  appId = generation.generateApplication({
    userId: ownerId,
    workspaceId,
    prompt: PROMPT,
    name: "Launch plan / Q3",
  }).app.id;
});

afterAll(() => {
  db.getDb().close();
  fs.rmSync(directory, { recursive: true, force: true });
});

function statusOf(run: () => unknown): number | null {
  try {
    run();
    return null;
  } catch (error) {
    return error instanceof HttpError ? error.status : -1;
  }
}

describe("per-app export", () => {
  it("carries the app, its pages, records, both interface documents and the history", () => {
    const payload = exporter.buildAppExport({ appId, userId: ownerId });

    expect(payload.format).toBe("kanso.export.v1");
    expect(payload.exportedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(payload.app.id).toBe(appId);
    expect(payload.app.name).toBe("Launch plan / Q3");
    expect(payload.role).toBe("admin");
    expect(payload.pages.length).toBeGreaterThanOrEqual(3);
    expect(payload.records.filter((record) => record.kind === "task").length).toBe(8);
    expect(payload.records.filter((record) => record.kind === "note").length).toBe(2);
    expect(Object.keys(payload.interface.pages).length).toBe(payload.pages.length);
    // The base is normalized when it is read and the caller's document is stored as
    // generated, so the packed layouts can differ while the components do not.
    for (const [key, page] of Object.entries(payload.interface.pages)) {
      expect(payload.base.pages[key]?.components.map((node) => node.type)).toEqual(
        page.components.map((node) => node.type),
      );
    }
    expect(payload.history.map((revision) => revision.kind)).toContain("init");
  });

  it("exports the caller's own view, not another member's", () => {
    const teammateId = guests.resolveGuest("8".repeat(32)).id;
    workspaces.updateMemberRole(workspaceId, teammateId, "member");

    const ownerView = exporter.buildAppExport({ appId, userId: ownerId });
    const teammateView = exporter.buildAppExport({ appId, userId: teammateId });

    // The teammate has never opened the app, so their export starts from the same
    // generated base and their history is empty — the owner's revisions are not in it.
    expect(teammateView.role).toBe("member");
    expect(teammateView.records).toHaveLength(ownerView.records.length);
    expect(teammateView.history).toHaveLength(0);
    expect(teammateView.interface.pages).toEqual(ownerView.base.pages);
  });

  it("lets a viewer export read-only data and refuses a browser outside the workspace", () => {
    const viewerId = guests.resolveGuest("9".repeat(32)).id;
    workspaces.updateMemberRole(workspaceId, viewerId, "viewer");
    expect(exporter.buildAppExport({ appId, userId: viewerId }).role).toBe("viewer");

    const outsiderId = guests.resolveGuest("a".repeat(32)).id;
    workspaces.removeMember(workspaceId, outsiderId);
    expect(statusOf(() => exporter.buildAppExport({ appId, userId: outsiderId }))).toBe(403);
    expect(statusOf(() => exporter.buildAppExport({ appId: "app_missing", userId: ownerId }))).toBe(
      404,
    );
  });

  it("names the download after the application", () => {
    const payload = exporter.buildAppExport({ appId, userId: ownerId });
    expect(exporter.exportFilename(payload.app)).toBe("kanso-launch-plan-q3.json");
  });
});
