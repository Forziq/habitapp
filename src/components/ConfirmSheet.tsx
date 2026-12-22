"use client";

import { useEffect } from "react";
import { Button, buttonClass } from "./Button";
import { useHeldWhileClosing, useSheetDialog } from "./useSheetDialog";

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

/** A question with a named action (usually a destructive one), the safer choice before it if there is one, and Cancel. */
export function ConfirmSheet({ open, title, message, confirmLabel, onConfirm, tone = "danger", alternative, onCancel }: Props) {
  const { dialogProps, panelRef, visible } = useSheetDialog(open, onCancel);
  // The caller clears its selection on cancel; keep the wording while the sheet slides away.
  const shown = useHeldWhileClosing(open, { title, message, confirmLabel, alternative, tone });

  useEffect(() => {
    // The question takes the focus, so it is read out and no button opens with a ring around it.
    if (open) panelRef.current?.focus();
  }, [open, panelRef]);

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
          tabIndex={-1}
          className="sheet-panel outline-hidden! absolute inset-x-0 bottom-0 flex flex-col gap-2.5 rounded-t-sheet bg-surface px-5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-2.5 shadow-sheet desk:bottom-auto desk:top-[min(120px,10dvh)] desk:mx-auto desk:max-w-[440px] desk:rounded-sheet desk:p-7 desk:pb-5 desk:shadow-dialog"
        >
          <div aria-hidden className="mx-auto h-1 w-9 rounded-full bg-track desk:hidden" />
          <h2 className="text-title mt-2 text-balance desk:mt-0">{shown.title}</h2>
          <p className="mb-1.5 text-sm text-ink-2">{shown.message}</p>
          {shown.tone === "choice" && <Button variant="quiet" onClick={onConfirm}>{shown.confirmLabel}</Button>}
          {shown.alternative && <Button variant="quiet" onClick={shown.alternative.onClick}>{shown.alternative.label}</Button>}
          {shown.tone === "danger" && <Button variant="danger" onClick={onConfirm}>{shown.confirmLabel}</Button>}
          <button type="button" onClick={onCancel} className={buttonClass("ghost")}>Cancel</button>
        </div>
      )}
    </dialog>
  );
}
