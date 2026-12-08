import { z } from "zod";
import { readJson, withApi, json, assertSameOrigin } from "@/lib/api";
import { requireApiGuest } from "@/lib/identity";
import { forbidden } from "@/lib/errors";
import { requireAppAccess } from "@/lib/repo/apps";
import { listMembers } from "@/lib/repo/workspaces";
import { changeMemberRole, removeWorkspaceMember } from "@/lib/services/members";

const roleSchema = z.enum(["owner", "admin", "member", "viewer"]);

const patchSchema = z.object({
  userId: z.string().min(3),
  role: roleSchema,
});

const deleteSchema = z.object({ userId: z.string().min(3) });

export async function GET(
  request: Request,
  { params }: { params: Promise<{ appId: string }> },
) {
  return withApi(request, async () => {
    const guest = await requireApiGuest();
    const { appId } = await params;
    const access = requireAppAccess(appId, guest.id);
    return json({ members: listMembers(access.workspace.id) });
  });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ appId: string }> },
) {
  return withApi(request, async () => {
    assertSameOrigin(request);
    const guest = await requireApiGuest();
    const { appId } = await params;
    const access = requireAppAccess(appId, guest.id);
    if (!access.canManage) throw forbidden("Only workspace admins can change roles.");

    const body = await readJson(request, patchSchema);
    changeMemberRole({ appId, actorId: guest.id, userId: body.userId, role: body.role });
    return json({ ok: true });
  });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ appId: string }> },
) {
  return withApi(request, async () => {
    assertSameOrigin(request);
    const guest = await requireApiGuest();
    const { appId } = await params;
    const access = requireAppAccess(appId, guest.id);
    if (!access.canManage) throw forbidden("Only workspace admins can remove members.");

    const body = await readJson(request, deleteSchema);
    removeWorkspaceMember({ appId, actorId: guest.id, userId: body.userId });
    return json({ ok: true });
  });
}
