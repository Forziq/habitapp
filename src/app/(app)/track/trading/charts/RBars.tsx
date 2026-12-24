import { dayMonth, instantParts } from "@/lib/dates";
import { rBars } from "@/lib/trade-charts";
import { formatR, shortR, type RResult } from "@/lib/trading";
import { AxisText } from "./marks";

const SHOWN = 20;

/** The latest trades as bars from zero, a full stop dashed at −1R, so a loss that ran past it stands out. Won is solid, lost is outlined. */
export function RBars({ results, without }: { results: RResult[]; /** Trades that had no stop. */ without: number }) {
  const shown = results.slice(-SHOWN);
  if (shown.length === 0) return <p className="px-5 text-sm text-ink-2">Trades with a stop show here.</p>;
  const { past } = rBars({ results: shown.map((one) => one.r), width: 362, height: 158 });
  return (
    <div className="flex flex-col gap-2">
      <Drawing shown={shown} width={362} height={158} className="desk:hidden" />
      <Drawing shown={shown} width={500} height={210} className="max-desk:hidden" />
      <p className="text-small px-5 text-ink-2 desk:pl-4 desk:pr-0">
        {past === 0 ? "No loss went past your stop." : <><span className="mono">{past}</span> of <span className="mono">{shown.length}</span> lost more than your stop.</>}
        {without > 0 && <> <span className="mono">{without}</span> without a stop {without === 1 ? "isn’t" : "aren’t"} shown.</>}
      </p>
    </div>
  );
}

function Drawing({ shown, width, height, className }: { shown: RResult[]; width: number; height: number; className: string }) {
  const { bars, zero, two, stop } = rBars({ results: shown.map((one) => one.r), width, height });
  const right = width - 14;
  return (
    <svg role="img" aria-label={`Every trade in R, latest on the right: ${shown.map((one) => shortR(one.r)).join(", ")}`} viewBox={`0 0 ${width} ${height}`} className={`block w-full ${className}`}>
      <path d={`M0 ${two}H${width}`} strokeOpacity={0.4} className="stroke-side" />
      <AxisText x={right} y={two - 5}>+2R</AxisText>
      <path d={`M0 ${zero}H${width}`} strokeOpacity={0.9} className="stroke-ink-3" />
      <AxisText x={right} y={zero - 5}>0</AxisText>
      <path d={`M0 ${stop}H${width}`} strokeOpacity={0.9} strokeDasharray="6 4" className="stroke-ink-2" />
      <AxisText x={right} y={stop - 5}>−1R</AxisText>
      {bars.map((bar, i) => (
        <g key={i}>
          <title>{`${dayMonth(instantParts(new Date(shown[i].at).toISOString()).date)}, ${shown[i].name}: ${formatR(bar.r)}`}</title>
          <rect x={bar.x} y={bar.y} width={bar.width} height={bar.height} rx={2} strokeWidth={bar.won ? 0 : 1.5} className={`bar-y ${bar.won ? "origin-bottom fill-ok" : bar.r < 0 ? "origin-top fill-danger-soft stroke-danger" : "fill-ink-3"}`} style={{ transformBox: "fill-box" }} />
          {bar.past && <AxisText x={bar.x + bar.width / 2} y={bar.y + bar.height + 12} anchor="middle" className="fill-danger">{`−${Math.abs(bar.r).toFixed(1)}`}</AxisText>}
        </g>
      ))}
    </svg>
  );
}
