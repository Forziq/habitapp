import type { CSSProperties, RefObject } from "react";

const RADIUS = 30;
const LENGTH = 2 * Math.PI * RADIUS;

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

/** An ink ring that ends in a node, with the count inside. */
export function Ring({ spine, index, done, total, label, halo }: Props) {
  const part = total === 0 ? 0 : Math.min(1, done / total);
  return (
    <div data-spine={spine} role="img" aria-label={label} className="relative size-16 shrink-0 desk:size-19">
      <svg viewBox="0 0 76 76" aria-hidden style={{ "--i": index, "--arc": LENGTH } as CSSProperties} className="size-full -rotate-90 overflow-visible">
        <circle cx={38} cy={38} r={RADIUS} fill="none" strokeWidth={5} className="stroke-track" />
        <circle cx={38} cy={38} r={RADIUS} fill="none" strokeWidth={5} strokeLinecap="round" strokeDasharray={LENGTH} strokeDashoffset={LENGTH * (1 - part)} className="arc stroke-ink" />
        <g style={{ transform: `rotate(${part * 360}deg)`, transformOrigin: "38px 38px" }} className="knob fill-ink">
          <circle cx={68} cy={38} r={8} opacity={0.14} />
          <circle cx={68} cy={38} r={4} />
        </g>
      </svg>
      <span ref={halo} aria-hidden className="halo absolute -inset-0.5 rounded-full border-2 border-accent" />
      <span aria-hidden className="mono absolute inset-0 grid place-items-center text-[0.9375rem] font-medium desk:text-[1.0625rem]">{total === 0 ? "–" : `${done}/${total}`}</span>
    </div>
  );
}
