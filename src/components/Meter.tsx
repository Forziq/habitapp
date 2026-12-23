/** One thin bar: how much of something there is, with a mark for where it should be. The words stand beside it. */
export function Meter({ part, mark, label, className = "" }: {
  /** 0 to 1. */
  part: number;
  /** 0 to 1: a thin upright line. */
  mark?: number;
  label: string;
  className?: string;
}) {
  const width = (value: number) => `${Math.min(1, Math.max(0, value)) * 100}%`;
  return (
    <span role="img" aria-label={label} className={`relative block h-1.5 rounded-[3px] bg-track ${className}`}>
      <span className="absolute inset-y-0 left-0 rounded-[3px] bg-ink" style={{ width: width(part) }} />
      {mark !== undefined && <span className="absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-ink-3" style={{ left: width(mark) }} />}
    </span>
  );
}
