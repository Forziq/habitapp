"use client";

import { usePathname } from "next/navigation";
import { isAlone, isFullScreen } from "./shell/places";
import { useEffect, useState, type ReactNode } from "react";
import { isToday } from "./shell/AppShell";

/** Pages whose charts have already drawn themselves. Lives as long as the app stays open. */
const seen = new Set<string>();

/** Rings and bars have all finished by then. */
const DRAWING_MS = 1600;

/** Views of the same screen (task lists, one habit or another) share a key. */
function pageKey(pathname: string): string {
  if (pathname.startsWith("/tasks")) return "/tasks";
  return pathname.replace(/\/\d+$/, "/id");
}

/**
 * The page's content area. Pages open at once, without an entrance: glass can't blur the field while it fades.
 * The first visit to a page is marked with data-first, which lets its charts draw themselves (globals.css).
 */
export function PageTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname()!;
  // These have no tab bar and no spine.
  const fullScreen = isFullScreen(pathname);
  const key = pageKey(pathname);
  const [page, setPage] = useState({ key, first: true });
  if (page.key !== key) setPage({ key, first: !seen.has(key) });

  useEffect(() => {
    if (!page.first) return;
    const timer = setTimeout(() => {
      seen.add(page.key);
      setPage((current) => (current.key === page.key ? { ...current, first: false } : current));
    }, DRAWING_MS);
    return () => {
      clearTimeout(timer);
      seen.add(page.key);
    };
  }, [page]);

  return (
    <div className="overflow-x-clip">
      <div
        data-first={page.first ? "" : undefined}
        className={`relative pl-6 pr-4 pt-[calc(1.25rem+env(safe-area-inset-top))] desk:px-10 desk:pb-14 desk:pt-8 ${
          fullScreen ? "pb-[calc(1.25rem+env(safe-area-inset-bottom))]" : "pb-[calc(6.5rem+var(--dock,0px)+env(safe-area-inset-bottom))]"
        }`}
      >
        {/* The spine: Today draws its own, which its ticks travel along. */}
        {!isToday(pathname) && !fullScreen && <span aria-hidden className="page-spine absolute bottom-25 left-2 top-[calc(9.5rem+env(safe-area-inset-top))] w-px bg-edge desk:hidden" />}
        <div className={`desk:max-w-280 ${isAlone(pathname) ? "mx-auto" : ""}`}>{children}</div>
      </div>
    </div>
  );
}
