"use client";

import type { CSSProperties, RefObject } from "react";
import { FOCUS_GOAL_MIN } from "@/lib/focus";
import type { FocusState } from "@/server/services/focus";
import { useFocusClock } from "./useFocusClock";

const RADIUS = 30;
const LENGTH = 2 * Math.PI * RADIUS;

/** An ink ring that ends in a node. */
function Ring({ index, value, fraction, label, detail, spoken, halo }: {
  index: number;
  value: string;
  fraction: number;
  label: string;
  detail: string;
  spoken: string;
  halo?: RefObject<HTMLSpanElement | null>;
}) {
  const part = Math.min(1, Math.max(0, fraction));
  return (
    <div className="flex min-w-0 flex-col items-center gap-2 desk:gap-2.5">
      <div role="img" aria-label={spoken} className="relative size-19 desk:size-22">
        <svg viewBox="0 0 76 76" aria-hidden style={{ "--i": index, "--arc": LENGTH } as CSSProperties} className="size-full -rotate-90 overflow-visible">
          <circle cx={38} cy={38} r={RADIUS} fill="none" strokeWidth={5} className="stroke-track" />
          <circle cx={38} cy={38} r={RADIUS} fill="none" strokeWidth={5} strokeLinecap="round" strokeDasharray={LENGTH} strokeDashoffset={LENGTH * (1 - part)} className="arc stroke-ink" />
          <g style={{ transform: `rotate(${part * 360}deg)`, transformOrigin: "38px 38px" }} className="knob fill-ink">
            <circle cx={68} cy={38} r={8} opacity={0.14} />
            <circle cx={68} cy={38} r={4} />
          </g>
        </svg>
        <span ref={halo} aria-hidden className="halo absolute -inset-0.5 rounded-full border-2 border-accent" />
        <span aria-hidden className="mono absolute inset-0 grid place-items-center text-[1.0625rem] font-medium desk:text-[1.1875rem]">{value}</span>
      </div>
      <div className="flex flex-col items-center">
        <span className="text-sm font-medium">{label}</span>
        <span className="small-mono text-ink-3">{detail}</span>
      </div>
    </div>
  );
}

/** How the day stands: habits done and minutes of focus. Money joins them later. */
export function Rings({ done, due, focus, habitsHalo }: { done: number; due: number; focus: FocusState; habitsHalo: RefObject<HTMLSpanElement | null> }) {
  const left = useFocusClock(focus.running);
  const minutes = focus.minutesToday + (focus.running ? Math.floor((focus.running.preset * 60 - left) / 60) : 0);
  const closed = due > 0 && done === due;
  return (
    <div className="glass grid grid-cols-2 rounded-[20px] px-2 py-4 desk:rounded-3xl desk:px-4 desk:py-6">
      <Ring
        index={0}
        halo={habitsHalo}
        label="Habits"
        value={due === 0 ? "–" : `${done}/${due}`}
        fraction={due === 0 ? 0 : done / due}
        detail={due === 0 ? "none due" : closed ? "Day closed" : `${due - done} left`}
        spoken={due === 0 ? "No habits due today" : `Habits: ${done} of ${due} done`}
      />
      <Ring
        index={1}
        label="Focus"
        value={`${minutes}m`}
        fraction={minutes / FOCUS_GOAL_MIN}
        detail={`of ${FOCUS_GOAL_MIN / 60} h`}
        spoken={`Focus: ${minutes} minutes of ${FOCUS_GOAL_MIN / 60} hours`}
      />
    </div>
  );
}
