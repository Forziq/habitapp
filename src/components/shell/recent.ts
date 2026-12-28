"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { addVisit, oftenVisited, readVisits } from "@/lib/recent-pages";
import { movedTo, PAGES, pageAt, type AppPage } from "./pages";

const KEY = "recent-pages";
/** Passing through on the way to somewhere else isn't a visit. */
const STAY_MS = 2000;
const SHOWN = 6;

const saved = () => {
  try {
    return readVisits(localStorage.getItem(KEY));
  } catch {
    return {};
  }
};

/** Counts the pages he stays on. Kept on this device: what he opens on the phone isn't what he opens on the Mac. */
export function CountVisits() {
  const pathname = usePathname()!;
  const kind = useSearchParams()?.get("kind") ?? null;
  const href = pageAt(pathname, kind)?.href;
  useEffect(() => {
    if (!href) return;
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(KEY, JSON.stringify(addVisit(saved(), href, Date.now())));
      } catch {
        // Storage is full or switched off: there are no recent pages, and nothing else changes.
      }
    }, STAY_MS);
    return () => clearTimeout(timer);
  }, [href]);
  return null;
}

/** The pages he goes back to, without the one that's open. Call it when they're about to show. */
export function recentPages(): AppPage[] {
  if (typeof window === "undefined") return [];
  const here = pageAt(location.pathname, new URLSearchParams(location.search).get("kind"))?.href;
  return [...new Set(oftenVisited(saved(), Date.now()).map(movedTo))]
    .filter((href) => href !== here)
    .flatMap((href) => PAGES.find((page) => page.href === href) ?? [])
    .slice(0, SHOWN);
}
