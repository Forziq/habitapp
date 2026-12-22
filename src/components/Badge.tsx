import { Check, Sparkles, X } from "lucide-react";
import type { ReactNode } from "react";

const TONES = {
  neutral: "bg-track text-ink-2",
  /** Done, or added by Claude: with a check. */
  good: "bg-ok-soft text-ok-text",
  warn: "bg-warn-soft text-warn",
  /** Cancelled, missed or broken: with a cross. */
  danger: "bg-danger-soft text-danger",
  /** Where Egor is now. */
  accent: "bg-accent-soft text-ink inset-ring inset-ring-accent",
  /** The same, waiting for Claude. */
  queued: "bg-accent-soft text-ink inset-ring inset-ring-accent",
  /** Not real yet, or resting: planned, skipped, paused, paper. */
  dashed: "border border-dashed border-ink-3 text-ink-2",
};
const ICONS: Partial<Record<keyof typeof TONES, ReactNode>> = {
  good: <Check aria-hidden strokeWidth={3} className="size-3" />,
  danger: <X aria-hidden strokeWidth={2.6} className="size-3" />,
  queued: <Sparkles aria-hidden strokeWidth={2} className="size-3" />,
};

/** A word about something's state. Never pressable, and never colour alone. */
export function Badge({ tone = "neutral", figure, className = "", children }: {
  tone?: keyof typeof TONES;
  /** Set in the figure face: counts and priority marks. */
  figure?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className={`inline-flex min-h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-tag px-2 text-xs font-medium ${figure ? "mono" : ""} ${TONES[tone]} ${className}`}>
      {ICONS[tone]}
      {children}
    </span>
  );
}
