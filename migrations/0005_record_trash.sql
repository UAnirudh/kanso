-- Deleting a task or note used to remove the row. In a shared workspace where a
-- misclick cannot be undone, that is the one operation with no recovery path; the
-- snapshot is an operator tool and rewinds everyone. A tombstone keeps the row,
-- its position and its author, while every live query filters it out. `deleted_by`
-- is nullable because the deleting identity may later be removed; the row still
-- has to be restorable.
ALTER TABLE app_records ADD COLUMN deleted_at TEXT;
ALTER TABLE app_records ADD COLUMN deleted_by TEXT REFERENCES users(id) ON DELETE SET NULL;

-- The trash list is per app and ordered by deletion time; live queries filter
-- `deleted_at IS NULL`, which the existing (app_id, kind) index already serves.
CREATE INDEX IF NOT EXISTS idx_records_trash ON app_records(app_id, deleted_at);
