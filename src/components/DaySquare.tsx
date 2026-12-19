import type { CSSProperties } from "react";
import { shortDate, weekdayName } from "@/lib/dates";
import type { DayState, HabitDay } from "@/lib/habits";

const STATES: Record<DayState, string> = {
  done: "bg-accent-ring",
  part: "bg-accent-soft inset-ring-[1.5px] inset-ring-accent-ring",
  skipped: "inset-ring-[1.5px] inset-ring-line-strong",
  paused: "bg-paused inset-ring-1 inset-ring-track",
  missed: "bg-track",
  off: "bg-track",
};

/** One day in a week strip or a history grid. Put the wording for screen readers on the strip. */
export function DaySquare({ state, index = 0, title, className = "size-3.5 rounded-[3px]", today }: {
  state: DayState;
  index?: number;
  title?: string;
  className?: string;
  today?: boolean;
}) {
  return (
    <span
      aria-hidden
      title={title}
      style={{ "--i": index } as CSSProperties}
      className={`square block shrink-0 ${className} ${STATES[state]} ${today ? "inset-ring-2 inset-ring-ink" : ""}`}
    />
  );
}

/** Seven squares, one per day of this week. */
export function WeekStrip({ days, className = "" }: { days: HabitDay[]; className?: string }) {
  const done = days.filter((day) => day.state === "done").length;
  return (
    <span role="img" aria-label={`This week: ${done} of 7 days done`} className={`flex gap-1 ${className}`}>
      {days.map((day, index) => (
        <DaySquare key={day.date} state={day.state} index={index} title={shortDate(day.date)} />
      ))}
    </span>
  );
}

/** The letters above a column of week strips. */
export function WeekLetters({ days }: { days: { date: string }[] }) {
  return (
    <span aria-hidden className="mono text-small flex gap-1 text-ink-3">
      {days.map(({ date }) => (
        <span key={date} className="w-3.5 text-center">{weekdayName(date)[0]}</span>
      ))}
    </span>
  );
}
