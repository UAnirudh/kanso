import { nowIso } from "../db";
import type { InterfaceDocument } from "../interface/types";
import { listRevisions, readBaseDocument, readUserInterfaceDocument } from "../interface/store";
import { getPages, requireAppAccess, type App, type AppAccess } from "../repo/apps";
import { listRecords } from "../repo/records";
import type { AppPage, AppRecord } from "../interface/types";

/**
 * Everything one member can see of one application, as one JSON document.
 *
 * Two things are missing from the app and would otherwise be unrecoverable: the
 * Render disk is not a backup, and a record is hard-deleted with no trash. The
 * interface document is per user, so "export the app" means "the app's shared
 * data plus my view of it" — a teammate exports their own view, not somebody
 * else's (invariant 7).
 *
 * The format name is versioned because the payload is meant to be read by
 * something other than this codebase later.
 */
export const EXPORT_FORMAT = "kanso.export.v1";

export interface AppExport {
  format: typeof EXPORT_FORMAT;
  exportedAt: string;
  app: App;
  role: AppAccess["role"];
  pages: AppPage[];
  records: AppRecord[];
  /** The caller's own interface document — what they actually see. */
  interface: InterfaceDocument;
  /** The generated definition every member starts from. */
  base: InterfaceDocument;
  /** Revision summaries; the full snapshots are the bulk of the database. */
  history: Array<{
    id: string;
    kind: string;
    label: string;
    createdAt: string;
    operations: unknown[];
  }>;
}

/**
 * Authorization lives here, not in the route, so a second caller cannot forget
 * it: `requireAppAccess` resolves app → workspace → membership → role and an
 * outsider gets the same 403 the rest of the API gives.
 */
export function buildAppExport(input: { appId: string; userId: string }): AppExport {
  const access = requireAppAccess(input.appId, input.userId);
  const pages = getPages(access.app.id);
  const base = readBaseDocument(access.app.id, pages);

  return {
    format: EXPORT_FORMAT,
    exportedAt: nowIso(),
    app: access.app,
    role: access.role,
    pages,
    records: listRecords(access.app.id),
    interface: readUserInterfaceDocument(access.app.id, input.userId) ?? base,
    base,
    history: listRevisions(access.app.id, input.userId).map((revision) => ({
      id: revision.id,
      kind: revision.kind,
      label: revision.label,
      createdAt: revision.createdAt,
      operations: revision.operations,
    })),
  };
}

/** `My App / Q3` → `my-app-q3`, so a download has a filename instead of a blob. */
export function exportFilename(app: App): string {
  const slug = app.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `kanso-${slug || "app"}.json`;
}
