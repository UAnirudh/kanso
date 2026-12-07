import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Every guest row was named from its device id (`Guest 9F3C`) and there was no
 * way to change it, so the roster, the activity feed, the audit sentences and the
 * layout picker identified people by a derived id. These tests pin the label
 * that fixes it: the caller's own row only, normalized before it is stored, with
 * the shared workspace's owner row out of reach.
 */

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "kanso-display-name-"));
process.env.DATABASE_PATH = path.join(directory, "test.db");

let db: typeof import("@/lib/db");
let guests: typeof import("@/lib/repo/guests");
let workspaces: typeof import("@/lib/repo/workspaces");
let profile: typeof import("@/lib/services/profile");
let HttpError: typeof import("@/lib/errors").HttpError;

const DEVICE_A = "a".repeat(32);
const DEVICE_B = "b".repeat(32);

let workspaceId: string;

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
  guests = await import("@/lib/repo/guests");
  workspaces = await import("@/lib/repo/workspaces");
  profile = await import("@/lib/services/profile");
  HttpError = (await import("@/lib/errors")).HttpError;

  workspaceId = workspaces.ensureSharedWorkspace();
});

afterAll(() => {
  db.getDb().close();
  fs.rmSync(directory, { recursive: true, force: true });
});

describe("display names", () => {
  it("starts as the generated guest label and can be replaced", () => {
    const guest = guests.resolveGuest(DEVICE_A);
    expect(guest.name).toBe("Guest AAAA");

    expect(profile.renameViewer({ userId: guest.id, name: "  Ari   Chen " })).toEqual({
      userId: guest.id,
      name: "Ari Chen",
    });

    // Written, not held in the response: a reload of the row reads the new name.
    expect(guests.resolveGuest(DEVICE_A).name).toBe("Ari Chen");
    expect(guests.getUserName(guest.id)).toBe("Ari Chen");
    expect(
      workspaces.listMembers(workspaceId).find((member) => member.userId === guest.id)?.name,
    ).toBe("Ari Chen");
  });

  it("refuses a blank or over-long name and leaves the old one in place", () => {
    const guest = guests.resolveGuest(DEVICE_B);
    const before = guest.name;

    expect(statusOf(() => profile.renameViewer({ userId: guest.id, name: "   " }))).toBe(400);
    expect(
      statusOf(() => profile.renameViewer({ userId: guest.id, name: "x".repeat(41) })),
    ).toBe(400);
    expect(guests.getUserName(guest.id)).toBe(before);

    // The limit applies to what is stored, so padding is not a rejection.
    const longest = "y".repeat(40);
    expect(profile.renameViewer({ userId: guest.id, name: `  ${longest}  ` }).name).toBe(longest);

    // A one-line label: a newline or a tab cannot split a roster row.
    expect(profile.renameViewer({ userId: guest.id, name: "Ari\nChen\tOkafor" }).name).toBe(
      "Ari Chen Okafor",
    );
  });

  it("renames only the caller's row and never the workspace owner", () => {
    const author = guests.resolveGuest(DEVICE_A);
    const reader = guests.resolveGuest(DEVICE_B);

    profile.renameViewer({ userId: reader.id, name: "Ari Chen" });
    expect(guests.getUserName(author.id)).toBe("Ari Chen");

    // A name is a label, not a key: two members may choose the same reading.
    expect(
      workspaces.listMembers(workspaceId).filter((member) => member.name === "Ari Chen"),
    ).toHaveLength(2);

    // The shared workspace is owned by the system row; `is_system = 0` keeps it
    // out of every rename, including one aimed at its id directly.
    expect(statusOf(() => guests.updateUserName(workspaces.SHARED_OWNER_ID, "Mine now"))).toBe(404);
    expect(guests.getUserName(workspaces.SHARED_OWNER_ID)).toBe(workspaces.SHARED_WORKSPACE_NAME);
  });
});
