import { Check } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";

const SIZE = 44;
const RADIUS = 18;
const LENGTH = 2 * Math.PI * RADIUS;

type Props = {
  value: number;
  target: number;
  label: string;
  /** Position in a list, so rings draw one after another on a first load. */
  index?: number;
  /** The habit's emoji, shown inside until the tick is stamped over it. */
  emoji?: string;
  /** Shown inside instead of the tick, e.g. a percentage. */
  children?: ReactNode;
};

/** Progress ring. Done is a full ring around a filled disc with a tick, never colour alone. */
export function Ring({ value, target, label, index = 0, emoji, children }: Props) {
  const fraction = target > 0 ? Math.min(value / target, 1) : 0;
  const done = !children && target > 0 && value >= target;
  const style = { "--ring-length": LENGTH, "--i": index } as CSSProperties;

  return (
    <span role="img" aria-label={label} className="relative inline-flex size-11 shrink-0 items-center justify-center">
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} fill="none" strokeWidth={3.5} className="absolute inset-0 size-full -rotate-90" aria-hidden>
        <circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} className="stroke-track" />
        <circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          style={style}
          // A rounded cap on an empty arc would still draw a dot.
          className={`ring-value stroke-accent-ring ${fraction === 0 ? "opacity-0" : ""}`}
          strokeLinecap="round"
          strokeDasharray={LENGTH}
          strokeDashoffset={LENGTH * (1 - fraction)}
        />
      </svg>
      {done && (
        <span aria-hidden className="ring-tick absolute inset-1.5 flex items-center justify-center rounded-full bg-accent text-on-accent">
          <Check strokeWidth={2.5} className="size-[18px]" />
        </span>
      )}
      {!done && !children && emoji && <span aria-hidden className="relative text-lg leading-none">{emoji}</span>}
      {children && <span aria-hidden className="relative">{children}</span>}
    </span>
  );
}
