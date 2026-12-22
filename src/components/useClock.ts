"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { dayClock, type DayClock } from "@/lib/day";

/** The time, updated every minute and when the app comes back to the front. Starts from the server's, so the first render matches. */
export function useNow(serverNow: number): number {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      clearTimeout(timer);
      const current = Date.now();
      setNow(current);
      timer = setTimeout(tick, 60_000 - (current % 60_000) + 50);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return now;
}

/**
 * Where the app day stands, updated every minute. Starts from the server's time so the first
 * render matches, and reloads the page's data when the day ends while the app is open.
 */
export function useClock(serverNow: number, dayEndHour: number, today: string): DayClock {
  const router = useRouter();
  const clock = dayClock(new Date(useNow(serverNow)), dayEndHour);

  const dayEnded = clock.day !== today;
  useEffect(() => {
    if (dayEnded) router.refresh();
  }, [dayEnded, router]);

  return clock;
}
