"use client";

import { useSyncExternalStore } from "react";
import { isDesktop } from "@/lib/motion";

function subscribe(onChange: () => void) {
  const query = window.matchMedia("(min-width: 1024px)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** For behaviour that differs on desktop. Layout uses the `desk:` classes instead. */
export function useIsDesktop(): boolean {
  return useSyncExternalStore(subscribe, isDesktop, () => false);
}
