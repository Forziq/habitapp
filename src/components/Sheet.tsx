"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useHeldWhileClosing, useSheetDialog } from "./useSheetDialog";

type PrimaryAction = {
  label: string;
  disabled?: boolean;
} & ({ onClick: () => void; form?: never } | { form: string; onClick?: never });

type SheetProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  primaryAction?: PrimaryAction;
  cancelLabel?: string;
  /** Medium sheets size to their content; large ones fill the space above the keyboard. */
  detent?: "medium" | "large";
};

const DISMISS_DISTANCE = 120;
const DISMISS_VELOCITY = 0.6; // px per ms

/** Locks page scroll without the iOS rubber-band: the body is pinned and its offset restored on unlock. */
function lockBodyScroll() {
  const scrollY = window.scrollY;
  const { style } = document.body;
  style.position = "fixed";
  style.top = `-${scrollY}px`;
  style.left = "0";
  style.right = "0";
  return () => {
    style.position = "";
    style.top = "";
    style.left = "";
    style.right = "";
    window.scrollTo(0, scrollY);
  };
}

/**
 * Modal sheet on a native <dialog> (focus trap, inert background, Esc, top layer).
 * The dialog fills the screen; the panel inside follows the visual viewport so it
 * sits above the on-screen keyboard. Drag the header down to dismiss.
 */
export function Sheet({ open, onClose, title, children, primaryAction, cancelLabel = "Cancel", detent = "medium" }: SheetProps) {
  const { dialogProps, panelRef, visible } = useSheetDialog(open, onClose);
  // Keep showing what was open while the sheet slides away, even if the caller has cleared it.
  const shown = useHeldWhileClosing(open, { title, children, primaryAction });

  useEffect(() => {
    if (!open) return;
    dialogProps.ref.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    const unlock = lockBodyScroll();

    const viewport = window.visualViewport;
    const place = () => {
      const panel = panelRef.current;
      if (!panel || !viewport) return;
      const covered = window.innerHeight - viewport.height - viewport.offsetTop;
      panel.style.setProperty("--sheet-bottom", `${Math.max(0, covered)}px`);
      panel.style.setProperty("--sheet-space", `${viewport.height}px`);
    };
    place();
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    return () => {
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
      unlock();
    };
    // dialogProps.ref and panelRef are stable refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const drag = useRef<{ startY: number; startTime: number; offset: number } | null>(null);

  function moveTo(offset: number, animate: boolean) {
    const panel = panelRef.current;
    if (!panel) return;
    panel.style.transition = animate ? "transform 300ms var(--ease-spring)" : "none";
    panel.style.transform = offset > 0 ? `translateY(${offset}px)` : "";
  }

  function endDrag() {
    const state = drag.current;
    drag.current = null;
    if (!state) return;
    const velocity = state.offset / Math.max(1, performance.now() - state.startTime);
    if (state.offset > DISMISS_DISTANCE || velocity > DISMISS_VELOCITY) {
      // The exit animation carries on from where the finger let go.
      onClose();
    } else {
      moveTo(0, true);
    }
  }

  return (
    <dialog
      {...dialogProps}
      aria-label={shown.title}
      // z-50 changes nothing on screen (a modal is in the top layer) but tells axe the tab bar is underneath.
      className="z-50 m-0 size-full max-h-none max-w-none bg-transparent p-0 text-label backdrop:bg-black/40"
    >
      {visible && (
        <div
          ref={panelRef}
          data-sheet-panel
          className={`sheet-panel glass glass-thick absolute inset-x-0 bottom-[var(--sheet-bottom,0px)] flex flex-col overflow-hidden rounded-t-[28px] desk:inset-x-auto desk:bottom-auto desk:left-1/2 desk:top-1/2 desk:w-full desk:max-w-lg desk:-translate-x-1/2 desk:-translate-y-1/2 desk:rounded-[28px] ${
            detent === "large" ? "h-full" : ""
          }`}
          style={{ maxHeight: "calc(var(--sheet-space, 100dvh) - env(safe-area-inset-top) - 64px)" }}
        >
          <div
            className="shrink-0 touch-none select-none"
            onPointerDown={(e) => {
              if ((e.target as HTMLElement).closest("button")) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { startY: e.clientY, startTime: performance.now(), offset: 0 };
            }}
            onPointerMove={(e) => {
              if (!drag.current) return;
              drag.current.offset = Math.max(0, e.clientY - drag.current.startY);
              moveTo(drag.current.offset, false);
            }}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            <div aria-hidden className="mx-auto mt-2 h-1 w-9 rounded-full bg-label-3" />
            <div className="flex items-center justify-between gap-2 px-2 pb-1 pt-1">
              <button type="button" onClick={onClose} className="text-body min-h-11 min-w-11 rounded-full px-3 text-accent-text">
                {cancelLabel}
              </button>
              <h2 className="text-headline min-w-0 truncate text-center">{shown.title}</h2>
              {shown.primaryAction ? (
                <button
                  type={shown.primaryAction.form ? "submit" : "button"}
                  form={shown.primaryAction.form}
                  onClick={shown.primaryAction.onClick}
                  disabled={shown.primaryAction.disabled}
                  className="text-headline min-h-11 min-w-11 rounded-full px-3 text-accent-text disabled:text-label-2"
                >
                  {shown.primaryAction.label}
                </button>
              ) : (
                <span className="min-w-11" />
              )}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-3">
            {shown.children}
          </div>
        </div>
      )}
    </dialog>
  );
}
