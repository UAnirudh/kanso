import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

/**
 * Generation is the only expensive write path that had no budget: it inserts an
 * application, seeded records and a full personal interface into the workspace
 * everyone shares, and any guest cookie can call it. These tests pin the boundary,
 * the 429, the fact that a refusal writes nothing, that another identity keeps its
 * own budget, and that the window recovers.
 */

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "kanso-generation-limit-"));
process.env.DATABASE_PATH = path.join(directory, "test.db");

let db: typeof import("@/lib/db");
let generation: typeof import("@/lib/services/generation");
let guests: typeof import("@/lib/repo/guests");
let workspaces: typeof import("@/lib/repo/workspaces");
let HttpError: typeof import("@/lib/errors").HttpError;

let workspaceId: string;
let userId: string;

const PROMPT =
  "Create a project management application with a kanban board, a calendar and delivery analytics";

function create(label: string) {
  return generation.generateApplication({
    userId,
    workspaceId,
    prompt: `${PROMPT} (${label})`,
  });
}

function appCount(owner: string): number {
  const row = db
    .getDb()
    .prepare("SELECT COUNT(*) AS count FROM apps WHERE created_by = ?")
    .get(owner) as { count: number };
  return row.count;
}

function eventCount(owner: string): number {
  const row = db
    .getDb()
    .prepare("SELECT COUNT(*) AS count FROM rate_limit_events WHERE bucket = ?")
    .get(`app-create:${owner}`) as { count: number };
  return row.count;
}

function refusal(run: () => unknown): Error | null {
  try {
    run();
    return null;
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
}

beforeAll(async () => {
  db = await import("@/lib/db");
  generation = await import("@/lib/services/generation");
  guests = await import("@/lib/repo/guests");
  workspaces = await import("@/lib/repo/workspaces");
  HttpError = (await import("@/lib/errors")).HttpError;

  workspaceId = workspaces.ensureSharedWorkspace();
  userId = guests.resolveGuest("b".repeat(32)).id;
});

beforeEach(() => {
  // Deleting the apps cascades into pages, records, interfaces and revisions, so
  // every case starts from the same empty workspace without recreating users.
  db.getDb().prepare("DELETE FROM apps").run();
  db.getDb().prepare("DELETE FROM rate_limit_events").run();
});

afterAll(() => {
  db.getDb().close();
  fs.rmSync(directory, { recursive: true, force: true });
});

describe("per-guest application generation budget", () => {
  it("allows five creations in the window and refuses the sixth before writing", () => {
    for (let index = 0; index < 5; index += 1) create(`allowed-${index}`);
    expect(appCount(userId)).toBe(5);
    expect(eventCount(userId)).toBe(5);

    const error = refusal(() => create("refused"));

    expect(error).toBeInstanceOf(HttpError);
    expect((error as InstanceType<typeof HttpError>).status).toBe(429);
    expect(error!.message).toContain("5 applications in the last 15 minutes");
    // The refusal is a refusal, not a sixth application with a warning.
    expect(appCount(userId)).toBe(5);
    expect(eventCount(userId)).toBe(5);
  });

  it("keeps each identity's budget separate", () => {
    for (let index = 0; index < 5; index += 1) create(`budget-${index}`);
    expect(refusal(() => create("over"))).not.toBeNull();

    const teammate = guests.resolveGuest("c".repeat(32)).id;
    const result = generation.generateApplication({
      userId: teammate,
      workspaceId,
      prompt: PROMPT,
    });

    expect(result.app.id).toMatch(/^app_/);
    expect(appCount(teammate)).toBe(1);
    expect(eventCount(teammate)).toBe(1);
    expect(appCount(userId)).toBe(5);
  });

  it("allows creation again once the window has passed", () => {
    for (let index = 0; index < 5; index += 1) create(`before-${index}`);
    expect(refusal(() => create("blocked"))).not.toBeNull();

    db.getDb()
      .prepare("UPDATE rate_limit_events SET created_at = created_at - ? WHERE bucket = ?")
      .run(16 * 60 * 1000, `app-create:${userId}`);

    expect(create("after-window").app.id).toMatch(/^app_/);
    expect(appCount(userId)).toBe(6);
  });

  it("rejects a viewer before spending the generation budget", () => {
    const viewer = guests.resolveGuest("d".repeat(32)).id;
    workspaces.updateMemberRole(workspaceId, viewer, "viewer");

    const error = refusal(() =>
      generation.generateApplication({ userId: viewer, workspaceId, prompt: PROMPT }),
    );

    expect((error as InstanceType<typeof HttpError>).status).toBe(403);
    expect(eventCount(viewer)).toBe(0);
    expect(appCount(viewer)).toBe(0);
  });
});
