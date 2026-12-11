"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";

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
        className="pointer-events-none fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-50 flex justify-center px-4 md:bottom-6"
      >
        {current && (
          <div
            key={current.key}
            className="pointer-events-auto flex max-w-md items-center gap-3 rounded-2xl bg-foreground px-4 py-3 text-sm text-background shadow-lg"
          >
            <span>{current.message}</span>
            {current.options.action && (
              <button
                type="button"
                className="min-h-11 rounded-lg px-2 font-semibold text-accent"
                onClick={() => {
                  current.options.action?.onClick();
                  dismiss();
                }}
              >
                {current.options.action.label}
              </button>
            )}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}
