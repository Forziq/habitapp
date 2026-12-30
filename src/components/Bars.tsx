export type Bar = {
  key: string;
  value: number;
  /** What it's compared with, as an outlined bar in front of it. */
  before?: number;
  /** How its figure is written, when that isn't just the number. */
  figure?: string;
  /** Under the bar, in the figure face. */
  tick?: string;
  /** On hover: the day and what was done. */
  title?: string;
  /** Where Egor is now: the accent. */
  current?: boolean;
  /** Worked out, not measured: drawn dashed. */
  estimate?: boolean;
  /** Its figure stands above it. */
  labelled?: boolean;
};

const STUB = 3;

/** Upright bars in ink, the current one in the accent. `label` says what they show, for screen readers. */
export function Bars({ bars, label, height, target, most = 1, className = "gap-2" }: {
  bars: Bar[];
  label: string;
  height: number;
  /** Drawn as a dashed line. */
  target?: number;
  /** The value a full bar stands for, when that isn't the highest one. */
  most?: number;
  className?: string;
}) {
  const top = Math.max(most, ...bars.flatMap((bar) => [bar.value, bar.before ?? 0]), target ?? 0);
  const tall = (value: number) => (value > 0 ? Math.max(STUB, (value / top) * height) : STUB);
  const ticked = bars.some((bar) => bar.tick !== undefined);
  return (
    <div role="img" aria-label={label}>
      <div aria-hidden className={`relative flex items-end ${className}`} style={{ height: height + 20 }}>
        {bars.map((bar) => (
          <span key={bar.key} title={bar.title} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1 self-stretch">
            {bar.labelled && bar.value > 0 && <span className="mono text-xs leading-4 text-ink-2">{bar.figure ?? bar.value.toLocaleString("en-GB")}</span>}
            <span className="flex w-full items-end justify-center gap-0.5">
              {bar.before !== undefined && <span style={{ height: tall(bar.before) }} className={`bar-y w-full max-w-5 origin-bottom rounded-t-[4px] ${bar.before === 0 ? "bg-track" : "border-[1.5px] border-b-0 border-ink-3"}`} />}
              <span
                style={{ height: tall(bar.value) }}
                className={`bar-y w-full ${bar.before === undefined ? "max-w-8" : "max-w-5"} origin-bottom rounded-t-[4px] transition-[height] duration-(--count) ease-standard ${bar.value === 0 ? "bg-track" : bar.estimate ? `border-[1.5px] border-b-0 border-dashed bg-row ${bar.current ? "border-accent" : "border-ink"}` : bar.current ? "bg-accent" : "bg-ink"}`}
              />
            </span>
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
