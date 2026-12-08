import { withApi, json, assertSameOrigin } from "@/lib/api";
import { requireApiGuest } from "@/lib/identity";
import { forbidden } from "@/lib/errors";
import { requireAppAccess } from "@/lib/repo/apps";
import { restoreRecord } from "@/lib/repo/records";

/**
 * Restoring is a write to shared data, so it needs the same origin, identity and
 * edit-role checks as deleting. The record id is enough: the repo update is scoped
 * to this app and refuses an item that is not currently deleted.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ appId: string; recordId: string }> },
) {
  return withApi(request, async () => {
    assertSameOrigin(request);
    const guest = await requireApiGuest();
    const { appId, recordId } = await params;
    const access = requireAppAccess(appId, guest.id);
    if (!access.canEdit) throw forbidden("Your role is view-only.");

    const record = restoreRecord(access.app.id, recordId);
    return json({ record });
  });
}
