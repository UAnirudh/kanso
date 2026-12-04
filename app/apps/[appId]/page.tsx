import { redirect } from "next/navigation";
import { WorkspaceClient } from "@/components/workspace/WorkspaceClient";
import { providerInfo } from "@/lib/ai/provider";
import { requireGuest, type Guest } from "@/lib/identity";
import { HttpError } from "@/lib/errors";
import { getApp, requireAppAccess } from "@/lib/repo/apps";
import { listActivity, listDeletedRecords, listRecords } from "@/lib/repo/records";
import { listAuditEvents } from "@/lib/repo/audit";
import { listMembers } from "@/lib/repo/workspaces";
import { interfaceHistory, loadInterface } from "@/lib/interface/service";

type AppAccess = ReturnType<typeof requireAppAccess>;

export default async function ApplicationPage({
  params,
}: {
  params: Promise<{ appId: string }>;
}) {
  const { appId } = await params;

  // Existence is not identity, so it is decided before the cookie read: the guest lookup is the
  // first dynamic API on this route, and whatever runs after it may already be streaming (see the
  // redirect below).
  if (!getApp(appId)) redirect(`/apps/${encodeURIComponent(appId)}/unavailable`);

  // The path is carried through identity minting, so an app URL shared with a browser that has no
  // cookie yet opens that app instead of the dashboard.
  const guest = await requireGuest(`/apps/${encodeURIComponent(appId)}`);

  // The access check runs before anything renders, so a forbidden app answers 404 rather than
  // flushing a shell with a 200.
  let access: AppAccess;
  try {
    access = requireAppAccess(appId, guest.id);
  } catch (error) {
    if (error instanceof HttpError && (error.status === 403 || error.status === 404)) {
      // `notFound()` cannot answer this: in a production build Next catches it outside the React
      // render and serves a hardcoded `<html id="__next_error__">` whose body holds only the RSC
      // payload, so the 404 copy exists for a browser that hydrates and not in the document at all
      // (measured 2026-12-01; vercel/next.js#99287, #98954, #100596). Handing the request to a path
      // no route matches — everything under `/apps/<id>/` except the app itself — gets the 404 page
      // rendered inside the root layout with the real status, which is what `not-found.tsx` is for.
      redirect(`/apps/${encodeURIComponent(appId)}/unavailable`);
    }
    throw error;
  }

  // Everything below is a synchronous SQLite read, so the workspace is in the document the
  // server sends. Do not wrap it in a <Suspense> boundary: React streams such a boundary into a
  // hidden div and reveals it from a script whose reveal waits for requestAnimationFrame, which
  // never arrives in a document Chromium reports as hidden (a background tab, an occluded
  // preview panel). The page then keeps the fallback on screen with the whole interface already
  // in the response — see AGENTS.md invariant 11 and e2e/deep-link.spec.ts.
  const { document, pages } = loadInterface(access, guest.id);
  const tasks = listRecords(access.app.id, "task");
  const notes = listRecords(access.app.id, "note");
  // Only editors can restore, so a viewer's page does not carry the trash at all.
  const deleted = access.canEdit ? listDeletedRecords(access.app.id) : [];
  // Administration history is not shared with viewers; the API enforces the same rule.
  const audit = access.canManage ? listAuditEvents(access.workspace.id, 20) : [];
  const activity = listActivity(access.app.id, 12);
  const history = interfaceHistory(access, guest.id).slice(0, 30);
  const members = listMembers(access.workspace.id);
  const provider = providerInfo();

  return (
    <WorkspaceClient
      user={{ id: guest.id, name: guest.name }}
      app={{
        id: access.app.id,
        name: access.app.name,
        description: access.app.description,
      }}
      workspace={{ id: access.workspace.id, name: access.workspace.name }}
      role={access.role}
      canEdit={access.canEdit}
      canManage={access.canManage}
      pages={pages}
      initialDocument={document}
      initialTasks={tasks}
      initialNotes={notes}
      initialDeleted={deleted}
      initialAudit={audit}
      activity={activity}
      initialHistory={history}
      members={members}
      ai={{ provider: provider.provider, model: provider.model, kind: provider.kind }}
    />
  );
}
