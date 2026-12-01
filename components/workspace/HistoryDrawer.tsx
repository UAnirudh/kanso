"use client";

import { useEffect, useState } from "react";
import { History, RotateCcw, Sparkles, Trash2, Undo2, X } from "lucide-react";
import { relativeTime } from "@/lib/format";
import type { RevisionView, TrashedRecordView } from "./types";

const KIND_LABEL: Record<string, string> = {
  init: "Starting point",
  ai: "Assistant",
  manual: "Visual edit",
  restore: "Restored",
  undo: "Undo",
};

const CHANGE_MARK: Record<string, string> = {
  added: "+",
  removed: "−",
  changed: "~",
};

const KIND_TONE: Record<string, string> = {
  init: "text-[#82858f] border-[#262a32]",
  ai: "text-[#a496ff] border-[#8b7cf8]/40",
  manual: "text-[#7dd3fc] border-sky-500/30",
  restore: "text-amber-300 border-amber-500/30",
  undo: "text-amber-300 border-amber-500/30",
};

export function HistoryDrawer({
  open,
  history,
  deleted,
  showTrash,
  busy,
  onClose,
  onRestore,
  onUndo,
  onReset,
  onRestoreRecord,
}: {
  open: boolean;
  history: RevisionView[];
  deleted: TrashedRecordView[];
  showTrash: boolean;
  busy: boolean;
  onClose: () => void;
  onRestore: (revisionId: string) => void;
  onUndo: () => void;
  onReset: () => void;
  onRestoreRecord: (recordId: string) => void;
}) {
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (!open) setConfirmReset(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-40">
      <button
        type="button"
        className="absolute inset-0 cursor-default bg-black/50 backdrop-blur-[2px]"
        onClick={onClose}
        aria-label="Close version history"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Version history"
        className="absolute right-0 top-0 flex h-full w-full max-w-[390px] flex-col border-l border-[#1c1f25] bg-[#0b0c0f] shadow-2xl"
      >
        <header className="flex h-[46px] shrink-0 items-center justify-between border-b border-[#16191e] px-3.5">
          <div className="flex items-center gap-2">
            <History size={13} className="text-[#82858f]" aria-hidden />
            <h2 className="text-[12.5px] font-semibold text-[#e8e9ee]">Version history</h2>
          </div>
          <button type="button" className="btn btn-ghost btn-icon tap-target" onClick={onClose} aria-label="Close">
            <X size={14} aria-hidden />
          </button>
        </header>

        <div className="shrink-0 border-b border-[#16191e] p-3">
          <button
            type="button"
            className="btn btn-secondary w-full"
            onClick={onUndo}
            disabled={busy || history.length < 2}
          >
            <Undo2 size={13} aria-hidden />
            Undo last change
          </button>
          <button
            type="button"
            className={`btn mt-2 w-full ${confirmReset ? "btn-danger" : "btn-ghost"}`}
            onClick={() => {
              if (!confirmReset) {
                setConfirmReset(true);
                return;
              }
              setConfirmReset(false);
              onReset();
            }}
            disabled={busy}
          >
            <Sparkles size={13} aria-hidden />
            {confirmReset ? "Confirm reset" : "Reset to the generated layout"}
          </button>
          <p className="mt-2 text-[10.5px] leading-relaxed text-[#7f828d]">
            Only your interface is versioned. Teammates&apos; layouts are never touched by your
            changes or restores. A reset is saved as a version too, so you can undo it.
          </p>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
          <ol>
          {history.length === 0 && (
            <li className="px-1 py-6 text-center text-[12px] text-[#7f828d]">
              No versions recorded yet.
            </li>
          )}
          {history.map((revision, index) => (
            <li key={revision.id} className="border-b border-[#12151a] py-2.5 last:border-b-0">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`rounded-[4px] border px-1.5 py-px text-[9px] font-semibold uppercase tracking-wide ${
                        KIND_TONE[revision.kind] ?? "border-[#262a32] text-[#82858f]"
                      }`}
                    >
                      {KIND_LABEL[revision.kind] ?? revision.kind}
                    </span>
                    {index === 0 && (
                      <span className="text-[9px] font-semibold uppercase tracking-wide text-emerald-400/80">
                        current
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[12px] leading-snug text-[#d5d7de]">{revision.label}</p>
                  <p className="mt-0.5 text-[10px] text-[#7f828d]">
                    {relativeTime(revision.createdAt)}
                  </p>
                  {revision.changes.length > 0 && (
                    <details className="mt-1">
                      <summary className="cursor-pointer select-none text-[10.5px] text-[#8a8d98]">
                        {revision.changes.length} change
                        {revision.changes.length === 1 ? "" : "s"}
                      </summary>
                      <ul
                        aria-label={`Changes in ${revision.label}`}
                        className="mt-1 space-y-0.5 border-l border-[#1c1f25] pl-2"
                      >
                        {revision.changes.slice(0, 6).map((change) => (
                          <li
                            key={change.id}
                            className="flex items-start gap-1 text-[10.5px] leading-relaxed text-[#a6a9b3]"
                          >
                            <span aria-hidden className="w-2 shrink-0 text-[#8a8d98]">
                              {CHANGE_MARK[change.tone]}
                            </span>
                            <span>
                              {change.title}
                              {change.detail ? (
                                <span className="text-[#8a8d98]"> · {change.detail}</span>
                              ) : null}
                            </span>
                          </li>
                        ))}
                      </ul>
                      {revision.changes.length > 6 && (
                        <p className="mt-1 text-[10px] text-[#8a8d98]">
                          +{revision.changes.length - 6} more
                        </p>
                      )}
                    </details>
                  )}
                </div>
                {index !== 0 && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm tap-target shrink-0"
                    onClick={() => onRestore(revision.id)}
                    disabled={busy}
                    aria-label={`Restore version: ${revision.label}`}
                  >
                    <RotateCcw size={11} aria-hidden />
                    Restore
                  </button>
                )}
              </div>
            </li>
          ))}
          </ol>

          {showTrash && (
            <section aria-labelledby="deleted-heading" className="mt-3 border-t border-[#1c1f25] pt-3">
              <h3
                id="deleted-heading"
                className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-[#82858f]"
              >
                <Trash2 size={11} aria-hidden />
                Recently deleted
              </h3>
              {deleted.length === 0 ? (
                <p className="mt-1.5 text-[10.5px] leading-relaxed text-[#7f828d]">
                  Nothing deleted. Removing a task or note keeps it here.
                </p>
              ) : (
              <ul className="mt-1.5">
                {deleted.map((record) => (
                  <li
                    key={record.id}
                    className="flex items-start justify-between gap-2 border-b border-[#12151a] py-2 last:border-b-0"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[12px] leading-snug text-[#d5d7de]">
                        {record.title}
                      </p>
                      <p className="mt-0.5 text-[10px] text-[#7f828d]">
                        {record.kind === "task" ? "Task" : "Note"} · deleted{" "}
                        {relativeTime(record.deletedAt)}
                        {record.deletedByName ? ` by ${record.deletedByName}` : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm tap-target shrink-0"
                      onClick={() => onRestoreRecord(record.id)}
                      disabled={busy}
                      aria-label={`Restore ${record.kind} ${record.title}`}
                    >
                      <Undo2 size={11} aria-hidden />
                      Restore
                    </button>
                  </li>
                ))}
              </ul>
              )}
              <p className="mt-2 text-[10.5px] leading-relaxed text-[#7f828d]">
                Restoring puts the item back where it was. Nothing is purged automatically yet.
              </p>
            </section>
          )}
        </div>
      </aside>
    </div>
  );
}
