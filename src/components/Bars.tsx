export type Bar = {
  key: string;
  value: number;
  /** Under the bar, in the figure face. */
  tick?: string;
  /** On hover: the day and what was done. */
  title?: string;
  /** Where Egor is now: the accent. */
  current?: boolean;
  /** Its figure stands above it. */
  labelled?: boolean;
};

const STUB = 3;

/** Upright bars in ink, the current one in the accent. `label` says what they show, for screen readers. */
export function Bars({ bars, label, height, target, className = "gap-2" }: {
  bars: Bar[];
  label: string;
  height: number;
  /** Drawn as a dashed line. */
  target?: number;
  className?: string;
}) {
  const top = Math.max(1, ...bars.map((bar) => bar.value), target ?? 0);
  const ticked = bars.some((bar) => bar.tick !== undefined);
  return (
    <div role="img" aria-label={label}>
      <div aria-hidden className={`relative flex items-end ${className}`} style={{ height: height + 20 }}>
        {bars.map((bar) => (
          <span key={bar.key} title={bar.title} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1 self-stretch">
            {bar.labelled && bar.value > 0 && <span className="mono text-xs leading-4 text-ink-2">{bar.value.toLocaleString("en-GB")}</span>}
            <span
              style={{ height: bar.value > 0 ? Math.max(STUB, (bar.value / top) * height) : STUB }}
              className={`bar-y w-full max-w-8 origin-bottom rounded-t-[4px] transition-[height] duration-(--count) ease-standard ${bar.value === 0 ? "bg-track" : bar.current ? "bg-accent" : "bg-ink"}`}
            />
          </span>
        ))}
        {target !== undefined && (
          <span className="pointer-events-none absolute inset-x-0 border-t border-dashed border-ink-3" style={{ bottom: (target / top) * height }} />
        )}
      </div>
      {ticked && (
        <div aria-hidden className={`text-tick mt-2 flex text-ink-2 ${className}`}>
          {bars.map((bar) => <span key={bar.key} className="min-w-0 flex-1 overflow-visible whitespace-nowrap text-center">{bar.tick}</span>)}
        </div>
      )}
    </div>
  );
}
