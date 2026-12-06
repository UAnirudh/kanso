import { z } from "zod";
import { newId, nowIso, transaction } from "../db";
import { badRequest, forbidden, notFound } from "../errors";
import {
  MAX_COMPONENTS_PER_PAGE,
  createEmptyDocument,
  normalizeDocument,
} from "../interface/engine";
import { createUserInterface, writeBaseDefinition } from "../interface/store";
import {
  ACCENTS,
  DENSITIES,
  PAGE_LAYOUTS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  THEMES,
  type AppPage,
  type InterfaceDocument,
  type InterfaceNode,
  type PageSurface,
} from "../interface/types";
import { insertApp, type App } from "../repo/apps";
import { ensureSharedWorkspace, getMembership } from "../repo/workspaces";
import { EXPORT_FORMAT } from "./export";
import { assertCanCreateApplication } from "./generation";

/**
 * The way back for `GET /api/apps/[appId]/export`.
 *
 * ADR-24 shipped the export and said plainly that nothing imported it: an export
 * recovered what existed when it ran, but getting it back in meant restoring a
 * database file. This closes that loop without touching the export format, so a
 * file written today stays readable.
 *
 * Everything here treats the file as untrusted input, exactly like a request
 * body: the shape is checked with Zod, the page keys are a small validated
 * vocabulary, and both interface documents go through `normalizeDocument` before
 * they are stored, because a document is the one thing the renderer trusts.
 */
export const IMPORT_LIMITS = { pages: 6, records: 500 } as const;

const PAGE_ICONS = new Set([
  "layout-dashboard",
  "columns-3",
  "calendar-days",
  "chart-column",
  "sun",
]);

const pageKeySchema = z
  .string()
  .regex(/^[a-z][a-z0-9_-]{0,23}$/, "Use lowercase letters, digits, - and _ (at most 24 characters).");

const pageSchema = z.object({
  key: pageKeySchema,
  title: z.string().trim().min(1).max(40),
  icon: z.string().max(40).optional(),
});

/**
 * Only the fields the importer uses are declared; Zod strips the rest (`id`,
 * `appId`, `createdBy`, `assigneeId`, dates of another database's guests), which
 * is the point: an id from the exporting instance names nothing here.
 */
const recordSchema = z.object({
  kind: z.enum(["task", "note"]),
  title: z.string().trim().min(1).max(140),
  description: z.string().max(2000).default(""),
  status: z.enum(TASK_STATUSES).nullable().default(null),
  priority: z.enum(TASK_PRIORITIES).nullable().default(null),
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
    .nullable()
    .default(null),
  position: z.number().int().min(0).max(100_000).default(0),
  createdAt: z.string().min(1).max(40).optional(),
  updatedAt: z.string().min(1).max(40).optional(),
  completedAt: z.string().min(1).max(40).nullable().optional(),
});

const exportSchema = z
  .object({
    format: z.literal(EXPORT_FORMAT),
    app: z.object({
      name: z.string().trim().min(1).max(120),
      description: z.string().max(500).default(""),
      template: z.string().max(40).default("imported"),
    }),
    pages: z.array(pageSchema).min(1).max(IMPORT_LIMITS.pages),
    records: z.array(recordSchema).max(IMPORT_LIMITS.records).default([]),
    interface: z.unknown().optional(),
    base: z.unknown().optional(),
  })
  .superRefine((value, context) => {
    const seen = new Set<string>();
    value.pages.forEach((page, index) => {
      if (seen.has(page.key)) {
        context.addIssue({
          code: "custom",
          path: ["pages", index, "key"],
          message: `"${page.key}" appears twice.`,
        });
      }
      seen.add(page.key);
    });
  });

function asObject(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Rebuilds a document from the fields the engine knows instead of casting the
 * file's JSON. `normalizeDocument` repairs props and layout, but it expects a
 * document shape and would throw on a string where `pages` should be.
 */
function rebuildDocument(input: unknown, pageKeys: string[]): InterfaceDocument {
  const document = createEmptyDocument(pageKeys);
  const source = asObject(input);
  if (!source) return document;

  if (THEMES.includes(source.theme as InterfaceDocument["theme"])) {
    document.theme = source.theme as InterfaceDocument["theme"];
  }
  if (ACCENTS.includes(source.accent as InterfaceDocument["accent"])) {
    document.accent = source.accent as InterfaceDocument["accent"];
  }
  if (DENSITIES.includes(source.density as InterfaceDocument["density"])) {
    document.density = source.density as InterfaceDocument["density"];
  }

  const nav = asObject(source.nav);
  if (nav) {
    document.nav = {
      collapsed: Boolean(nav.collapsed),
      width: nav.width === "compact" ? "compact" : "default",
    };
  }

  const homePage = typeof source.homePage === "string" ? source.homePage : "";
  if (pageKeys.includes(homePage)) document.homePage = homePage;

  const pages = asObject(source.pages) ?? {};
  for (const key of pageKeys) {
    const page = asObject(pages[key]);
    if (!page) continue;
    const components = Array.isArray(page.components)
      ? page.components
          .filter((node): node is InterfaceNode => asObject(node) !== null)
          .slice(0, MAX_COMPONENTS_PER_PAGE)
      : [];
    document.pages[key] = {
      pageId: key,
      layout: PAGE_LAYOUTS.includes(page.layout as PageSurface["layout"])
        ? (page.layout as PageSurface["layout"])
        : "grid",
      components,
    };
  }

  return document;
}

export interface ImportResult {
  app: App;
  pages: AppPage[];
  records: number;
  warnings: string[];
}

/**
 * Creates a new application from an export. It never overwrites the source: the
 * file carries ids from another database, so "the same application" is not
 * something this one can resolve, and an import that could update rows would need
 * a conflict policy the format does not have.
 *
 * The documents are normalised before they are stored, so a hand-edited file
 * cannot put an unknown component in front of the renderer.
 */
export function importAppExport(input: {
  userId: string;
  workspaceId?: string;
  payload: unknown;
}): ImportResult {
  const workspaceId = input.workspaceId ?? ensureSharedWorkspace();
  const role = getMembership(workspaceId, input.userId);
  if (!role) throw notFound("That workspace does not exist.");
  if (role === "viewer") {
    throw forbidden("Viewers cannot import applications. Ask an admin for edit access.");
  }

  const parsed = exportSchema.safeParse(input.payload);
  if (!parsed.success) {
    throw badRequest(
      `That file is not a ${EXPORT_FORMAT} export.`,
      parsed.error.issues.map(
        (issue) => `${issue.path.join(".") || "file"}: ${issue.message}`,
      ),
    );
  }
  const file = parsed.data;

  // Import creates an application, so it spends the budget generation spends:
  // otherwise a loop could generate five and import the rest without a ceiling.
  assertCanCreateApplication(input.userId);

  const pageKeys = file.pages.map((page) => page.key);
  // The base is what the next teammate forks, so it is restored too; falling back
  // to the personal document keeps an older file (or a hand-written one) usable.
  const base = normalizeDocument(
    rebuildDocument(file.base ?? file.interface, pageKeys),
    { pageKeys },
  ).document;
  const personal = normalizeDocument(
    rebuildDocument(file.interface ?? file.base, pageKeys),
    { pageKeys },
  );

  const created = transaction((db) => {
    const { app, pages } = insertApp({
      workspaceId,
      name: file.app.name,
      description: file.app.description,
      template: file.app.template,
      createdBy: input.userId,
      pages: file.pages.map((page) => ({
        key: page.key,
        title: page.title,
        icon: page.icon && PAGE_ICONS.has(page.icon) ? page.icon : "layout-dashboard",
      })),
    });

    for (const page of pages) {
      const surface = base.pages[page.key];
      if (surface) writeBaseDefinition(app.id, page.key, surface);
    }

    createUserInterface({
      appId: app.id,
      userId: input.userId,
      document: personal.document,
      label: "Restored from an export",
      kind: "init",
    });

    const insertRecord = db.prepare(
      `INSERT INTO app_records
        (id, app_id, kind, title, description, status, priority, due_date, position,
         assignee_id, created_by, created_at, updated_at, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
    );
    const now = nowIso();
    for (const record of file.records) {
      const createdAt = record.createdAt ?? now;
      const updatedAt = record.updatedAt ?? createdAt;
      insertRecord.run(
        newId("rec"),
        app.id,
        record.kind,
        record.title,
        record.description,
        record.status,
        record.priority,
        record.dueDate,
        record.position,
        // The exporting guest does not exist here, and an assignee id would break
        // the foreign key; whoever restores the file is the author of the copy.
        input.userId,
        createdAt,
        updatedAt,
        record.completedAt ?? (record.status === "done" ? updatedAt : null),
      );
    }

    return { app, pages };
  });

  return {
    app: created.app,
    pages: created.pages,
    records: file.records.length,
    warnings: personal.warnings,
  };
}
