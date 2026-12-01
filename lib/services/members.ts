import { transaction } from "../db";
import { forbidden } from "../errors";
import { requireAppAccess } from "../repo/apps";
import { recordAudit } from "../repo/audit";
import { getUserName } from "../repo/guests";
import {
  listMembers,
  removeMember,
  updateMemberRole,
  type Role,
} from "../repo/workspaces";

function actorName(actorId: string): string {
  return getUserName(actorId) ?? "A removed guest";
}

function targetMember(workspaceId: string, userId: string) {
  return listMembers(workspaceId).find((member) => member.userId === userId) ?? null;
}

/**
 * Role changes and removals are administration, so they are audited here rather
 * than in the route: every caller gets the record, and the trail carries the
 * target's name even after the membership (and later the guest) is gone.
 */
export function changeMemberRole(input: {
  appId: string;
  actorId: string;
  userId: string;
  role: Role;
}): void {
  const access = requireAppAccess(input.appId, input.actorId);
  if (!access.canManage) throw forbidden("Only workspace admins can change roles.");

  const target = targetMember(access.workspace.id, input.userId);
  transaction(() => {
    updateMemberRole(access.workspace.id, input.userId, input.role);
    recordAudit({
      workspaceId: access.workspace.id,
      appId: access.app.id,
      actorId: input.actorId,
      actorName: actorName(input.actorId),
      action: "member.role",
      targetType: "member",
      targetId: input.userId,
      targetName: target?.name ?? input.userId,
      detail: input.role,
    });
  });
}

export function removeWorkspaceMember(input: {
  appId: string;
  actorId: string;
  userId: string;
}): void {
  const access = requireAppAccess(input.appId, input.actorId);
  if (!access.canManage) throw forbidden("Only workspace admins can remove members.");

  const target = targetMember(access.workspace.id, input.userId);
  transaction(() => {
    removeMember(access.workspace.id, input.userId);
    recordAudit({
      workspaceId: access.workspace.id,
      appId: access.app.id,
      actorId: input.actorId,
      actorName: actorName(input.actorId),
      action: "member.remove",
      targetType: "member",
      targetId: input.userId,
      targetName: target?.name ?? input.userId,
      detail: target?.role ?? "",
    });
  });
}
