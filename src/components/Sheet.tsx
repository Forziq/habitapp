"use client";

import { useEffect, useRef, type ReactNode } from "react";

type SheetProps = { open: boolean; onClose: () => void; title: string; children: ReactNode };

/** Modal dialog: bottom sheet on mobile, centred on desktop. Esc or backdrop click closes it. */
export function Sheet({ open, onClose, title, children }: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className="m-0 mt-auto w-full max-w-none rounded-t-3xl bg-surface p-0 text-foreground md:m-auto md:max-w-lg md:rounded-3xl"
    >
      {open && (
        <div className="max-h-[85dvh] overflow-y-auto p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <h2 className="mb-4 text-xl font-semibold">{title}</h2>
          {children}
        </div>
      )}
    </dialog>
  );
}
