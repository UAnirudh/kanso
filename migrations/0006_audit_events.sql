-- Who changed shared data, and what it looked like before.
--
-- Deliberately no foreign keys: this is an append-only log, not a view over the
-- rows it describes. An event must survive the application it deletes and the
-- member it removes, so names are snapshots and ids are kept only for joining
-- while the row still exists. An FK here would either cascade the evidence away
-- or block the delete it records.
CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  app_id TEXT,
  actor_id TEXT,
  actor_name TEXT NOT NULL,
  action TEXT NOT NULL CHECK (
    action IN ('app.rename', 'app.delete', 'member.role', 'member.remove')
  ),
  target_type TEXT NOT NULL CHECK (target_type IN ('app', 'member')),
  target_id TEXT NOT NULL,
  target_name TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_workspace
  ON audit_events (workspace_id, created_at DESC);
