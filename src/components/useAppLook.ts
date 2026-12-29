"use client";

import { useSyncExternalStore } from "react";
import { motionLevel } from "@/lib/motion";

const DARK = "(prefers-color-scheme: dark)";
const STILL = "(prefers-reduced-motion: reduce)";

function subscribe(onChange: () => void) {
  const queries = [DARK, STILL].map((query) => window.matchMedia(query));
  queries.forEach((query) => query.addEventListener("change", onChange));
  const setting = new MutationObserver(onChange);
  setting.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-motion"] });
  return () => {
    queries.forEach((query) => query.removeEventListener("change", onChange));
    setting.disconnect();
  };
}

function read(): string {
  const { theme } = document.documentElement.dataset;
  const dark = theme === "dark" || (theme !== "light" && window.matchMedia(DARK).matches);
  return `${dark ? "dark" : "light"} ${motionLevel() === "full" ? "" : "calm"}`;
}

/** Light or dark, and whether things may move, for what can't read it from the app's own CSS. Null on the server. */
export function useAppLook(): { look: "light" | "dark"; calm: boolean } | null {
  const now = useSyncExternalStore(subscribe, read, () => null);
  if (now === null) return null;
  return { look: now.startsWith("dark") ? "dark" : "light", calm: now.endsWith("calm") };
}
