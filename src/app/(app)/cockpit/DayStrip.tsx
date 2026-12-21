"use client";

import { Check } from "lucide-react";
import { useEffect, useRef, type CSSProperties } from "react";
import { useOnPress } from "@/components/cockpit/press";
import type { DayClock } from "@/lib/day";
import { axisMinutes, type PillState, type YourDay } from "@/lib/your-day";

const LANE = 34;
/** Under the lanes: the hour labels. */
const TICKS = 20;
/** The phone opens with this much of the past in view. */
const LEAD_PX = 120;
/** The app was away if the clock moved on by more than this many minutes at once. */
const AWAY = 60;

const PILLS: Record<PillState, string> = {
  past: "border-transparent bg-track text-ink-3",
  done: "border-transparent bg-ok-soft text-ok-text",
  current: "border-accent bg-accent text-on-accent",
  planned: "border-dashed border-ink-3 text-ink-2",
  trading: "border-transparent bg-warn-soft text-warn-text",
  neutral: "border-(--outline) bg-(--row) text-ink",
};
const STATE_WORDS: Record<PillState, string> = { past: "over", done: "done", current: "now", planned: "not done yet", trading: "trading", neutral: "" };

/** Today on a line: a strip that scrolls sideways on the phone, the whole day at once on desktop if there is room for 50 px an hour. */
export function DayStrip({ day, clock, dayEndHour }: { day: YourDay; clock: DayClock; dayEndHour: number }) {
  const strip = useRef<HTMLDivElement>(null);
  const halo = useRef<HTMLSpanElement>(null);
  useOnPress(halo);
  const { from, to, lanes, pills } = day;
  const span = (to - from) * 60;
  const passed = axisMinutes(clock.time, dayEndHour) - from * 60;
  const fraction = passed / span;

  // Opens at now, also when the app comes back after a while. Passing minutes leave it where Egor scrolled it.
  const seen = useRef<number | null>(null);
  useEffect(() => {
    const before = seen.current;
    seen.current = passed;
    const node = strip.current;
    if (!node || (before !== null && Math.abs(passed - before) <= AWAY)) return;
    node.scrollLeft = Math.max(0, fraction * node.scrollWidth - LEAD_PX);
  }, [passed, fraction]);

  const across = (minutes: number) => `calc(${minutes - from * 60} * var(--minute))`;
  return (
    <section aria-label={`Your day, now ${clock.time}`} className="glass flex flex-col gap-2 rounded-[18px] pb-2 pt-3 desk:gap-2.5 desk:rounded-3xl desk:px-7 desk:pb-3 desk:pt-4">
      <div className="flex items-baseline justify-between px-4 desk:px-0">
        <h2 className="eyebrow">Your day</h2>
        <p className="text-xs text-ink-3">
          Now <span className="small-mono font-medium text-accent-text">{clock.time}</span>
        </p>
      </div>
      {/* Focusable, so the arrow keys can scroll it. */}
      <div ref={strip} tabIndex={0} role="group" aria-label="Timeline" className="scroll-quiet @container overflow-x-auto overflow-y-hidden pt-1.5 -outline-offset-2 desk:-mx-4">
        <div
          style={{ "--span": span, height: lanes * LANE + TICKS } as CSSProperties}
          className="relative mx-4 w-[calc(var(--span)*var(--minute))] [--minute:calc(64px/60)] desk:[--minute:max(calc(50px/60),calc((100cqw-32px)/var(--span)))]"
        >
          <div aria-hidden style={{ transform: `scaleX(${fraction})`, bottom: TICKS }} className="paced absolute inset-x-0 top-0 origin-left bg-linear-to-r from-transparent to-accent-soft transition-transform" />
          {Array.from({ length: to - from + 1 }, (_, i) => (
            <span key={i} aria-hidden style={{ left: across((from + i) * 60) }} className="absolute inset-y-0">
              <span style={{ bottom: TICKS }} className="absolute top-0 w-px bg-track" />
              <span className="small-mono absolute bottom-0 -translate-x-1/2 text-[0.6875rem]! text-ink-3">{String((from + i) % 24).padStart(2, "0")}</span>
            </span>
          ))}
          <ul>
            {pills.map((pill) => (
              <li
                key={pill.key}
                style={{ left: across(pill.start), width: `calc(${pill.end - pill.start} * var(--minute))`, top: pill.lane * LANE }}
                className={`absolute flex h-7 min-w-fit items-center gap-1 rounded-lg border px-2 text-xs font-medium desk:h-7.5 desk:rounded-[10px] desk:px-2.5 ${PILLS[pill.state]}`}
              >
                {pill.state === "done" && <Check aria-hidden strokeWidth={3.2} className="size-[11px] shrink-0" />}
                <span className="max-w-35 truncate">{pill.label}</span>
                <span className="sr-only">{[pill.times, STATE_WORDS[pill.state]].filter(Boolean).join(", ")}</span>
              </li>
            ))}
          </ul>
          <div aria-hidden style={{ transform: `translateX(calc(${passed} * var(--minute)))`, bottom: TICKS - 4 }} className="paced pointer-events-none absolute -top-1 left-0 w-0 transition-transform">
            <span className="absolute inset-y-0 -left-px w-0.5 rounded-full bg-accent" />
            <span ref={halo} className="halo absolute -bottom-[9px] -left-[9px] size-[18px] rounded-full border-2 border-accent" />
            <span className="absolute -bottom-1.5 -left-1.5 grid size-3 place-items-center rounded-full border-2 border-accent bg-ground">
              <span className="size-1 rounded-full bg-accent" />
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
