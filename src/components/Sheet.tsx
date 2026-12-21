"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { isDesktop } from "@/lib/motion";
import { X } from "lucide-react";
import { Button, buttonClass } from "./Button";
import { IconButton } from "./IconButton";
import { useHeldWhileClosing, useSheetDialog } from "./useSheetDialog";

type PrimaryAction = {
  label: string;
  /** Where the dialog's footer has room to say more, e.g. "Add habit". */
  desktopLabel?: string;
  disabled?: boolean;
} & ({ onClick: () => void; form?: never } | { form: string; onClick?: never });

type SheetProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  primaryAction?: PrimaryAction;
  cancelLabel?: string;
  /** Ignore drags, Esc and taps outside, e.g. until a token shown once has been copied. */
  locked?: boolean;
  /** Medium sheets size to their content; large ones fill the space above the keyboard. */
  detent?: "medium" | "large";
  /**
   * The cockpit's own sheets: a large heading, a line under it and a close button. Their actions
   * are part of the content. heading replaces the title on screen.
   */
  soft?: boolean;
  heading?: string;
  intro?: ReactNode;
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
 * sits above the on-screen keyboard. Drag the header down to dismiss. On desktop it is a
 * centred dialog with its actions in a footer.
 */
export function Sheet({ open, onClose, title, children, primaryAction, cancelLabel = "Cancel", locked = false, detent = "medium", soft = false, heading, intro }: SheetProps) {
  const { dialogProps, panelRef, visible } = useSheetDialog(open, locked ? () => {} : onClose);
  // Keep showing what was open while the sheet slides away, even if the caller has cleared it.
  const shown = useHeldWhileClosing(open, { title, children, primaryAction, heading, intro });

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
  const primary = (className: string, label?: string) =>
    action && (
      <button
        type={action.form ? "submit" : "button"}
        form={action.form}
        onClick={action.onClick}
        disabled={action.disabled}
        className={`${buttonClass()} ${className}`}
      >
        {label ?? action.label}
      </button>
    );

  return (
    <dialog
      {...dialogProps}
      aria-label={shown.title}
      onKeyDown={(e) => {
        if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || !action || action.disabled) return;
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
          className={`sheet-panel outline-hidden! absolute inset-x-0 bottom-[var(--sheet-bottom,0px)] flex max-h-[min(100dvh-84px,var(--sheet-space,100dvh)-env(safe-area-inset-top)-32px)] flex-col overflow-hidden bg-surface shadow-sheet desk:inset-x-auto desk:bottom-auto desk:left-1/2 desk:top-20 desk:max-h-[calc(100dvh-10rem)] desk:-translate-x-1/2 desk:shadow-dialog ${
            soft ? "rounded-t-3xl desk:w-[540px] desk:rounded-3xl" : "rounded-t-sheet desk:w-[560px] desk:rounded-card"
          } ${
            detent === "large" ? "h-full desk:h-auto" : ""
          }`}
        >
          <div
            className={`shrink-0 touch-none select-none desk:touch-auto ${soft ? "" : "desk:border-b desk:border-line"}`}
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
            <div aria-hidden className="mx-auto mt-2 h-[5px] w-9 rounded-[3px] bg-line-strong desk:hidden" />
            {soft ? (
              <div className="flex items-start justify-between gap-3 pl-5 pr-3 pt-2 desk:pl-7 desk:pr-5 desk:pt-5">
                <div className="pt-2">
                  <h2 className="text-xl font-semibold tracking-[-0.02em] desk:text-[1.375rem]">{shown.heading ?? shown.title}</h2>
                  {shown.intro && <p className="mt-1 text-sm text-ink-2">{shown.intro}</p>}
                </div>
                <IconButton variant="plain" label="Close" onClick={onClose} icon={<X aria-hidden strokeWidth={2} className="size-4.5" />} />
              </div>
            ) : (
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 pt-2 desk:flex desk:justify-between desk:px-5 desk:py-3">
                {/* With nothing to submit, the one button that closes sits where the action would. */}
                <Button variant="ghost" onClick={onClose} className={`desk:hidden ${action ? "-ml-2 justify-self-start" : "order-last -mr-2 justify-self-end"}`}>
                  {cancelLabel}
                </Button>
                <h2 className="text-head col-start-2 min-w-0 truncate text-center desk:text-title">{shown.title}</h2>
                {primary("justify-self-end desk:hidden")}
                <IconButton
                  variant="plain"
                  label="Close"
                  onClick={onClose}
                  icon={<X aria-hidden strokeWidth={1.75} className="size-5" />}
                  className="-mr-2 max-desk:hidden"
                />
              </div>
            )}
          </div>
          <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain ${soft ? "px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-4 desk:px-7 desk:pb-7" : "px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-3.5 desk:p-5"}`}>
            {shown.children}
          </div>
          {!soft && (
            <div className="hidden shrink-0 justify-end gap-2 border-t border-line px-5 py-3.5 desk:flex">
              <Button variant="quiet" onClick={onClose}>{cancelLabel}</Button>
              {primary("", action?.desktopLabel)}
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}
