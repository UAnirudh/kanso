import { getDb, newId, nowIso } from "../db";

/**
 * Shared-data administration: the four actions a guest can take that change
 * what everyone else sees. Task and note edits are collaborative content, not
 * administration, and are already covered by the revision history.
 */
export type AuditAction = "app.rename" | "app.delete" | "member.role" | "member.remove";

export interface AuditEvent {
  id: string;
  workspaceId: string;
  appId: string | null;
  actorId: string | null;
  actorName: string;
  action: AuditAction;
  targetType: "app" | "member";
  targetId: string;
  targetName: string;
  detail: string;
  createdAt: string;
}

export interface RecordAuditInput {
  workspaceId: string;
  appId?: string | null;
  actorId: string;
  actorName: string;
  action: AuditAction;
  targetType: "app" | "member";
  targetId: string;
  targetName: string;
  /** What changed: the previous name, the new role, the role that was removed. */
  detail?: string;
}

/**
 * The trail is append-only: no update or delete function exists, and the table
 * has no foreign keys, so an event outlives the application or membership it
 * describes. Names are snapshotted at write time for the same reason.
 */
export function recordAudit(input: RecordAuditInput): void {
  getDb()
    .prepare(
      `INSERT INTO audit_events
         (id, workspace_id, app_id, actor_id, actor_name, action, target_type,
          target_id, target_name, detail, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      newId("aud"),
      input.workspaceId,
      input.appId ?? null,
      input.actorId,
      input.actorName,
      input.action,
      input.targetType,
      input.targetId,
      input.targetName,
      input.detail ?? "",
      nowIso(),
    );
}

/** Newest first; `rowid` keeps same-millisecond events in insertion order. */
export function listAuditEvents(workspaceId: string, limit = 20): AuditEvent[] {
  const safeLimit = Math.max(1, Math.min(limit, 100));
  return getDb()
    .prepare(
      `SELECT id, workspace_id AS workspaceId, app_id AS appId,
              actor_id AS actorId, actor_name AS actorName, action,
              target_type AS targetType, target_id AS targetId,
              target_name AS targetName, detail, created_at AS createdAt
         FROM audit_events
        WHERE workspace_id = ?
        ORDER BY created_at DESC, rowid DESC
        LIMIT ?`,
    )
    .all(workspaceId, safeLimit) as AuditEvent[];
}
