import type { CSSProperties, ReactNode } from "react";

const RADIUS = 30;
const LENGTH = 2 * Math.PI * RADIUS;

type Props = {
  /** 0 to 1. */
  part: number;
  /** "Reading, 9 of 12" */
  label: string;
  /** Its size, as classes. */
  className?: string;
  /** Its place on the page, so rings draw one after the other. */
  index?: number;
  /** Ends in a node, for the big ones. */
  node?: boolean;
  stroke?: number;
  /** What stands inside: a figure or an icon. */
  children?: ReactNode;
};

/** Progress to a whole: an ink ring on a pale track. */
export function Ring({ part, label, className = "size-11", index = 0, node, stroke = 5, children }: Props) {
  const drawn = Math.min(1, Math.max(0, part));
  return (
    <span role="img" aria-label={label} className={`relative inline-block shrink-0 ${className}`}>
      <svg viewBox="0 0 76 76" aria-hidden style={{ "--i": index, "--arc": LENGTH } as CSSProperties} className="size-full -rotate-90 overflow-visible">
        <circle cx={38} cy={38} r={RADIUS} fill="none" strokeWidth={stroke} className="stroke-track" />
        <circle
          cx={38}
          cy={38}
          r={RADIUS}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={LENGTH}
          strokeDashoffset={LENGTH * (1 - drawn)}
          // A rounded cap on an empty arc would still draw a dot.
          className={`arc stroke-ink ${drawn === 0 ? "opacity-0" : ""}`}
        />
        {node && (
          <g style={{ transform: `rotate(${drawn * 360}deg)`, transformOrigin: "38px 38px" }} className="knob fill-ink">
            <circle cx={68} cy={38} r={8} opacity={0.14} />
            <circle cx={68} cy={38} r={4} />
          </g>
        )}
      </svg>
      <span aria-hidden className="absolute inset-0 grid place-items-center">{children}</span>
    </span>
  );
}
