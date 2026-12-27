"use client";

import { useState } from "react";
import { dayMonth } from "@/lib/dates";
import type { CountdownView } from "@/server/services/countdowns";
import { CountdownFigure } from "../grow/countdowns/CountdownFigure";
import { CountdownSheet } from "../grow/countdowns/CountdownSheet";

/** The days he counts down to, side by side on desktop. Pressing one opens it. */
export function Countdowns({ countdowns, today, now, className }: { countdowns: CountdownView[]; today: string; now: number; className: string }) {
  const [editing, setEditing] = useState<CountdownView | null>(null);
  return (
    <section aria-label="Countdowns" className={className}>
      <ul className="flex flex-col gap-2 desk:grid desk:auto-cols-fr desk:grid-flow-col desk:gap-4">
        {countdowns.map((one) => (
          <li key={one.id} className="min-w-0">
            <button type="button" aria-haspopup="dialog" onClick={() => setEditing(one)} className="row pressable flex min-h-14 w-full items-center gap-3 rounded-[14px] px-3.5 py-2 text-left desk:min-h-18 desk:rounded-2xl desk:px-4.5">
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 text-[0.9375rem] font-medium wrap-anywhere">{one.name}</span>
                <span className="small-mono text-ink-2">{[dayMonth(one.next), one.time].filter(Boolean).join(" ")}</span>
              </span>
              <CountdownFigure countdown={one} today={today} now={now} className="max-w-[55%] text-xl leading-6" />
            </button>
          </li>
        ))}
      </ul>
      <CountdownSheet open={editing !== null} onClose={() => setEditing(null)} today={today} countdown={editing} />
    </section>
  );
}
