"use client";

import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { isCockpit } from "./cockpit/AppShell";
import { EASE, duration, isDesktop, motionLevel } from "@/lib/motion";

/** Pages that have already played their entrance. Lives as long as the app stays open. */
const seen = new Set<string>();

/** Entrances have all finished by then. */
const ENTRANCE_MS = 1600;
const SLIDE = 24;

/** Views of the same screen (task lists, one habit or another) share a key. */
function pageKey(pathname: string): string {
  if (pathname.startsWith("/tasks")) return "/tasks";
  return pathname.replace(/\/\d+$/, "/id");
}

/** Desktop settings panes fade by themselves (settings/template.tsx), so their nav stays still. */
function isPaneChange(from: string, to: string): boolean {
  return isDesktop() && from.startsWith("/settings") && to.startsWith("/settings");
}

/** Views of one screen crossfade; other pages slide, and slide back when going up. */
function slideFor(from: string, to: string): number {
  if (pageKey(from) === pageKey(to)) return 0;
  return from.startsWith(`${to}/`) ? -SLIDE : SLIDE;
}

/**
 * The page's content area. Slides and fades a new page in while the shell stays still, and
 * marks the first visit to a page with data-first, which is what lets entrances play (globals.css).
 * It fills the width from the top of the document, so fixed children keep their place while it moves.
 */
export function PageTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname()!;
  const key = pageKey(pathname);
  const [page, setPage] = useState({ key, first: true });
  if (page.key !== key) setPage({ key, first: !seen.has(key) });

  const ref = useRef<HTMLDivElement>(null);
  const previous = useRef(pathname);

  useLayoutEffect(() => {
    const from = previous.current;
    if (from === pathname) return;
    previous.current = pathname;
    if (isPaneChange(from, pathname)) return;
    const level = motionLevel();
    // Restored scroll positions only fade: moving the page would carry the fixed bar with it.
    const slide = level === "full" && window.scrollY === 0 ? slideFor(from, pathname) : 0;
    const ms = level === "reduced" ? duration("fast") : slide ? duration("page") : duration("base");
    ref.current?.animate(slide ? [{ opacity: 0, transform: `translateX(${slide}px)` }, { opacity: 1, transform: "none" }] : [{ opacity: 0 }, { opacity: 1 }], {
      duration: ms,
      easing: slide ? EASE.expressive : EASE.enter,
    });
  }, [pathname]);

  useEffect(() => {
    if (!page.first) return;
    const timer = setTimeout(() => {
      seen.add(page.key);
      setPage((current) => (current.key === page.key ? { ...current, first: false } : current));
    }, ENTRANCE_MS);
    return () => {
      clearTimeout(timer);
      seen.add(page.key);
    };
  }, [page]);

  return (
    <div className="overflow-x-clip">
      <div
        ref={ref}
        data-first={page.first ? "" : undefined}
        className={
          isCockpit(pathname)
            ? "pb-[calc(6.5rem+env(safe-area-inset-bottom))] pl-6 pr-4 pt-[calc(1.25rem+env(safe-area-inset-top))] desk:px-10 desk:pb-14 desk:pt-8"
            : "px-4 pb-[calc(5.75rem+var(--dock,0px)+env(safe-area-inset-bottom))] pt-[calc(1rem+env(safe-area-inset-top))] desk:px-9 desk:py-7"
        }
      >
        {children}
      </div>
    </div>
  );
}
