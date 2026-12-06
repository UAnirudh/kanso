"use client";

import { useState } from "react";
import { LayoutTemplate } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { relativeTime } from "@/lib/format";
import type { MemberLayoutView } from "./types";

/**
 * Starting from a teammate's arrangement. Only the layout moves: the document
 * names components and the queries they read, so this copies presentation and
 * leaves the shared records alone. It is written as an ordinary revision of the
 * caller's interface, which is why the copy can be undone like any other change.
 */
export function LayoutsDialog({
  open,
  layouts,
  loading,
  busy,
  onClose,
  onAdopt,
}: {
  open: boolean;
  layouts: MemberLayoutView[] | null;
  loading: boolean;
  busy: boolean;
  onClose: () => void;
  onAdopt: (layout: MemberLayoutView) => Promise<string | null>;
}) {
  const [error, setError] = useState<string | null>(null);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Start from a teammate's layout"
      description="Pick a layout another member of this workspace built for this app. Their tasks and notes stay shared and untouched — only the arrangement becomes yours, as a new version you can undo."
    >
      {loading && (
        <p className="text-[11.5px] text-[#7f828d]" aria-live="polite">
          Looking for saved layouts…
        </p>
      )}

      {!loading && layouts && layouts.length === 0 && (
        <p className="text-[11.5px] leading-relaxed text-[#7f828d]">
          Nobody else has opened this application yet, so there is no layout to start from. A
          teammate shows up here after they open it once.
        </p>
      )}

      {!loading && layouts && layouts.length > 0 && (
        <ul aria-label="Teammate layouts" className="divide-y divide-[#16191e]">
          {layouts.map((layout) => (
            <li key={layout.userId} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-[12.5px] text-[#e8e9ee]">{layout.name}</p>
                <p className="truncate text-[11px] text-[#8a8d98]">
                  {layout.components} component{layout.components === 1 ? "" : "s"} · updated{" "}
                  {relativeTime(layout.updatedAt)}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm shrink-0"
                disabled={busy}
                aria-label={`Use ${layout.name}'s layout`}
                onClick={async () => {
                  const message = await onAdopt(layout);
                  setError(message);
                }}
              >
                <LayoutTemplate size={12} aria-hidden />
                Use this layout
              </button>
            </li>
          ))}
        </ul>
      )}

      {error && (
        <p role="alert" className="mt-3 text-[12px] text-red-300">
          {error}
        </p>
      )}
    </Modal>
  );
}
