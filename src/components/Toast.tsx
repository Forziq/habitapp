"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { GlassSurface } from "./GlassSurface";

type ToastOptions = { action?: { label: string; onClick: () => void }; durationMs?: number };
type ToastState = { message: string; options: ToastOptions; key: number; host: HTMLElement | null };
type ToastFn = (message: string, options?: ToastOptions) => void;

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
    setCurrent(null);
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
      timer.current = setTimeout(() => setCurrent(null), options.durationMs ?? 4000);
    },
    [],
  );

  const layer = (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-50 flex justify-center px-4 desk:bottom-6"
    >
      {current && (
        <GlassSurface
          key={current.key}
          className="toast-capsule text-subhead pointer-events-auto flex max-w-md items-center gap-3 rounded-full py-1 pl-5 pr-2 text-label"
        >
          <span className="py-2">{current.message}</span>
          {current.options.action && (
            <button
              type="button"
              className="min-h-11 min-w-11 rounded-full px-3 font-semibold text-accent-text"
              onClick={() => {
                current.options.action?.onClick();
                dismiss();
              }}
            >
              {current.options.action.label}
            </button>
          )}
        </GlassSurface>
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
