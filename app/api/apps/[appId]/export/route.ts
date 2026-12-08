import { json, withApi } from "@/lib/api";
import { requireApiGuest } from "@/lib/identity";
import { buildAppExport, exportFilename } from "@/lib/services/export";

export const dynamic = "force-dynamic";

/**
 * A read, so it needs no same-origin guard; it is scoped to the caller's own
 * membership and their own interface document. The body is served as a download
 * because that is what an export is for, but the payload is plain JSON, so
 * `curl` and `jq` work too.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ appId: string }> },
) {
  return withApi(request, async () => {
    const guest = await requireApiGuest();
    const { appId } = await params;
    const payload = buildAppExport({ appId, userId: guest.id });
    const response = json(payload);
    response.headers.set(
      "content-disposition",
      `attachment; filename="${exportFilename(payload.app)}"`,
    );
    return response;
  });
}
