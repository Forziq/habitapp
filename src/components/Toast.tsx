"use client";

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

const STAY_MS = 5000;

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
  const action = current?.options.action ?? (error ? { label: "Dismiss", onClick: () => {} } : undefined);
  const layer = (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(5.25rem+var(--dock,0px)+env(safe-area-inset-bottom))] z-50 flex justify-center px-4 desk:bottom-6 desk:left-(--sidebar) desk:justify-start desk:px-6"
    >
      {current && (
        <div
          key={current.key}
          inert={current.leaving}
          data-leaving={current.leaving ? "" : undefined}
          data-tone={current.options.tone}
          className={`toast-panel text-control pointer-events-auto flex min-h-14 w-full max-w-md items-center gap-3 rounded-card py-1.5 pl-4 pr-2 desk:w-[360px] ${
            error ? "bg-danger-soft text-danger" : "bg-ink text-ground shadow-toast"
          }`}
        >
          <span className="flex-1 py-1.5">{current.message}</span>
          {action && (
            <button
              type="button"
              className={`min-h-11 min-w-11 shrink-0 rounded-control px-3 font-semibold outline-current! ${error ? "" : "text-(--toast-action)"}`}
              onClick={() => {
                action.onClick();
                dismiss();
              }}
            >
              {action.label}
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
