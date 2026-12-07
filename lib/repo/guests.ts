import { getDb, newId, nowIso, transaction } from "../db";
import { HttpError } from "../errors";
import { joinSharedWorkspace } from "./workspaces";

/** A guest is one browser: the row behind its workspace memberships. */
export interface Guest {
  id: string;
  name: string;
}

/** The name a browser is minted with: readable, stable for one device id, and
 * recognisably a placeholder rather than a person's name. */
export function guestName(deviceId: string): string {
  return `Guest ${deviceId.slice(0, 4).toUpperCase()}`;
}

/**
 * True for a name Kanso minted for a browser, including the disambiguated
 * `Guest ABCD (2)` form. A placeholder is not a person's name: it must not
 * survive into an account or prefill a name field.
 */
export function isGuestName(name: string | null | undefined): boolean {
  return Boolean(name && /^Guest [0-9A-F]{4}( \(\d+\))?$/.test(name));
}

/**
 * Signing out mints a fresh guest from the same device id (claiming cleared the
 * row's `device_id`, not the cookie), so the plain name is already taken and the
 * roster would show two identical "Guest ABCD" rows an admin cannot tell apart.
 */
function uniqueGuestName(deviceId: string): string {
  const base = guestName(deviceId);
  const taken = getDb().prepare("SELECT 1 FROM users WHERE name = ?");
  if (!taken.get(base)) return base;
  for (let suffix = 2; suffix <= 99; suffix += 1) {
    const candidate = `${base} (${suffix})`;
    if (!taken.get(candidate)) return candidate;
  }
  return `${base} ${Date.now().toString(36).toUpperCase()}`;
}

/** The name to snapshot into an audit event; a removed guest keeps the row it wrote. */
export function getUserName(userId: string): string | null {
  const row = getDb()
    .prepare("SELECT name FROM users WHERE id = ?")
    .get(userId) as { name: string } | undefined;
  return row?.name ?? null;
}

/**
 * Replaces the label on one row and nothing else: the id, the device cookie,
 * memberships, interface documents and revisions stay put. `is_system = 0` is in
 * the WHERE so the shared workspace's owner row cannot be renamed even by id; a
 * name is what people read, never what the server authorizes on.
 */
export function updateUserName(userId: string, name: string): void {
  const result = getDb()
    .prepare("UPDATE users SET name = ? WHERE id = ? AND is_system = 0")
    .run(name, userId);
  if (result.changes === 0) {
    throw new HttpError(404, "That identity no longer exists.");
  }
}

function findByDevice(deviceId: string): Guest | null {
  const row = getDb()
    .prepare("SELECT id, name FROM users WHERE device_id = ?")
    .get(deviceId) as Guest | undefined;
  return row ?? null;
}

/**
 * Idempotent: the guest row for a device, created on first sight together with
 * its membership of the shared workspace.
 *
 * The unique index on `users.device_id` plus a re-check inside the write
 * transaction keep two simultaneous first requests from creating two guests for
 * one browser. The row is kept if the cookie later disappears, so its interface
 * documents and revisions are not thrown away; the next cookie simply becomes a
 * new guest that can still manage the workspace.
 */
export function resolveGuest(deviceId: string): Guest {
  const existing = findByDevice(deviceId);
  if (existing) return existing;

  return transaction(() => {
    const raced = findByDevice(deviceId);
    if (raced) return raced;

    const now = nowIso();
    const guest: Guest = { id: newId("usr"), name: uniqueGuestName(deviceId) };
    getDb()
      .prepare("INSERT INTO users (id, name, created_at, device_id) VALUES (?, ?, ?, ?)")
      .run(guest.id, guest.name, now, deviceId);
    joinSharedWorkspace(guest.id, now);
    return guest;
  });
}
