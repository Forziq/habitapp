"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { dayClock, type DayClock } from "@/lib/day";

/**
 * Where the app day stands, updated every minute. Starts from the server's time so the first
 * render matches, and reloads the page's data when the day ends while the app is open.
 */
export function useClock(serverNow: number, dayEndHour: number, today: string): DayClock {
  const router = useRouter();
  const [now, setNow] = useState(serverNow);
  const clock = dayClock(new Date(now), dayEndHour);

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

  const dayEnded = clock.day !== today;
  useEffect(() => {
    if (dayEnded) router.refresh();
  }, [dayEnded, router]);

  return clock;
}
