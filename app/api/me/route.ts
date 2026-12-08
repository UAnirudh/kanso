import { z } from "zod";
import { assertSameOrigin, json, readJson, withApi } from "@/lib/api";
import { requireApiGuest } from "@/lib/identity";
import { renameViewer } from "@/lib/services/profile";

/**
 * The caller's own display name. The body carries a name and nothing else: the
 * row is always the viewer resolved from the cookie, so this route cannot be
 * pointed at a teammate and needs no app or workspace in the path (ADR-29).
 */
const patchSchema = z.object({ name: z.string() });

export async function PATCH(request: Request) {
  return withApi(request, async () => {
    assertSameOrigin(request);
    const viewer = await requireApiGuest();
    const body = await readJson(request, patchSchema);
    const saved = renameViewer({ userId: viewer.id, name: body.name });
    return json(saved);
  });
}
