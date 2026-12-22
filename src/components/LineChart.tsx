type Point = [x: number, y: number];
type Line = {
  points: Point[];
  /** The one it's compared with: thin and dashed. */
  dashed?: boolean;
  /** Its name, beside its last point. */
  name?: string;
  /** What each point after the first says on hover. */
  tips?: string[];
};

const LEFT = 40;
const TOP = 18;
const AXIS = 24;

/** A round step that gives two or three lines. */
function stepFor(range: number): number {
  const rough = range / 2.5;
  const unit = 10 ** Math.floor(Math.log10(rough));
  return ([1, 2, 5, 10].find((n) => n * unit >= rough) ?? 10) * unit;
}

/** A total over time in ink, with another one to compare it with if there is one. `label` says what it shows, for screen readers. */
export function LineChart({ lines, label, from, to, format, width, height, className = "" }: {
  lines: Line[];
  label: string;
  /** Under its two ends. */
  from: string;
  to: string;
  /** A figure on the left. */
  format: (value: number) => string;
  width: number;
  height: number;
  className?: string;
}) {
  const points = lines.flatMap((line) => line.points);
  const low = Math.min(0, ...points.map(([, y]) => y));
  const high = Math.max(0, ...points.map(([, y]) => y));
  const range = high - low || 1;
  const furthest = Math.max(1, ...points.map(([x]) => x));
  const bottom = height - AXIS;
  const across = (x: number) => LEFT + (x / furthest) * (width - LEFT - 8);
  const down = (y: number) => TOP + ((high - y) / range) * (bottom - TOP);
  const step = stepFor(range);
  const grid = Array.from({ length: 6 }, (_, i) => (Math.ceil(low / step) + i) * step).filter((value) => value <= high);
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${width} ${height}`} className={`block w-full overflow-visible ${className}`}>
      {grid.map((value) => (
        <g key={value}>
          <path d={`M${LEFT} ${down(value)}H${width}`} className="stroke-line" />
          <text x={0} y={down(value) + 4} className="mono fill-ink-2" fontSize={11}>{format(value)}</text>
        </g>
      ))}
      <text x={LEFT} y={height - 4} className="mono fill-ink-2" fontSize={11}>{from}</text>
      <text x={width} y={height - 4} textAnchor="end" className="mono fill-ink-2" fontSize={11}>{to}</text>
      {lines.map(({ points: own, dashed, name, tips }, index) => {
        const [endX, endY] = own[own.length - 1];
        const path = own.map(([x, y], i) => `${i === 0 ? "M" : "L"}${across(x).toFixed(1)} ${down(y).toFixed(1)}`).join("");
        // Away from the line it's compared with: above it while it's ahead, else under it.
        const other = lines.find((line) => line.dashed)?.points;
        const ahead = !!other && endY >= other[Math.min(own.length, other.length) - 1][1];
        const nameY = dashed ? down(endY) - 8 : ahead ? down(endY) - 12 : down(endY) + 22;
        return (
          <g key={index}>
            {dashed ? (
              <path d={path} fill="none" strokeWidth={1.5} strokeDasharray="4 4" strokeLinejoin="round" className="stroke-ink-3" />
            ) : (
              <>
                <path d={path} pathLength={1} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className="line-draw stroke-ink" />
                <circle cx={across(endX)} cy={down(endY)} r={7} className="fill-surface" />
                <circle cx={across(endX)} cy={down(endY)} r={4.5} className="fill-ink" />
              </>
            )}
            {name && <text x={Math.min(across(endX), width - 32)} y={Math.min(nameY, bottom - 4)} textAnchor={dashed || ahead ? "end" : "middle"} dx={dashed ? 32 : 0} className="mono fill-ink-2" fontSize={11}>{name}</text>}
            {tips?.map((tip, i) => (
              <circle key={i} cx={across(own[i + 1][0])} cy={down(own[i + 1][1])} r={9} fill="transparent"><title>{tip}</title></circle>
            ))}
          </g>
        );
      })}
    </svg>
  );
}
