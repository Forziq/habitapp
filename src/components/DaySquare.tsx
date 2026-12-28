import type { DayState } from "@/lib/habits";

const STATES: Record<DayState, string> = {
  done: "bg-ink",
  // Filled from the bottom, as far as half.
  part: "bg-linear-to-t from-ink from-50% to-track to-50%",
  skipped: "border border-dashed border-ink-3",
  paused: "border border-dashed border-ink-3",
  missed: "bg-track",
  covered: "bg-radial-[circle] from-ink-3 from-[1.5px] to-transparent to-[2px]",
  off: "",
};

/** One day in a strip or a history grid: full, half, dashed when skipped or paused, faint when missed, a dot when a linked habit was done instead, empty when not due. */
export function DaySquare({ state, title, className = "h-5 w-3.5 rounded-[3px]", today }: {
  state: DayState;
  title?: string;
  className?: string;
  today?: boolean;
}) {
  return <span aria-hidden title={title} className={`block shrink-0 ${className} ${STATES[state]} ${today ? "outline-2 outline-offset-1 outline-accent" : ""}`} />;
}
