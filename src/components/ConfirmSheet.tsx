"use client";

import { useEffect, useRef } from "react";
import { useHeldWhileClosing, useSheetDialog } from "./useSheetDialog";

type Props = {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
};

/** iOS-style action sheet: a named destructive action, with Cancel in a separate card. */
export function ConfirmSheet({ open, title, message, confirmLabel, onConfirm, onCancel }: Props) {
  const { dialogProps, panelRef, visible } = useSheetDialog(open, onCancel);
  // The caller clears its selection on cancel; keep the wording while the sheet slides away.
  const shown = useHeldWhileClosing(open, { title, message, confirmLabel });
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
      className="z-50 m-0 size-full max-h-none max-w-none bg-transparent p-0 text-label backdrop:bg-black/40"
    >
      {visible && (
        <div ref={panelRef} className="sheet-panel absolute inset-x-0 bottom-0 mx-auto flex max-w-md flex-col gap-2 px-2 pb-[calc(8px+env(safe-area-inset-bottom))] desk:bottom-auto desk:top-1/2 desk:-translate-y-1/2">
          <div className="glass overflow-hidden rounded-[20px] text-center">
            <div className="px-4 py-3">
              <p className="text-footnote font-semibold text-label-2">{shown.title}</p>
              <p className="text-footnote text-label-2">{shown.message}</p>
            </div>
            <button
              type="button"
              onClick={onConfirm}
              className="text-body min-h-[56px] w-full border-t border-separator px-4 text-danger"
            >
              {shown.confirmLabel}
            </button>
          </div>
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            className="glass text-headline min-h-[56px] w-full rounded-[20px] px-4 text-accent-text"
          >
            Cancel
          </button>
        </div>
      )}
    </dialog>
  );
}
