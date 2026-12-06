import { getPages, type AppAccess } from "../repo/apps";
import { getMembership, listMembers } from "../repo/workspaces";
import { HttpError } from "../errors";
import type { InterfaceOperation } from "./operations";
import {
  applyOperations,
  cloneDocument,
  normalizeDocument,
  type ApplyResult,
} from "./engine";
import {
  createUserInterface,
  getRevision,
  listAppLayouts,
  listRevisions,
  previousRevisionDocument,
  readBaseDocument,
  readUserInterfaceDocument,
  saveUserInterface,
  type RevisionKind,
} from "./store";
import { diffDocuments } from "./diff";
import type { InterfaceDocument } from "./types";

export interface LoadedInterface {
  document: InterfaceDocument;
  pages: ReturnType<typeof getPages>;
  pageKeys: string[];
}

/**
 * Loads the calling user's interface. If they have never opened the app, their
 * personal interface is forked from the generated base definition and recorded
 * as their first revision, so teammates keep the original.
 */
export function loadInterface(access: AppAccess, userId: string): LoadedInterface {
  const pages = getPages(access.app.id);
  const pageKeys = pages.map((page) => page.key);
  const stored = readUserInterfaceDocument(access.app.id, userId);

  if (stored) {
    const normalized = normalizeDocument(stored, { pageKeys });
    return { document: normalized.document, pages, pageKeys };
  }

  const base = readBaseDocument(access.app.id, pages);
  const { document } = normalizeDocument(cloneDocument(base), { pageKeys });
  createUserInterface({
    appId: access.app.id,
    userId,
    document,
    label: "Starting interface",
    kind: "init",
  });
  return { document, pages, pageKeys };
}

export interface SaveResult {
  document: InterfaceDocument;
  revisionId: string;
  warnings: string[];
}

export function saveInterface(input: {
  access: AppAccess;
  userId: string;
  document: InterfaceDocument;
  kind: RevisionKind;
  label: string;
  operations?: unknown[];
  aiRequestId?: string | null;
}): SaveResult {
  const pages = getPages(input.access.app.id);
  const pageKeys = pages.map((page) => page.key);
  const normalized = normalizeDocument(input.document, { pageKeys });
  const { revisionId } = saveUserInterface({
    appId: input.access.app.id,
    userId: input.userId,
    document: normalized.document,
    kind: input.kind,
    label: input.label,
    operations: input.operations,
    aiRequestId: input.aiRequestId,
  });
  return { document: normalized.document, revisionId, warnings: normalized.warnings };
}

/** Shared entry point for AI proposals and visual editing. */
export function applyInterfaceOperations(input: {
  access: AppAccess;
  userId: string;
  operations: InterfaceOperation[];
  label: string;
  kind: RevisionKind;
  aiRequestId?: string | null;
}): SaveResult & { applied: ApplyResult["applied"] } {
  const { document, pageKeys } = loadInterface(input.access, input.userId);
  const result = applyOperations(document, input.operations, { pageKeys });
  const saved = saveInterface({
    access: input.access,
    userId: input.userId,
    document: result.document,
    kind: input.kind,
    label: input.label,
    operations: input.operations,
    aiRequestId: input.aiRequestId,
  });
  return { ...saved, applied: result.applied, warnings: result.warnings };
}

export function restoreInterfaceVersion(input: {
  access: AppAccess;
  userId: string;
  revisionId: string;
}): SaveResult {
  const revision = getRevision(input.access.app.id, input.userId, input.revisionId);
  if (!revision) {
    throw new Error("That version does not exist or belongs to another user.");
  }
  return saveInterface({
    access: input.access,
    userId: input.userId,
    document: revision.document,
    kind: "restore",
    label: `Restored “${revision.label}”`,
  });
}

/**
 * Returns the caller's interface to the layout the application was generated
 * with, recorded as a normal revision so the reset itself can be undone or the
 * previous arrangement restored from history.
 */
export function resetInterfaceToBase(input: {
  access: AppAccess;
  userId: string;
}): SaveResult {
  const pages = getPages(input.access.app.id);
  const base = readBaseDocument(input.access.app.id, pages);
  const { document } = normalizeDocument(cloneDocument(base), {
    pageKeys: pages.map((page) => page.key),
  });
  return saveInterface({
    access: input.access,
    userId: input.userId,
    document,
    kind: "restore",
    label: "Reset to the generated layout",
  });
}

export function undoInterfaceChange(input: {
  access: AppAccess;
  userId: string;
}): SaveResult {
  const previous = previousRevisionDocument(input.access.app.id, input.userId);
  if (!previous) {
    throw new Error("There is no earlier version to undo to.");
  }
  return saveInterface({
    access: input.access,
    userId: input.userId,
    document: previous,
    kind: "undo",
    label: "Undid the last interface change",
  });
}

export function interfaceHistory(access: AppAccess, userId: string) {
  const revisions = listRevisions(access.app.id, userId);
  const pages = getPages(access.app.id);
  const pageKeys = pages.map((page) => page.key);
  // Revisions written before the generator normalized its first document can
  // differ from what the user actually saw only by a layout repack. Normalize
  // both sides so a theme change does not read as "three components moved".
  const documents = revisions.map(
    (revision) => normalizeDocument(revision.document, { pageKeys }).document,
  );
  // Newest first: each entry is a delta from the revision before it, so the
  // drawer can say what a restore would bring back or take away. The oldest
  // entry is the starting point and has nothing to compare against.
  return revisions.map((revision, index) => {
    const previous = documents[index + 1];
    return {
      id: revision.id,
      kind: revision.kind,
      label: revision.label,
      createdAt: revision.createdAt,
      operations: revision.operations,
      changes: previous ? diffDocuments(previous, documents[index]!, pages) : [],
    };
  });
}

export interface MemberLayoutView {
  userId: string;
  name: string;
  updatedAt: string;
  /** Components across every page, so the picker says what is being adopted. */
  components: number;
}

/**
 * The layouts a member could start from: everyone else in this workspace who has
 * opened this application. Membership is the authorization — a person outside
 * the workspace is not listed, and `adoptMemberLayout` refuses them by id too
 * rather than trusting that a picker never showed the row.
 */
export function listMemberLayouts(access: AppAccess, userId: string): MemberLayoutView[] {
  const names = new Map(listMembers(access.workspace.id).map((member) => [member.userId, member.name]));

  return listAppLayouts(access.app.id).flatMap((row) => {
    if (row.userId === userId) return [];
    const name = names.get(row.userId);
    if (!name) return [];
    const document = readUserInterfaceDocument(access.app.id, row.userId);
    const components = document
      ? Object.values(document.pages).reduce((total, page) => total + page.components.length, 0)
      : 0;
    return [{ userId: row.userId, name, updatedAt: row.updatedAt, components }];
  });
}

/**
 * Adopts a teammate's arrangement as this user's own. The data is untouched: a
 * document holds component choices and the queries they read, so adopting one is
 * a new revision of *your* interface, not a write to theirs, and it stays
 * undoable and restorable like any other change. `manual` is the kind because
 * the revision vocabulary is pinned by a CHECK constraint; a new `adopt` kind
 * would need a migration for a label nobody filters on (ADR-26).
 */
export function adoptMemberLayout(input: {
  access: AppAccess;
  userId: string;
  sourceUserId: string;
}): SaveResult & { label: string } {
  if (input.sourceUserId === input.userId) {
    throw new HttpError(400, "That is your own layout.");
  }
  // Membership first: a layout id from another workspace must not resolve even
  // if a caller guesses one.
  const membership = getMembership(input.access.workspace.id, input.sourceUserId);
  if (!membership) {
    throw new HttpError(404, "That browser is not a member of this workspace.");
  }
  const source = readUserInterfaceDocument(input.access.app.id, input.sourceUserId);
  if (!source) {
    throw new HttpError(404, "That member has not opened this application yet.");
  }
  const name =
    listMembers(input.access.workspace.id).find((member) => member.userId === input.sourceUserId)
      ?.name ?? "a teammate";

  const label = `Started from ${name}'s layout`;
  return {
    ...saveInterface({
      access: input.access,
      userId: input.userId,
      document: source,
      kind: "manual",
      label,
    }),
    label,
  };
}
