import type { InterfaceDocument, InterfaceNode } from "@/lib/interface/types";
import type { InterfaceOperation } from "@/lib/interface/operations";
import type { Role } from "@/lib/roles";
import type { AuditAction } from "@/lib/repo/audit";
import type { DocumentChange } from "@/lib/interface/diff";

export interface WorkspaceUser {
  id: string;
  name: string;
}

export interface WorkspaceAppInfo {
  id: string;
  name: string;
  description: string;
}

export interface AiInfo {
  provider: string;
  model: string;
  kind: "model" | "local";
}

export interface AiProposalView {
  id: string;
  summary: string;
  message: string;
  operations: InterfaceOperation[];
  warnings: string[];
  proposedDocument: InterfaceDocument;
  provider: string;
  model: string;
  latencyMs: number;
  tokensIn: number;
  tokensOut: number;
}

export interface RevisionView {
  id: string;
  kind: string;
  label: string;
  createdAt: string;
  operations: unknown[];
  /** Component-level delta from the revision before this one. */
  changes: DocumentChange[];
}

export interface TrashedRecordView {
  id: string;
  kind: "task" | "note";
  title: string;
  deletedAt: string;
  deletedByName: string | null;
}

export interface AuditEventView {
  id: string;
  action: AuditAction;
  actorName: string;
  targetName: string;
  detail: string;
  createdAt: string;
}

export interface MemberView {
  userId: string;
  name: string;
  email: string | null;
  role: Role;
  createdAt: string;
}

export interface MemberLayoutView {
  userId: string;
  name: string;
  updatedAt: string;
  components: number;
}

export type ToastTone = "info" | "error" | "success";

export interface ToastState {
  message: string;
  tone: ToastTone;
}

export interface TaskDialogState {
  mode: "create" | "edit";
  task?: {
    id: string;
    title: string;
    description: string;
    status: string | null;
    priority: string | null;
    dueDate: string | null;
  };
}

export interface NodeSettingsRequest {
  node: InterfaceNode;
  page: string;
}
