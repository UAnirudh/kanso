/**
 * Writes a consistent, verified snapshot of the SQLite database.
 *   node scripts/backup.mjs            → backups/kanso-YYYYMMDDTHHMMSSZ.db
 *   node scripts/backup.mjs D:/backups → that directory instead
 *
 * `VACUUM INTO` copies the database through SQLite itself, so the copy cannot
 * catch a half-written page or a WAL that has not been checkpointed — a plain
 * file copy of a live database can, which is what makes the volume "not a
 * backup" (README). The copy is then opened and checked before it is reported as
 * usable, because a backup nobody verified is a guess.
 *
 * Plain Node ESM, like scripts/migrate.mjs: it has to run on the host and in the
 * container without a bundler.
 */
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

const configured = process.env.DATABASE_PATH?.trim() || ".data/kanso.db";
const source = path.isAbsolute(configured) ? configured : path.join(process.cwd(), configured);

if (!fs.existsSync(source)) {
  console.error(`No database at ${source}. Nothing to back up.`);
  process.exit(1);
}

const destination = path.resolve(process.argv[2]?.trim() || "backups");
fs.mkdirSync(destination, { recursive: true });

// Colons are illegal in Windows filenames, so the timestamp is compact rather
// than ISO 8601; it is still UTC and still sorts chronologically.
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
const target = path.join(destination, `kanso-${stamp}.db`);

const db = new Database(source);
try {
  db.pragma("busy_timeout = 5000");
  // A SQL string literal, not a parameter: VACUUM INTO takes no bound values.
  db.prepare("VACUUM INTO ?").run(target);
} catch (error) {
  console.error(`Backup failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
} finally {
  db.close();
}

// Reopen the copy in isolation and prove it is readable, self-consistent and
// holds the rows the running app needs — a truncated file reports `ok` to
// nothing, but a copy of the wrong database would still pass `integrity_check`,
// so the row counts are part of the check.
const copy = new Database(target, { readonly: true });
try {
  const integrity = copy.prepare("PRAGMA integrity_check").pluck().get();
  if (integrity !== "ok") {
    console.error(`Backup at ${target} failed integrity_check: ${integrity}`);
    process.exit(1);
  }

  const violations = copy.prepare("PRAGMA foreign_key_check").all();
  if (violations.length > 0) {
    console.error(`Backup at ${target} has ${violations.length} foreign key violation(s).`);
    process.exit(1);
  }

  const counts = {
    users: copy.prepare("SELECT COUNT(*) FROM users").pluck().get(),
    apps: copy.prepare("SELECT COUNT(*) FROM apps").pluck().get(),
    records: copy.prepare("SELECT COUNT(*) FROM app_records").pluck().get(),
    interfaces: copy.prepare("SELECT COUNT(*) FROM user_interfaces").pluck().get(),
  };
  const migrations = copy.prepare("SELECT COUNT(*) FROM schema_migrations").pluck().get();
  const bytes = fs.statSync(target).size;

  console.log(`Backup written: ${target} (${(bytes / 1024).toFixed(0)} KB)`);
  console.log(
    `Verified: integrity ok, no foreign key violations, ${migrations} migration(s), ` +
      `${counts.users} user(s), ${counts.apps} app(s), ${counts.records} record(s), ` +
      `${counts.interfaces} interface(s).`,
  );
} catch (error) {
  console.error(
    `Backup at ${target} could not be verified: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
} finally {
  copy.close();
}
