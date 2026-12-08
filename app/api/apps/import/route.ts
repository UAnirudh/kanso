import { z } from "zod";
import { assertSameOrigin, json, readJson, withApi } from "@/lib/api";
import { requireApiGuest } from "@/lib/identity";
import { importAppExport } from "@/lib/services/import";

const bodySchema = z.object({
  /** The exported file, verbatim: `{"payload": <app.json>}`. */
  payload: z.unknown(),
  /** Optional; the shared workspace by default. Membership is checked in the service. */
  workspaceId: z.string().min(3).max(80).optional(),
});

/**
 * The way back for `GET /api/apps/[appId]/export`. Wrapping the file in `payload`
 * keeps the download byte-for-byte reusable, so `jq -n --slurpfile` is the whole
 * conversion and the wire format does not grow a second dialect.
 */
export async function POST(request: Request) {
  return withApi(request, async () => {
    assertSameOrigin(request);
    const guest = await requireApiGuest();
    const body = await readJson(request, bodySchema);

    const result = importAppExport({
      userId: guest.id,
      workspaceId: body.workspaceId,
      payload: body.payload,
    });

    return json(
      {
        appId: result.app.id,
        name: result.app.name,
        workspaceId: result.app.workspaceId,
        pages: result.pages.map((page) => page.key),
        records: result.records,
        warnings: result.warnings,
      },
      201,
    );
  });
}
