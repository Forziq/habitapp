"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { isDesktop } from "@/lib/motion";
import { X } from "lucide-react";
import { Button, buttonClass } from "./Button";
import { IconButton } from "./IconButton";
import { useHeldWhileClosing, useSheetDialog } from "./useSheetDialog";

type PrimaryAction = {
  label: string;
  disabled?: boolean;
  /** Its action is running; the label says so. */
  working?: boolean;
} & ({ onClick: () => void; form?: never } | { form: string; onClick?: never });

type SheetProps = {
  open: boolean;
  onClose: () => void;
  /** Names the dialog, and is its heading unless `heading` says it better. */
  title: string;
  heading?: ReactNode;
  /** One line under the heading. */
  intro?: ReactNode;
  children: ReactNode;
  /** The one main button, at the bottom. */
  primaryAction?: PrimaryAction;
  /** A quiet button beside it, or alone. */
  secondaryAction?: { label: string; onClick: () => void; disabled?: boolean };
  /** Ignore drags, Esc and taps outside, e.g. until a token shown once has been copied. There is no close button. */
  locked?: boolean;
  /** Medium sheets size to their content; large ones fill the space above the keyboard. */
  detent?: "medium" | "large";
  /** Desktop: room for a picture. */
  wide?: boolean;
};

const DISMISS_DISTANCE = 120;
const DISMISS_VELOCITY = 0.6; // px per ms

/** Locks page scroll without the iOS rubber-band: the body is pinned and its offset restored on unlock. */
function lockBodyScroll() {
  // A sheet on top of a sheet: the first one holds the lock.
  if (document.body.style.position === "fixed") return () => {};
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
 * sits above the on-screen keyboard. Drag the header down to dismiss. On desktop it is a
 * centred dialog.
 */
export function Sheet({ open, onClose, title, children, primaryAction, secondaryAction, locked = false, detent = "medium", wide = false, heading, intro }: SheetProps) {
  const { dialogProps, panelRef, visible } = useSheetDialog(open, locked ? () => {} : onClose);
  // Keep showing what was open while the sheet slides away, even if the caller has cleared it.
  const shown = useHeldWhileClosing(open, { title, children, primaryAction, secondaryAction, heading, intro });

  useEffect(() => {
    if (!open) return;
    // Without a field to start in, the panel takes the focus, so no button opens with a ring around it.
    (dialogProps.ref.current?.querySelector<HTMLElement>("[data-autofocus]") ?? panelRef.current)?.focus();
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
    panel.style.transition = animate ? "transform var(--base) var(--ease-standard)" : "none";
    panel.style.transform = offset > 0 ? `translateY(${offset}px)` : "";
  }

  function endDrag() {
    const state = drag.current;
    drag.current = null;
    if (!state) return;
    if (locked) {
      moveTo(0, true);
      return;
    }
    const velocity = state.offset / Math.max(1, performance.now() - state.startTime);
    if (state.offset > DISMISS_DISTANCE || velocity > DISMISS_VELOCITY) {
      // The exit animation carries on from where the finger let go.
      onClose();
    } else {
      moveTo(0, true);
    }
  }

  const action = shown.primaryAction;
  const secondary = shown.secondaryAction;

  return (
    <dialog
      {...dialogProps}
      aria-label={shown.title}
      onKeyDown={(e) => {
        // React passes on what is pressed in a sheet on top of this one.
        if ((e.target as HTMLElement).closest("dialog") !== e.currentTarget) return;
        if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || !action || action.disabled || action.working) return;
        e.preventDefault();
        if (action.form) document.querySelector<HTMLFormElement>(`#${action.form}`)?.requestSubmit();
        else action.onClick?.();
      }}
      // z-50 changes nothing on screen (a modal is in the top layer) but tells axe the tab bar is underneath.
      className="z-50 m-0 size-full max-h-none max-w-none bg-transparent p-0 text-ink"
    >
      {visible && (
        <div
          ref={panelRef}
          data-sheet-panel
          tabIndex={-1}
          className={`sheet-panel outline-hidden! absolute inset-x-0 bottom-[var(--sheet-bottom,0px)] flex max-h-[min(100dvh-64px,var(--sheet-space,100dvh)-env(safe-area-inset-top)-24px)] flex-col overflow-hidden rounded-t-sheet bg-surface shadow-sheet desk:inset-x-0 desk:bottom-auto desk:top-[min(120px,10dvh)] desk:mx-auto desk:max-h-[80dvh] desk:rounded-sheet desk:shadow-dialog ${
            wide ? "desk:max-w-[900px]" : "desk:max-w-[540px]"
          } ${detent === "large" ? "h-full desk:h-auto" : ""}`}
        >
          <div
            className="shrink-0 touch-none select-none desk:touch-auto"
            onPointerDown={(e) => {
              if (isDesktop() || (e.target as HTMLElement).closest("button")) return;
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
            <div aria-hidden className="mx-auto mt-2.5 h-1 w-9 rounded-full bg-track desk:hidden" />
            <div className="flex min-h-11 items-start justify-between gap-3 px-5 pt-4 desk:px-7 desk:pt-7">
              <div className="min-w-0 pt-1">
                <h2 className="text-title wrap-anywhere">{shown.heading ?? shown.title}</h2>
                {shown.intro && <p className="mt-0.5 text-sm text-ink-2">{shown.intro}</p>}
              </div>
              {!locked && <IconButton label="Close" onClick={onClose} icon={<X aria-hidden strokeWidth={2} className="size-4.5" />} />}
            </div>
          </div>
          <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-4 desk:px-7 ${action || secondary ? "pb-4" : "pb-[calc(1.75rem+env(safe-area-inset-bottom))] desk:pb-7"}`}>
            {shown.children}
          </div>
          {(action || secondary) && (
            <div className="flex shrink-0 gap-2.5 px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-1 desk:px-7 desk:pb-7">
              {secondary && <Button variant="quiet" onClick={secondary.onClick} disabled={secondary.disabled} className="flex-1">{secondary.label}</Button>}
              {action && (
                <button type={action.form ? "submit" : "button"} form={action.form} onClick={action.onClick} disabled={action.disabled || action.working} className={`${buttonClass("primary", "large", action.working)} flex-1`}>
                  {action.label}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}
