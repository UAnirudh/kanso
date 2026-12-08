import { getDb } from "@/lib/db";
import { logServerError } from "@/lib/log";

export const dynamic = "force-dynamic";

/** Used by the Docker HEALTHCHECK and the Render health check. */
export async function GET() {
  try {
    getDb().prepare("SELECT 1").get();
    return Response.json(
      { ok: true, db: "up" },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    logServerError("health", error, { status: 503 });
    return Response.json(
      { ok: false, db: "down" },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
}
