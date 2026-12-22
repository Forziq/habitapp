import { dayMonth, instantParts } from "@/lib/dates";
import { formatPnl, minorPerUnit, type CurvePoint } from "@/lib/trading";

const LEFT = 40;
const TOP = 10;

/** A round step that gives two or three lines, in minor units. */
function stepFor(range: number): number {
  const rough = range / 2.5;
  const unit = 10 ** Math.floor(Math.log10(rough));
  return ([1, 2, 5, 10].find((n) => n * unit >= rough) ?? 10) * unit;
}

/** The running total, trade by trade. Hover a point for its trade; screen readers get the ends. */
export function NetCurve({ curve, currency, width, height, className = "" }: { curve: CurvePoint[]; currency: string; width: number; height: number; className?: string }) {
  const totals = [0, ...curve.map((point) => point.total)];
  const low = Math.min(...totals);
  const high = Math.max(...totals);
  const range = Math.max(high - low, minorPerUnit(currency) / 1000, 1);
  const bottom = height - 24;
  const x = (index: number) => LEFT + (index / (totals.length - 1)) * (width - LEFT - 8);
  const y = (total: number) => TOP + ((high - total) / range) * (bottom - TOP);
  const step = stepFor(range);
  const lines = Array.from({ length: 6 }, (_, i) => (Math.ceil(low / step) + i) * step).filter((value) => value <= high + 1);
  const path = totals.map((total, index) => `${index === 0 ? "M" : "L"}${x(index).toFixed(1)} ${y(total).toFixed(1)}`).join("");
  const day = (point: CurvePoint) => dayMonth(instantParts(new Date(point.at).toISOString()).date);
  const last = curve[curve.length - 1];
  return (
    <svg role="img" aria-label={`Running total over ${curve.length} trades from ${day(curve[0])} to ${day(last)}: from zero to ${formatPnl(last.total, currency)}, highest ${formatPnl(high, currency)}, lowest ${formatPnl(low, currency)}`} viewBox={`0 0 ${width} ${height}`} className={`block w-full ${className}`}>
      {lines.map((value) => (
        <g key={value}>
          <path d={`M${LEFT} ${y(value)}H${width}`} className="stroke-line" />
          <text x={0} y={y(value) + 4} className="mono fill-ink-2" fontSize={11}>{(value / minorPerUnit(currency)).toLocaleString("en-GB", { maximumFractionDigits: 6 })}</text>
        </g>
      ))}
      <text x={LEFT} y={height - 4} className="mono fill-ink-2" fontSize={11}>{day(curve[0])}</text>
      <text x={width} y={height - 4} textAnchor="end" className="mono fill-ink-2" fontSize={11}>{day(last)}</text>
      <path d={path} pathLength={1} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className="line-draw stroke-ink" />
      <circle cx={x(curve.length)} cy={y(last.total)} r={7} className="fill-surface" />
      <circle cx={x(curve.length)} cy={y(last.total)} r={4.5} className="fill-ink" />
      {curve.map((point, index) => (
        <circle key={index} cx={x(index + 1)} cy={y(point.total)} r={9} fill="transparent">
          <title>{`${day(point)}: ${formatPnl(point.net, currency)}, ${formatPnl(point.total, currency)} in all`}</title>
        </circle>
      ))}
    </svg>
  );
}
