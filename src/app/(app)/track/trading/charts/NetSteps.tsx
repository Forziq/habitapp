import { dayMonth, instantParts } from "@/lib/dates";
import { stepLine } from "@/lib/trade-charts";
import { formatPnl, minorPerUnit, type CurvePoint } from "@/lib/trading";
import { AxisText } from "./marks";

const dayOf = (at: number) => dayMonth(instantParts(new Date(at).toISOString()).date);

/** The net as steps: each trade moves the level. */
export function NetSteps({ curve, currency }: { curve: CurvePoint[]; currency: string }) {
  return (
    <>
      <Drawing curve={curve} currency={currency} width={362} height={108} className="desk:hidden" />
      <Drawing curve={curve} currency={currency} width={760} height={262} className="max-desk:hidden" />
    </>
  );
}

function Drawing({ curve, currency, width, height, className }: { curve: CurvePoint[]; currency: string; width: number; height: number; className: string }) {
  const unit = minorPerUnit(currency);
  const { path, end, ticks, start } = stepLine({ totals: curve.map((point) => point.total / unit), width, height });
  const last = curve[curve.length - 1];
  const money = (value: number) => `${value < 0 ? "−" : ""}${new Intl.NumberFormat("en-GB", { style: "currency", currency, currencyDisplay: "narrowSymbol", maximumFractionDigits: Number.isInteger(value) ? 0 : 2 }).format(Math.abs(value))}`;
  const step = (end.x - start) / curve.length;
  return (
    <svg role="img" aria-label={`Net over ${curve.length} ${curve.length === 1 ? "trade" : "trades"}, ending at ${formatPnl(last.total, currency)}`} viewBox={`0 0 ${width} ${height}`} className={`block w-full ${className}`}>
      {ticks.map(({ value, y }) => (
        <g key={value}>
          <path d={`M0 ${y}H${width}`} strokeOpacity={value === 0 ? 0.7 : 0.35} className="stroke-side" />
          <AxisText x={width - 14} y={y - 5}>{money(value)}</AxisText>
        </g>
      ))}
      <path d={path} pathLength={1} fill="none" strokeWidth={2} className="line-draw stroke-ink" />
      <path d={`M${end.x} ${end.y}h10`} strokeWidth={2} className="stroke-ink" />
      <rect x={end.x + 6} y={end.y - 4.5} width={9} height={9} rx={2} className="fill-ink" />
      {curve.map((point, i) => (
        <rect key={i} x={start + step * i} y={0} width={step} height={height - 22} fill="transparent"><title>{`${dayOf(point.at)}, ${point.name}: ${formatPnl(point.net, currency)}, ${formatPnl(point.total, currency)} in all`}</title></rect>
      ))}
      <AxisText x={start} y={height - 5} anchor="start">{dayOf(curve[0].at)}</AxisText>
      {curve.length > 1 && <AxisText x={end.x} y={height - 5}>{dayOf(last.at)}</AxisText>}
    </svg>
  );
}
