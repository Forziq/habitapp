"use client";

import { CircleAlert, X } from "lucide-react";
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { duration } from "@/lib/motion";

type ToastOptions = {
  action?: { label: string; onClick: () => void };
  /** Errors stay until they are dismissed. */
  tone?: "error";
};
type ToastState = { message: string; options: ToastOptions; key: number; host: HTMLElement | null; leaving?: boolean };
type ToastFn = (message: string, options?: ToastOptions) => void;

const STAY_MS = 3600;

const ToastContext = createContext<ToastFn>(() => {});

export function useToast(): ToastFn {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<ToastState | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const counter = useRef(0);

  const dismiss = useCallback(() => {
    clearTimeout(timer.current);
    setCurrent((state) => state && { ...state, leaving: true });
    timer.current = setTimeout(() => setCurrent(null), duration("exit"));
  }, []);

  const toast = useCallback<ToastFn>(
    (message, options = {}) => {
      clearTimeout(timer.current);
      counter.current += 1;
      // A modal dialog makes everything outside it inert, so a toast raised while one is open is rendered inside it.
      // If that dialog then closes, the toast (and its Undo) moves back out instead of vanishing with it.
      const dialogs = document.querySelectorAll<HTMLDialogElement>("dialog[open]");
      const host = dialogs[dialogs.length - 1] ?? null;
      const key = counter.current;
      host?.addEventListener(
        "close",
        () => setCurrent((state) => (state?.key === key ? { ...state, host: null } : state)),
        { once: true },
      );
      setCurrent({ message, options, key, host });
      if (options.tone !== "error") timer.current = setTimeout(dismiss, STAY_MS);
    },
    [dismiss],
  );

  const error = current?.options.tone === "error";
  const action = current?.options.action;
  const layer = (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(6.5rem+var(--dock,0px)+env(safe-area-inset-bottom))] z-50 flex justify-center px-4 desk:bottom-8 desk:justify-end desk:px-8"
    >
      {current && (
        <div
          key={current.key}
          inert={current.leaving}
          data-leaving={current.leaving ? "" : undefined}
          data-tone={current.options.tone}
          className={`toast-panel solid pointer-events-auto flex min-h-13 w-full max-w-[420px] items-center gap-2.5 rounded-row bg-surface py-1 pl-4 pr-1.5 text-sm text-ink shadow-toast ${error ? "border border-danger" : ""}`}
        >
          {error ? <CircleAlert aria-hidden strokeWidth={1.8} className="size-4.5 shrink-0 text-danger" /> : <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-accent" />}
          <span className="min-w-0 flex-1 py-2">{current.message}</span>
          {action && (
            <button
              type="button"
              className="min-h-11 min-w-11 shrink-0 rounded-field px-3 font-semibold text-accent"
              onClick={() => {
                action.onClick();
                dismiss();
              }}
            >
              {action.label}
            </button>
          )}
          {error && (
            <button type="button" aria-label="Dismiss" onClick={dismiss} className="grid size-11 shrink-0 place-items-center rounded-field">
              <X aria-hidden strokeWidth={2} className="size-4" />
            </button>
          )}
        </div>
      )}
    </div>
  );

  return (
    <ToastContext.Provider value={toast}>
      {children}
      {current?.host ? createPortal(layer, current.host) : layer}
    </ToastContext.Provider>
  );
}
