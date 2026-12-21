"use client";

import { useEffect, useState } from "react";
import type { RunningFocus } from "@/server/services/focus";

/** Seconds left of the session, counting down once a second. The first render uses the server's figure, so both match. */
export function useFocusClock(running: RunningFocus | null): number {
  const [now, setNow] = useState<number | null>(null);
  const ticking = running !== null && !running.paused;
  const endsAt = running?.endsAt;
  useEffect(() => {
    if (!ticking) return;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      setNow(null);
    };
  }, [ticking, endsAt]);
  if (!running) return 0;
  if (running.paused || now === null) return running.secondsLeft;
  return Math.min(running.preset * 60, Math.max(0, Math.ceil((Date.parse(running.endsAt) - now) / 1000)));
}
