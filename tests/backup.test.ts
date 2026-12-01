import { spawnSync } from "node:child_process";
import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * The backup script is the only recovery path the app has, so it is tested as the
 * operator runs it: a child process against a real database, with the copy then
 * opened and read back. The failure cases matter as much as the success — a copy
 * that verifies nothing, or a script that happily "backs up" a database that does
 * not exist, would be worse than no script.
 */

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "kanso-backup-"));
const databaseFile = path.join(directory, "test.db");
const scriptPath = path.join(process.cwd(), "scripts", "backup.mjs");
process.env.DATABASE_PATH = databaseFile;

let db: typeof import("@/lib/db");
let guests: typeof import("@/lib/repo/guests");
let workspaces: typeof import("@/lib/repo/workspaces");
let guestId: string;

function runBackup(destination: string, databasePath = databaseFile) {
  return spawnSync(process.execPath, [scriptPath, destination], {
    encoding: "utf8",
    env: { ...process.env, DATABASE_PATH: databasePath },
  });
}

function snapshotsIn(destination: string): string[] {
  return fs.existsSync(destination) ? fs.readdirSync(destination).filter((f) => f.endsWith(".db")) : [];
}

beforeAll(async () => {
  db = await import("@/lib/db");
  guests = await import("@/lib/repo/guests");
  workspaces = await import("@/lib/repo/workspaces");

  workspaces.ensureSharedWorkspace();
  guestId = guests.resolveGuest("c".repeat(32)).id;
});

afterAll(() => {
  db.getDb().close();
  fs.rmSync(directory, { recursive: true, force: true });
});

describe("scripts/backup.mjs", () => {
  it("writes a snapshot that opens, verifies and holds the live rows", () => {
    const destination = path.join(directory, "snapshots");
    const result = runBackup(destination);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Verified: integrity ok");

    const [snapshot] = snapshotsIn(destination);
    expect(snapshot).toMatch(/^kanso-\d{8}T\d{6}Z\.db$/);

    const copy = new Database(path.join(destination, snapshot!), { readonly: true });
    try {
      expect(copy.prepare("PRAGMA integrity_check").pluck().get()).toBe("ok");
      expect(copy.prepare("PRAGMA foreign_key_check").all()).toHaveLength(0);
      expect(copy.prepare("SELECT id FROM users WHERE id = ?").pluck().get(guestId)).toBe(guestId);
    } finally {
      copy.close();
    }
  });

  it("refuses to invent a database when the source is missing", () => {
    const destination = path.join(directory, "missing-source");
    const result = runBackup(destination, path.join(directory, "nope", "absent.db"));

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Nothing to back up");
    expect(snapshotsIn(destination)).toHaveLength(0);
  });
});
