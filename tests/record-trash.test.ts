import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

/**
 * A delete in a shared workspace is not a private action: it removes a row every
 * member can see, and before this change it also removed the only copy. These
 * tests pin the tombstone (the row, content and author survive), the filters that
 * keep it out of lists, counts and activity, and the restore path.
 */

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "kanso-record-trash-"));
process.env.DATABASE_PATH = path.join(directory, "test.db");

let db: typeof import("@/lib/db");
let generation: typeof import("@/lib/services/generation");
let guests: typeof import("@/lib/repo/guests");
let workspaces: typeof import("@/lib/repo/workspaces");
let apps: typeof import("@/lib/repo/apps");
let records: typeof import("@/lib/repo/records");
let HttpError: typeof import("@/lib/errors").HttpError;

let workspaceId: string;
let userId: string;
let guestName: string;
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
  generation = await import("@/lib/services/generation");
  guests = await import("@/lib/repo/guests");
  workspaces = await import("@/lib/repo/workspaces");
  apps = await import("@/lib/repo/apps");
  records = await import("@/lib/repo/records");
  HttpError = (await import("@/lib/errors")).HttpError;

  workspaceId = workspaces.ensureSharedWorkspace();
  const guest = guests.resolveGuest("e".repeat(32));
  userId = guest.id;
  guestName = guest.name;
  appId = generation.generateApplication({
    userId,
    workspaceId,
    prompt: "Create a project management application with a kanban board and a calendar",
  }).app.id;
});

beforeEach(() => {
  // Each case starts from the seeded state; nothing else in the app hard-deletes.
  db.getDb()
    .prepare("UPDATE app_records SET deleted_at = NULL, deleted_by = NULL WHERE app_id = ?")
    .run(appId);
});

afterAll(() => {
  db.getDb().close();
  fs.rmSync(directory, { recursive: true, force: true });
});

describe("record trash", () => {
  it("removes a deleted task from lists, counts and activity but keeps the row", () => {
    const tasks = records.listRecords(appId, "task");
    expect(tasks).toHaveLength(8);
    const target = tasks[0]!;

    records.deleteRecord(appId, target.id, userId);

    expect(records.listRecords(appId, "task").map((task) => task.id)).not.toContain(target.id);
    expect(statusOf(() => records.getRecord(appId, target.id))).toBe(404);

    const trashed = records.listDeletedRecords(appId);
    expect(trashed).toHaveLength(1);
    expect(trashed[0]).toMatchObject({
      id: target.id,
      kind: "task",
      title: target.title,
      deletedByName: guestName,
    });
    expect(trashed[0]!.deletedAt).toEqual(expect.any(String));

    const summary = apps.listAppsForUser(userId).find((app) => app.id === appId)!;
    expect(summary.taskCount).toBe(7);
    expect(records.listActivity(appId, 20).map((item) => item.taskId)).not.toContain(target.id);
  });

  it("restores the same row with its content and the counts back", () => {
    const target = records.listRecords(appId, "task")[0]!;
    records.deleteRecord(appId, target.id, userId);
    expect(records.listDeletedRecords(appId)).toHaveLength(1);

    const restored = records.restoreRecord(appId, target.id);

    expect(restored.id).toBe(target.id);
    expect(restored.title).toBe(target.title);
    expect(restored.position).toBe(target.position);
    expect(records.listRecords(appId, "task")).toHaveLength(8);
    expect(records.listDeletedRecords(appId)).toHaveLength(0);
    expect(apps.listAppsForUser(userId).find((app) => app.id === appId)!.taskCount).toBe(8);
    // A restored row is editable again, not a read-only tombstone.
    expect(records.updateTask(appId, target.id, { title: `${target.title} (edited)` }).title).toBe(
      `${target.title} (edited)`,
    );
  });

  it("refuses a second delete and refuses to restore something live", () => {
    const target = records.listRecords(appId, "task")[0]!;
    records.deleteRecord(appId, target.id, userId);

    expect(statusOf(() => records.deleteRecord(appId, target.id, userId))).toBe(404);
    expect(statusOf(() => records.restoreRecord(appId, records.listRecords(appId, "task")[0]!.id))).toBe(
      404,
    );
    expect(records.restoreRecord(appId, target.id).id).toBe(target.id);
    expect(statusOf(() => records.restoreRecord(appId, target.id))).toBe(404);
  });

  it("treats notes the same way", () => {
    const note = records.listRecords(appId, "note")[0]!;
    records.deleteRecord(appId, note.id, userId);

    expect(records.listRecords(appId, "note")).toHaveLength(1);
    expect(records.listDeletedRecords(appId)[0]).toMatchObject({ id: note.id, kind: "note" });

    records.restoreRecord(appId, note.id);
    expect(records.listRecords(appId, "note")).toHaveLength(2);
  });
});
