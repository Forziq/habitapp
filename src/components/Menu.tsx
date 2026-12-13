"use client";

import { Ellipsis } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { IconButton } from "./IconButton";

type MenuItem = { label: string; tone?: "danger"; onSelect: () => void };

/** The ••• button and its short list of actions. Arrow keys move, Esc or a tap outside closes. */
export function Menu({ label, items, icon }: { label: string; items: MenuItem[]; icon?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    const onPointerDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  function close() {
    setOpen(false);
    root.current?.querySelector<HTMLElement>("button")?.focus();
  }

  function onKeyDown(e: KeyboardEvent) {
    if (!open) return;
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "Tab") {
      setOpen(false);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const options = [...root.current!.querySelectorAll<HTMLElement>("[role=menuitem]")];
      const step = e.key === "ArrowDown" ? 1 : -1;
      options[(options.indexOf(document.activeElement as HTMLElement) + step + options.length) % options.length].focus();
    }
  }

  return (
    <div ref={root} onKeyDown={onKeyDown} className="relative">
      <IconButton
        label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
        icon={icon ?? <Ellipsis aria-hidden strokeWidth={1.75} className="size-5" />}
      />
      {open && (
        <div id={id} role="menu" aria-label={label} className="fade-in absolute right-0 top-full z-10 mt-1 min-w-44 overflow-hidden rounded-card bg-surface shadow-dialog">
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
              className={`flex min-h-12 w-full items-center border-t border-line px-4 text-left -outline-offset-2 transition-colors duration-fast first:border-t-0 hover:bg-raised ${
                item.tone === "danger" ? "text-danger" : ""
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
