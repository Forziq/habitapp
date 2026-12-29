"use client";

import { Ellipsis, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { IconButton } from "./IconButton";

export type MenuItem = { label: string; icon?: LucideIcon; tone?: "danger"; onSelect: () => void };

/** The … button and its short list of actions, the red one last and apart. Arrow keys move, Esc or a tap outside closes. */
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
    // A press inside a frame, such as a page Claude designed, only shows as the focus going there.
    const onBlur = () => document.activeElement instanceof HTMLIFrameElement && setOpen(false);
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("blur", onBlur);
    };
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
        icon={icon ?? <Ellipsis aria-hidden strokeWidth={1.8} className="size-5" />}
      />
      {open && (
        <div id={id} role="menu" aria-label={label} className="menu-panel solid absolute right-0 top-full z-10 mt-2 w-61 origin-top-right rounded-[18px] bg-surface p-1.5 shadow-menu">
          {items.map(({ label: name, icon: Icon, tone, onSelect }, index) => (
            <div key={name} role="none" className={tone === "danger" && index > 0 ? "mt-1.5 border-t border-line pt-1.5" : ""}>
              <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                onClick={() => {
                  setOpen(false);
                  onSelect();
                }}
                className={`text-control flex min-h-11 w-full items-center gap-3 rounded-field px-3 text-left -outline-offset-2 transition-colors duration-fast hover:bg-fill ${tone === "danger" ? "text-danger" : ""}`}
              >
                {Icon && <Icon aria-hidden strokeWidth={1.8} className="size-4.5 shrink-0" />}
                {name}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
