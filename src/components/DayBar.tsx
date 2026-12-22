/** How much of something is done or gone, as a thin bar. Ink, or the accent for what is happening now. */
export function DayBar({ fraction, label, current }: { fraction: number; label: string; current?: boolean }) {
  return (
    <div role="img" aria-label={label} className="relative h-1.5 overflow-hidden rounded-[3px] bg-track">
      <span className={`bar-x absolute inset-y-0 left-0 origin-left rounded-[3px] ${current ? "bg-accent" : "bg-ink"}`} style={{ width: `${Math.min(1, Math.max(0, fraction)) * 100}%` }} />
    </div>
  );
}
