"use client";

import { useEffect, useState } from "react";
import { longDate } from "@/lib/dates";
import { dublinParts } from "@/lib/day";

/** Desktop: the time and the date in Dublin, beside the way in. */
export function Now({ date }: { date: ReturnType<typeof dublinParts> }) {
  const [now, setNow] = useState(date);
  useEffect(() => {
    const timer = setInterval(() => setNow(dublinParts(new Date())), 10_000);
    return () => clearInterval(timer);
  }, []);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    <div className="max-desk:hidden">
      <p className="mono text-[7.5rem] font-medium leading-none tracking-[-0.03em]">{pad(now.hour)}:{pad(now.minute)}</p>
      <p className="mt-4 text-[1.625rem] font-medium text-ink-2">{longDate(now.date)}</p>
    </div>
  );
}
