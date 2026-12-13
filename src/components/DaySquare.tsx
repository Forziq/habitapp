import type { CSSProperties } from "react";

export type DayState = "done" | "part" | "missed" | "off";

const STATES: Record<DayState, string> = {
  done: "bg-accent-ring",
  part: "bg-accent-soft inset-ring-[1.5px] inset-ring-accent-ring",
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
