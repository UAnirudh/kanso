import { HttpError } from "../errors";
import { updateUserName } from "../repo/guests";

/**
 * A name is a label people read, not an identity the server authorizes on
 * (AGENTS.md invariant 5). Nothing keys off it — memberships, sessions and
 * interface documents are all by id — so the only rules are the ones a reader
 * needs: non-empty, one line, and short enough for a roster row.
 *
 * The length limit is applied to the normalized result, not the input, so a name
 * that is 40 characters plus surrounding space is accepted rather than rejected
 * for something the user cannot see.
 */
export const DISPLAY_NAME_MAX = 40;

export function normalizeDisplayName(raw: string): string {
  // Control characters become spaces first, so a newline or a tab cannot arrive
  // as a line break in the roster, the audit trail or the layout label.
  const collapsed = raw
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!collapsed) {
    throw new HttpError(400, "Add a name to show your teammates.");
  }
  if (collapsed.length > DISPLAY_NAME_MAX) {
    throw new HttpError(400, `Use ${DISPLAY_NAME_MAX} characters or fewer.`);
  }
  return collapsed;
}

/**
 * Renames the caller's own row. There is no target parameter on purpose: the
 * route resolves the id from the session or device cookie, so a request cannot
 * name somebody else, and an admin has no path to rename a member.
 */
export function renameViewer(input: { userId: string; name: string }): {
  userId: string;
  name: string;
} {
  const name = normalizeDisplayName(input.name);
  updateUserName(input.userId, name);
  return { userId: input.userId, name };
}
