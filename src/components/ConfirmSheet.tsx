"use client";

import { useEffect, useRef } from "react";
import { useHeldWhileClosing, useSheetDialog } from "./useSheetDialog";

const choice = "min-h-14 w-full px-4 text-[1.0625rem] transition-colors duration-fast hover:bg-raised -outline-offset-2";

type Props = {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  /** "choice" offers two equal answers instead of something to be careful with. */
  tone?: "danger" | "choice";
  /** The safe way out, e.g. "Archive instead". */
  alternative?: { label: string; onClick: () => void };
  onCancel: () => void;
};

/** A named action (usually a destructive one), its alternative if there is one, and Cancel apart from both. */
export function ConfirmSheet({ open, title, message, confirmLabel, onConfirm, tone = "danger", alternative, onCancel }: Props) {
  const { dialogProps, panelRef, visible } = useSheetDialog(open, onCancel);
  // The caller clears its selection on cancel; keep the wording while the sheet slides away.
  const shown = useHeldWhileClosing(open, { title, message, confirmLabel, alternative, tone });
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) cancelRef.current?.focus();
  }, [open]);

  return (
    <dialog
      {...dialogProps}
      role="alertdialog"
      aria-label={shown.title}
      // z-50 changes nothing on screen (a modal is in the top layer) but tells axe the tab bar is underneath.
      className="z-50 m-0 size-full max-h-none max-w-none bg-transparent p-0 text-ink"
    >
      {visible && (
        <div
          ref={panelRef}
          className="sheet-panel absolute inset-x-0 bottom-0 mx-auto flex max-w-md flex-col gap-2 px-2 pb-[calc(0.5rem+max(env(safe-area-inset-bottom),0.5rem))] desk:bottom-auto desk:top-1/2 desk:-translate-y-1/2"
        >
          <div className="overflow-hidden rounded-card bg-surface text-center shadow-dialog">
            <div className="p-4">
              <p className="text-head">{shown.title}</p>
              <p className="text-small mt-1.5 text-ink-2">{shown.message}</p>
            </div>
            <button type="button" onClick={onConfirm} className={`${choice} border-t border-line font-semibold ${shown.tone === "danger" ? "text-danger" : "text-accent-text"}`}>
              {shown.confirmLabel}
            </button>
            {shown.alternative && (
              <button type="button" onClick={shown.alternative.onClick} className={`${choice} border-t border-line text-accent-text ${shown.tone === "choice" ? "font-semibold" : ""}`}>
                {shown.alternative.label}
              </button>
            )}
          </div>
          <button ref={cancelRef} type="button" onClick={onCancel} className={`${choice} rounded-card bg-surface font-semibold shadow-dialog`}>
            Cancel
          </button>
        </div>
      )}
    </dialog>
  );
}
