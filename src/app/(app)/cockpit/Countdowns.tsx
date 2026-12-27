"use client";

import { useState } from "react";
import { dayMonth } from "@/lib/dates";
import type { CountdownView } from "@/server/services/countdowns";
import { CountdownFigure } from "../grow/countdowns/CountdownFigure";
import { CountdownSheet } from "../grow/countdowns/CountdownSheet";

/** The days he counts down to, side by side on desktop where each has room. Pressing one opens it. */
export function Countdowns({ countdowns, today, now }: { countdowns: CountdownView[]; today: string; now: number }) {
  const [editing, setEditing] = useState<CountdownView | null>(null);
  return (
    <section aria-label="Countdowns">
      <ul className="flex flex-col gap-2 desk:flex-row desk:flex-wrap desk:gap-x-6 desk:gap-y-4">
        {countdowns.map((one) => (
          <li key={one.id} className="min-w-0 desk:flex-[1_1_18rem]">
            <button type="button" aria-haspopup="dialog" onClick={() => setEditing(one)} className="row pressable flex h-full min-h-14 w-full items-center gap-4 rounded-[14px] px-4 py-2.5 text-left desk:min-h-18 desk:rounded-2xl desk:px-5 desk:py-3">
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 text-[0.9375rem] font-medium wrap-anywhere">{one.name}</span>
                <span className="small-mono text-ink-2">{[dayMonth(one.next), one.time].filter(Boolean).join(" ")}</span>
              </span>
              <CountdownFigure countdown={one} today={today} now={now} className="text-xl leading-6" />
            </button>
          </li>
        ))}
      </ul>
      <CountdownSheet open={editing !== null} onClose={() => setEditing(null)} today={today} countdown={editing} />
    </section>
  );
}
