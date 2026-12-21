"use client";

import { useCallback, useRef, type RefObject } from "react";
import { EASE, duration, isDesktop, motionLevel } from "@/lib/motion";

const LENGTH = 88;

/** Sends the light streak along the spine from a pressed row to the panel it counts in. Phones only. */
export function useSpine(): { spine: RefObject<HTMLDivElement | null>; glide: (from: Element, to: "top" | "habits") => void } {
  const spine = useRef<HTMLDivElement>(null);
  const glide = useCallback((from: Element, to: "top" | "habits") => {
    const line = spine.current;
    const streak = line?.firstElementChild;
    const target = line?.parentElement?.querySelector(`[data-spine="${to}"]`);
    if (!line || !streak || !target || isDesktop() || motionLevel() === "reduced") return;
    const top = line.getBoundingClientRect().top;
    const row = from.getBoundingClientRect();
    const start = row.top + row.height / 2 - top;
    const end = target.getBoundingClientRect().top - top;
    // Its bright end leads, whichever way it goes.
    const at = (y: number) => (end < start ? `translateY(${y}px)` : `translateY(${y - LENGTH}px) scaleY(-1)`);
    streak.animate(
      [
        { opacity: 0, transform: at(start) },
        { opacity: 1, offset: 0.12 },
        { opacity: 1, offset: 0.88 },
        { opacity: 0, transform: at(end) },
      ],
      { duration: duration("streak", line), easing: EASE.soft },
    );
  }, []);
  return { spine, glide };
}

/** The thin line down the phone's left gutter, with a node at each section. */
export function Spine({ ref }: { ref: RefObject<HTMLDivElement | null> }) {
  return (
    <div ref={ref} aria-hidden className="absolute inset-y-0 -left-4 w-px bg-edge desk:hidden">
      <span style={{ height: LENGTH }} className="absolute -left-px top-0 w-[3px] rounded-full bg-linear-to-b from-transparent via-accent via-15% to-transparent opacity-0" />
    </div>
  );
}
