"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, type KeyboardEvent } from "react";
import { useSearch } from "@/components/Search";
import type { AppPage } from "./pages";

export type Space = "today" | "track" | "brain" | "grow";

const ROW = "text-control flex min-h-11 w-full items-center gap-3 rounded-field px-3 text-left font-medium -outline-offset-2 transition-colors duration-fast hover:bg-fill data-[over]:bg-accent-soft";
const CORNER: Record<Space, string> = { today: "left-3 origin-bottom-left", track: "left-3 origin-bottom-left", brain: "right-3 origin-bottom-right", grow: "right-3 origin-bottom-right" };

/** The row under a finger that slid here without lifting. */
export const rowAt = (x: number, y: number): HTMLElement | null => document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-tab-menu] [role=menuitem]") ?? null;

/** What holding a tab brings up: the pages inside it, or under Today the ones he goes back to and Search. */
export function TabMenu({ space, label, pages, current, focus, onClose }: {
  space: Space;
  label: string;
  pages: AppPage[];
  /** The address of the page that's open. */
  current: string | null;
  /** Opened with the keyboard, so the first row takes the focus. */
  focus: boolean;
  onClose: (back: boolean) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const openSearch = useSearch();

  useEffect(() => {
    if (focus) root.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    const onEscape = (event: globalThis.KeyboardEvent) => event.key === "Escape" && onClose(true);
    document.addEventListener("keydown", onEscape);
    return () => document.removeEventListener("keydown", onEscape);
  }, [focus, onClose]);

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Tab") return onClose(false);
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const rows = [...root.current!.querySelectorAll<HTMLElement>("[role=menuitem]")];
    const step = event.key === "ArrowDown" ? 1 : -1;
    rows[(rows.indexOf(document.activeElement as HTMLElement) + step + rows.length) % rows.length].focus();
  }

  return (
    <div
      ref={root}
      data-tab-menu
      role="menu"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={`menu-panel solid scroll-quiet fixed bottom-[calc(5.75rem+max(8px,env(safe-area-inset-bottom)-12px))] z-50 max-h-[calc(100dvh-8rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-61 select-none overflow-y-auto rounded-[18px] bg-surface p-1.5 shadow-menu [-webkit-touch-callout:none] desk:hidden ${CORNER[space]}`}
    >
      {space === "today" && <p role="presentation" className="eyebrow px-3 pb-1.5 pt-2.5 text-ink-2!">Recent pages</p>}
      {space === "today" && pages.length === 0 && <p role="presentation" className="text-small px-3 pb-2.5 text-ink-2">The ones you go back to show here.</p>}
      {pages.map(({ href, label: name, Icon }) => (
        <Link key={href} href={href} role="menuitem" tabIndex={-1} draggable={false} aria-current={href === current ? "page" : undefined} onClick={() => onClose(false)} className={`${ROW} ${href === current ? "text-accent" : ""}`}>
          <Icon aria-hidden strokeWidth={1.8} className="size-4.5 shrink-0" />
          {name}
        </Link>
      ))}
      {space === "today" && (
        <div role="none" className="mt-1.5 border-t border-line pt-1.5">
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            onClick={() => {
              onClose(false);
              openSearch();
            }}
            className={ROW}
          >
            <Search aria-hidden strokeWidth={1.8} className="size-4.5 shrink-0" />
            Search or add
          </button>
        </div>
      )}
    </div>
  );
}
