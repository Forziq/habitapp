import type { ReactNode } from "react";

/** The round mark of something that can be ticked: an outline, then a green disc whose check draws itself. */
export function TickMark({ done, icon, pop, className = "size-[26px]" }: { done: boolean; icon?: ReactNode; /** Just ticked: the disc pops once. */ pop?: boolean; className?: string }) {
  return (
    <span className={`grid place-items-center rounded-full border-[1.5px] transition-colors duration-base ease-enter ${done ? "border-ok bg-ok text-on-ok" : "border-ink-3 text-ink-2"} ${done && pop ? "tick-pop" : ""} ${className}`}>
      {icon ?? (
        <svg viewBox="0 0 24 24" aria-hidden className="size-4" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 12.5l5 5L20 6.5" strokeDasharray={24} strokeDashoffset={done ? 0 : 24} className="tick-mark" />
        </svg>
      )}
    </span>
  );
}

/** The square one: picked for something, not done. */
export function PickMark({ picked }: { picked: boolean }) {
  return (
    <span aria-hidden className={`grid size-[26px] place-items-center rounded-lg border-[1.5px] transition-colors duration-base ${picked ? "border-accent bg-accent text-on-accent" : "border-ink-3 text-transparent"}`}>
      <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 12.5l5 5L20 6.5" />
      </svg>
    </span>
  );
}
