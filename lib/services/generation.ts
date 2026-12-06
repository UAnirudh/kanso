import { nowDate } from "../clock";
import { getDb, newId, nowIso, transaction } from "../db";
import { badRequest, forbidden, HttpError, notFound } from "../errors";
import { insertApp, requireAppAccess, updateApp, type App, type AppAccess } from "../repo/apps";
import { recordAudit } from "../repo/audit";
import { getUserName } from "../repo/guests";
import { consumeRateLimit } from "../repo/rate-limit";
import { getMembership, type Role } from "../repo/workspaces";
import { buildDocumentFromTemplate, selectTemplate } from "../interface/templates";
import { writeBaseDefinition, createUserInterface } from "../interface/store";
import type { InterfaceDocument } from "../interface/types";
import type { AppRecord, TaskPriority, TaskStatus } from "../interface/types";

export interface GenerationResult {
  app: App;
  document: InterfaceDocument;
  seededTasks: number;
}

function nodeIdFactory(): () => string {
  return () => `cmp_${globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`;
}

/**
 * Generation is the one expensive action with no natural ceiling.
 *
 * Every call inserts an application, eight seeded tasks, two notes, the base
 * definitions and an `init` revision into the workspace everyone shares, and the
 * caller is a guest cookie by default (T-010). The credential and AI budgets
 * cannot see it, so a loop could fill every teammate's dashboard. Five in a
 * quarter of an hour is generous for someone comparing a few templates and far
 * below what a script needs; the bucket is keyed by the identity that will own
 * the rows, not by network, because one office can share an address.
 *
 * Restoring an export creates an application too, so it spends this budget rather
 * than opening a second, uncapped way into the same shared workspace.
 */
const APP_CREATE_LIMIT = 5;
const APP_CREATE_WINDOW_MS = 15 * 60 * 1000;

export function assertCanCreateApplication(userId: string): void {
  if (
    !consumeRateLimit(
      `app-create:${userId}`,
      APP_CREATE_LIMIT,
      APP_CREATE_WINDOW_MS,
    )
  ) {
    throw new HttpError(
      429,
      `You have created ${APP_CREATE_LIMIT} applications in the last ${
        APP_CREATE_WINDOW_MS / 60_000
      } minutes. Wait a few minutes — applications are shared with everyone in the workspace.`,
    );
  }
}

function relativeDate(offsetDays: number): string {
  const date = nowDate();
  date.setUTCHours(12, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

interface SeedTask {
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueOffset: number | null;
  description?: string;
}

const PROJECT_SEEDS: SeedTask[] = [
  {
    title: "Draft the Q3 product brief",
    status: "done",
    priority: "high",
    dueOffset: -6,
    description: "Outline goals, non-goals and the metric we are moving.",
  },
  {
    title: "Review the onboarding flow",
    status: "in_progress",
    priority: "high",
    dueOffset: 2,
  },
  { title: "Fix billing webhook retries", status: "todo", priority: "urgent", dueOffset: 1 },
  {
    title: "Ship changelog for 2.4",
    status: "todo",
    priority: "medium",
    dueOffset: -2,
    description: "Overdue on purpose so the UI has something to prioritise.",
  },
  { title: "Design empty states", status: "in_progress", priority: "medium", dueOffset: 5 },
  { title: "Interview three customers", status: "todo", priority: "low", dueOffset: 7 },
  {
    title: "Archive stale experiment flags",
    status: "done",
    priority: "low",
    dueOffset: -11,
  },
  { title: "Triage support inbox", status: "todo", priority: "medium", dueOffset: 3 },
];

const PERSONAL_SEEDS: SeedTask[] = [
  { title: "Plan the week", status: "in_progress", priority: "medium", dueOffset: 0 },
  { title: "Ship the side project update", status: "todo", priority: "high", dueOffset: -1 },
  { title: "Read 30 pages", status: "todo", priority: "low", dueOffset: 1 },
  { title: "Long run", status: "done", priority: "medium", dueOffset: -3 },
  { title: "Inbox to zero", status: "todo", priority: "medium", dueOffset: 2 },
];

const NOTES = [
  {
    title: "Decision log",
    description:
      "Agreed to keep the shared data model fixed and let each person arrange their own interface.",
  },
  {
    title: "Open question",
    description: "Should overdue tasks float to the top of every list by default?",
  },
];

export function generateApplication(input: {
  userId: string;
  workspaceId: string;
  prompt: string;
  name?: string;
}): GenerationResult {
  const role: Role | null = getMembership(input.workspaceId, input.userId);
  if (!role) throw notFound("That workspace does not exist.");
  if (role === "viewer") {
    throw forbidden("Viewers cannot create applications. Ask an admin for edit access.");
  }

  // After the role check, before any insert: a refusal must leave no app, record,
  // interface or revision behind, and a viewer's 403 must not spend the budget.
  assertCanCreateApplication(input.userId);

  const template = selectTemplate(input.prompt);
  const appName =
    input.name?.trim() ||
    (template.id === "personal" ? "Personal tracker" : "Project workspace");

  const pages = template.pages.map((page) => ({
    key: page.key,
    title: page.title,
    icon: page.icon,
  }));

  const { app, pages: createdPages } = insertApp({
    workspaceId: input.workspaceId,
    name: appName,
    description: input.prompt.trim(),
    template: template.id,
    createdBy: input.userId,
    pages,
  });

  const document = buildDocumentFromTemplate(template, {
    idFactory: nodeIdFactory(),
    theme: "light",
  });

  for (const page of template.pages) {
    const surface = document.pages[page.key];
    if (surface) writeBaseDefinition(app.id, page.key, surface);
  }

  createUserInterface({
    appId: app.id,
    userId: input.userId,
    document,
    label: "Generated from your description",
    kind: "init",
  });

  const db = getDb();
  const now = nowIso();
  const seeds = template.id === "personal" ? PERSONAL_SEEDS : PROJECT_SEEDS;

  const insertSeeds = db.transaction(() => {
    seeds.forEach((seed, index) => {
      db.prepare(
        `INSERT INTO app_records
          (id, app_id, kind, title, description, status, priority, due_date, position,
           assignee_id, created_by, created_at, updated_at, completed_at)
         VALUES (?, ?, 'task', ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
      ).run(
        newId("rec"),
        app.id,
        seed.title,
        seed.description ?? "",
        seed.status,
        seed.priority,
        seed.dueOffset === null ? null : relativeDate(seed.dueOffset),
        (index + 1) * 10,
        input.userId,
        now,
        now,
        seed.status === "done" ? now : null,
      );
    });
    NOTES.forEach((note, index) => {
      db.prepare(
        `INSERT INTO app_records
          (id, app_id, kind, title, description, status, priority, due_date, position,
           assignee_id, created_by, created_at, updated_at, completed_at)
         VALUES (?, ?, 'note', ?, ?, NULL, NULL, NULL, ?, NULL, ?, ?, ?, NULL)`,
      ).run(
        newId("rec"),
        app.id,
        note.title,
        note.description,
        900 + index,
        input.userId,
        now,
        now,
      );
    });
  });
  insertSeeds();

  void createdPages;
  return { app, document, seededTasks: seeds.length };
}

/**
 * Renaming and deleting an application changes the workspace everyone shares, so
 * the check lives here rather than in the route or server action that calls it:
 * every entry point gets the same answer, and a new caller cannot forget it.
 */
function requireManageableApp(
  appId: string,
  userId: string,
  action: "rename" | "delete",
): AppAccess {
  const access = requireAppAccess(appId, userId);
  if (!access.canManage) {
    throw forbidden(`Only workspace admins can ${action} applications.`);
  }
  return access;
}

export function renameApplication(input: {
  appId: string;
  userId: string;
  name: string;
  description?: string;
}): App {
  const access = requireManageableApp(input.appId, input.userId, "rename");
  const previousName = access.app.name;
  const name = input.name.trim();
  if (name.length < 2) throw badRequest("Give the application a name.");
  if (name.length > 60) throw badRequest("Keep the name under 60 characters.");
  return transaction(() => {
    const updated = updateApp(access.app.id, { name, description: input.description });
    // A description-only edit is not a rename; do not fill the trail with no-ops.
    if (updated.name !== previousName) {
      recordAudit({
        workspaceId: access.workspace.id,
        appId: access.app.id,
        actorId: input.userId,
        actorName: getUserName(input.userId) ?? "A removed guest",
        action: "app.rename",
        targetType: "app",
        targetId: access.app.id,
        targetName: updated.name,
        detail: previousName,
      });
    }
    return updated;
  });
}

export function deleteApplication(input: { appId: string; userId: string }): void {
  const access = requireManageableApp(input.appId, input.userId, "delete");
  // The event is written before the row disappears, in the same transaction: a
  // failed write must not leave an untraceable delete, and the log has no foreign
  // keys, so it survives the cascade either way.
  transaction((db) => {
    recordAudit({
      workspaceId: access.workspace.id,
      appId: access.app.id,
      actorId: input.userId,
      actorName: getUserName(input.userId) ?? "A removed guest",
      action: "app.delete",
      targetType: "app",
      targetId: access.app.id,
      targetName: access.app.name,
      detail: access.app.template,
    });
    db.prepare("DELETE FROM apps WHERE id = ?").run(access.app.id);
  });
}

export type { AppRecord };
