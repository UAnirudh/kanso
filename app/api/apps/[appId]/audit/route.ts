import { withApi, json } from "@/lib/api";
import { requireApiGuest } from "@/lib/identity";
import { forbidden } from "@/lib/errors";
import { requireAppAccess } from "@/lib/repo/apps";
import { listAuditEvents } from "@/lib/repo/audit";

/** Workspace administration history. Viewers and members do not see who was removed. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ appId: string }> },
) {
  return withApi(request, async () => {
    const guest = await requireApiGuest();
    const { appId } = await params;
    const access = requireAppAccess(appId, guest.id);
    if (!access.canManage) throw forbidden("Only workspace admins can read the audit trail.");
    return json({ events: listAuditEvents(access.workspace.id, 25) });
  });
}
