"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { GlassSurface } from "./GlassSurface";

type ToastOptions = { action?: { label: string; onClick: () => void }; durationMs?: number };
type ToastState = { message: string; options: ToastOptions; key: number };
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
      setCurrent({ message, options, key: counter.current });
      timer.current = setTimeout(() => setCurrent(null), options.durationMs ?? 4000);
    },
    [],
  );

  return (
    <ToastContext.Provider value={toast}>
      {children}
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
    </ToastContext.Provider>
  );
}
