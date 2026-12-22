import type { RefObject } from "react";
import { Ring as PlainRing } from "@/components/Ring";

type Props = {
  /** What it counts: the light streak of a tick ends here (Spine.tsx). */
  spine: "top" | "habits";
  /** Its place on the page, so the rings draw one after the other. */
  index: number;
  done: number;
  total: number;
  /** "Habits: 3 of 6 done" */
  label: string;
  halo: RefObject<HTMLSpanElement | null>;
};

/** A panel's ring, with the count inside and the halo a tick gives it. */
export function Ring({ spine, index, done, total, label, halo }: Props) {
  return (
    <div data-spine={spine} className="relative size-16 shrink-0 desk:size-19">
      <PlainRing node index={index} part={total === 0 ? 0 : done / total} label={label} className="size-full">
        <span className="mono text-[0.9375rem] font-medium desk:text-[1.0625rem]">{total === 0 ? "–" : `${done}/${total}`}</span>
      </PlainRing>
      <span ref={halo} aria-hidden className="halo absolute -inset-0.5 rounded-full border-2 border-accent" />
    </div>
  );
}
