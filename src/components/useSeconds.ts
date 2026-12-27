"use client";

import { useEffect, useState } from "react";

/** One timer for everything on the page that shows seconds. It rests while the tab is hidden and nobody listens. */
const listeners = new Set<(now: number) => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

function tick() {
  clearTimeout(timer);
  if (listeners.size === 0 || document.hidden) return;
  const now = Date.now();
  for (const listen of listeners) listen(now);
  timer = setTimeout(tick, 1000 - (now % 1000) + 5);
}

/** The time by the second, or by the minute it was given while `on` is false. Starts from that, so the first render matches the server's. */
export function useSeconds(now: number, on: boolean): number {
  const [current, setCurrent] = useState(now);
  useEffect(() => {
    if (!on) return;
    if (listeners.size === 0) document.addEventListener("visibilitychange", tick);
    listeners.add(setCurrent);
    tick();
    return () => {
      listeners.delete(setCurrent);
      if (listeners.size > 0) return;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [on]);
  return on ? Math.max(current, now) : now;
}
