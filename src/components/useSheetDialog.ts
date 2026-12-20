"use client";

import { useEffect, useRef, useState, type MouseEvent, type SyntheticEvent } from "react";
import { EASE, duration, isDesktop, motionLevel } from "@/lib/motion";

/** Where the panel ends up when it leaves: off the bottom edge on phones, sinking and fading on desktop. */
function exitKeyframes(panel: HTMLElement): Keyframe[] {
  if (motionLevel() === "reduced") return [{ opacity: 0 }];
  if (isDesktop()) return [{ transform: "translateY(10px)", opacity: 0 }];
  const covered = parseFloat(panel.style.getPropertyValue("--sheet-bottom")) || 0;
  return [{ transform: `translateY(${panel.offsetHeight + covered}px)` }];
}

/**
 * Drives a modal <dialog> sheet: opens it in the top layer and, on close, plays the
 * exit animation before the dialog leaves. `visible` stays true until the panel has
 * animated out, so the caller keeps rendering it. Esc and backdrop taps go through
 * `onDismiss`, so they animate too.
 */
export function useSheetDialog(open: boolean, onDismiss: () => void) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(open);
  if (open && !visible) setVisible(true);

  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      delete dialog.dataset.closing;
      if (!dialog.open) dialog.showModal();
      return;
    }
    if (!dialog.open) return;

    const finish = () => {
      if (openRef.current) return;
      dialog.close();
      delete dialog.dataset.closing;
      setVisible(false);
    };
    const panel = panelRef.current;
    if (!panel) {
      finish();
      return;
    }
    dialog.dataset.closing = "";
    const animation = panel.animate(exitKeyframes(panel), { duration: duration("exit"), easing: EASE.exit, fill: "forwards" });
    animation.finished.then(finish, () => {});
    return () => animation.cancel();
  }, [open]);

  const dialogProps = {
    ref: dialogRef,
    // Esc: keep the dialog open and let the exit animation close it. React passes a nested
    // sheet's cancel and close events up to this one, so only its own dialog's count.
    onCancel: (e: SyntheticEvent<HTMLDialogElement>) => {
      if (e.target !== dialogRef.current) return;
      e.preventDefault();
      if (openRef.current) onDismiss();
    },
    // A close we didn't start (the browser forcing Esc through).
    onClose: (e: SyntheticEvent<HTMLDialogElement>) => {
      if (e.target === dialogRef.current && openRef.current) onDismiss();
    },
    onClick: (e: MouseEvent<HTMLDialogElement>) => {
      if (e.target === dialogRef.current) onDismiss();
    },
  };

  return { dialogProps, panelRef, visible };
}

/**
 * Returns `value` while open and the last open value while the sheet animates out,
 * so a sheet whose content depends on a selection that was just cleared keeps its content.
 */
export function useHeldWhileClosing<T extends Record<string, unknown>>(open: boolean, value: T): T {
  const [held, setHeld] = useState(value);
  if (open && Object.keys(value).some((key) => value[key] !== held[key])) setHeld(value);
  return open ? value : held;
}
