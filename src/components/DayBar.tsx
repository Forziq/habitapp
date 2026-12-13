/** How much of something is done or gone, as a thin bar. */
export function DayBar({ fraction, label, tone = "ink" }: { fraction: number; label: string; tone?: "ink" | "accent" | "ring" }) {
  const colour = { ink: "bg-ink", accent: "bg-accent refill", ring: "bg-accent-ring" }[tone];
  return (
    <div role="img" aria-label={label} className="daybar relative h-1.5 overflow-hidden rounded-[3px] bg-track">
      {/* Keyed by tone: turning to the accent is the "day closed" refill, which starts from empty. */}
      <span key={tone} className={`bar-x absolute inset-y-0 left-0 origin-left rounded-[3px] ${colour}`} style={{ width: `${Math.min(1, Math.max(0, fraction)) * 100}%` }} />
    </div>
  );
}
