import { z } from "zod";
import { readJson, withApi, json, assertSameOrigin } from "@/lib/api";
import { requireApiGuest } from "@/lib/identity";
import { adoptMemberLayout, listMemberLayouts } from "@/lib/interface/service";
import { requireAppAccess } from "@/lib/repo/apps";

const bodySchema = z.object({
  sourceUserId: z.string().min(1).max(64),
});

/** Whose saved layouts this member could start from. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ appId: string }> },
) {
  return withApi(request, async () => {
    const guest = await requireApiGuest();
    const { appId } = await params;
    const access = requireAppAccess(appId, guest.id);

    return json({ layouts: listMemberLayouts(access, guest.id) });
  });
}

/**
 * Adopt one as your own. The source is a member id, never a document: the
 * server reads the arrangement and writes it to the caller's interface, so a
 * client cannot submit a layout at all.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ appId: string }> },
) {
  return withApi(request, async () => {
    assertSameOrigin(request);
    const guest = await requireApiGuest();
    const { appId } = await params;
    const access = requireAppAccess(appId, guest.id);
    const body = await readJson(request, bodySchema);

    const saved = adoptMemberLayout({
      access,
      userId: guest.id,
      sourceUserId: body.sourceUserId,
    });

    return json({
      document: saved.document,
      revisionId: saved.revisionId,
      warnings: saved.warnings,
      label: saved.label,
    });
  });
}
