import type { ReactNode } from "react";

const TONES = {
  neutral: "bg-raised text-ink-2",
  accent: "bg-accent-soft text-accent-text",
  warn: "bg-warn-soft text-warn",
  danger: "bg-danger-soft text-danger",
};

export function Badge({ tone = "neutral", figure, className = "", children }: {
  tone?: keyof typeof TONES;
  /** Set in the figure face: counts and priority marks. */
  figure?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className={`inline-flex h-[22px] shrink-0 items-center gap-1 whitespace-nowrap rounded-badge px-[7px] text-xs font-semibold ${figure ? "mono" : ""} ${TONES[tone]} ${className}`}>
      {children}
    </span>
  );
}
