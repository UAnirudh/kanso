import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

/**
 * Shared-data administration leaves a trail: renaming or deleting an application,
 * changing a role, removing a member. The table has no foreign keys, so these
 * tests also pin that an event survives the row it describes.
 */

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "kanso-audit-trail-"));
process.env.DATABASE_PATH = path.join(directory, "test.db");

let db: typeof import("@/lib/db");
let audit: typeof import("@/lib/repo/audit");
let apps: typeof import("@/lib/repo/apps");
let guests: typeof import("@/lib/repo/guests");
let workspaces: typeof import("@/lib/repo/workspaces");
let generation: typeof import("@/lib/services/generation");
let members: typeof import("@/lib/services/members");
let HttpError: typeof import("@/lib/errors").HttpError;

let workspaceId: string;
let admin: { id: string; name: string };
let peer: { id: string; name: string };
let viewer: { id: string; name: string };
let appId: string;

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
  audit = await import("@/lib/repo/audit");
  apps = await import("@/lib/repo/apps");
  guests = await import("@/lib/repo/guests");
  workspaces = await import("@/lib/repo/workspaces");
  generation = await import("@/lib/services/generation");
  members = await import("@/lib/services/members");
  HttpError = (await import("@/lib/errors")).HttpError;

  workspaceId = workspaces.ensureSharedWorkspace();
  admin = guests.resolveGuest("a".repeat(32));
  peer = guests.resolveGuest("b".repeat(32));
  viewer = guests.resolveGuest("c".repeat(32));
  workspaces.updateMemberRole(workspaceId, viewer.id, "viewer");

  appId = generation.generateApplication({
    userId: admin.id,
    workspaceId,
    prompt: "Create a project management application with a kanban board and a calendar",
  }).app.id;
});

beforeEach(() => {
  // The trail is append-only in the app; tests start each case from a clean log.
  db.getDb().prepare("DELETE FROM audit_events").run();
});

afterAll(() => {
  db.getDb().close();
  fs.rmSync(directory, { recursive: true, force: true });
});

describe("audit trail", () => {
  it("records a rename with both names and the actor", () => {
    const previousName = apps.getApp(appId)!.name;

    const updated = generation.renameApplication({
      appId,
      userId: admin.id,
      name: "Renamed audit app",
    });

    expect(updated.name).toBe("Renamed audit app");
    const events = audit.listAuditEvents(workspaceId);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      workspaceId,
      appId,
      actorId: admin.id,
      actorName: admin.name,
      action: "app.rename",
      targetType: "app",
      targetId: appId,
      targetName: "Renamed audit app",
      detail: previousName,
    });
  });

  it("does not record a description-only edit", () => {
    generation.renameApplication({
      appId,
      userId: admin.id,
      name: apps.getApp(appId)!.name,
      description: "A different description",
    });
    expect(audit.listAuditEvents(workspaceId)).toHaveLength(0);
  });

  it("records role changes and removals, keeping the member's name after removal", () => {
    members.changeMemberRole({ appId, actorId: admin.id, userId: peer.id, role: "viewer" });

    expect(workspaces.getMembership(workspaceId, peer.id)).toBe("viewer");
    let event = audit
      .listAuditEvents(workspaceId)
      .find((entry) => entry.action === "member.role");
    expect(event).toMatchObject({
      actorName: admin.name,
      targetType: "member",
      targetId: peer.id,
      targetName: peer.name,
      detail: "viewer",
    });

    members.removeWorkspaceMember({ appId, actorId: admin.id, userId: peer.id });

    expect(workspaces.getMembership(workspaceId, peer.id)).toBeNull();
    const events = audit.listAuditEvents(workspaceId);
    expect(events).toHaveLength(2);
    event = events.find((entry) => entry.action === "member.remove");
    expect(event).toMatchObject({
      actorName: admin.name,
      targetId: peer.id,
      targetName: peer.name, // snapshot, though the membership is gone
      detail: "viewer",
    });
  });

  it("refuses a viewer's member change before writing an event", () => {
    expect(
      statusOf(() =>
        members.changeMemberRole({
          appId,
          actorId: viewer.id,
          userId: admin.id,
          role: "viewer",
        }),
      ),
    ).toBe(403);
    expect(
      statusOf(() =>
        members.removeWorkspaceMember({ appId, actorId: viewer.id, userId: admin.id }),
      ),
    ).toBe(403);
    expect(audit.listAuditEvents(workspaceId)).toHaveLength(0);
  });

  it("records a delete that outlives the application", () => {
    const deletedName = apps.getApp(appId)!.name;

    generation.deleteApplication({ appId, userId: admin.id });

    expect(apps.getApp(appId)).toBeNull();
    const event = audit
      .listAuditEvents(workspaceId)
      .find((entry) => entry.action === "app.delete");
    expect(event).toMatchObject({
      appId, // the id is kept for joining; no FK would have allowed this row to survive
      actorName: admin.name,
      targetId: appId,
      targetName: deletedName,
    });

    // Reads are bounded (the dialog shows the newest slice) and newest first.
    expect(audit.listAuditEvents(workspaceId, 1)).toHaveLength(1);
    expect(audit.listAuditEvents(workspaceId, 1)[0]!.action).toBe("app.delete");
  });
});
