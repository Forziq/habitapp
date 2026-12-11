"use client";

import { useEffect, useRef } from "react";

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
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      cancelRef.current?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      role="alertdialog"
      aria-label={title}
      onClose={() => {
        if (openRef.current) onCancel();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onCancel();
      }}
      // z-50 changes nothing on screen (a modal is in the top layer) but tells axe the tab bar is underneath.
      className="z-50 m-0 size-full max-h-none max-w-none bg-transparent p-0 text-label backdrop:bg-black/40"
    >
      {open && (
        <div className="sheet-panel absolute inset-x-0 bottom-0 mx-auto flex max-w-md flex-col gap-2 px-2 pb-[calc(8px+env(safe-area-inset-bottom))] desk:bottom-auto desk:top-1/2 desk:-translate-y-1/2">
          <div className="glass overflow-hidden rounded-[20px] text-center">
            <div className="px-4 py-3">
              <p className="text-footnote font-semibold text-label-2">{title}</p>
              <p className="text-footnote text-label-2">{message}</p>
            </div>
            <button
              type="button"
              onClick={onConfirm}
              className="text-body min-h-[56px] w-full border-t border-separator px-4 text-danger"
            >
              {confirmLabel}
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
