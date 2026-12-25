import { dayMonth, instantParts } from "@/lib/dates";
import { stepLine } from "@/lib/trade-charts";
import { formatPnl, minorPerUnit, shortR, type CurvePoint, type RResult } from "@/lib/trading";
import { AxisText } from "./marks";

const dayOf = (at: number) => dayMonth(instantParts(new Date(at).toISOString()).date);

type Step = { at: number; name: string; change: string; total: number; sum: string };
type Line = { steps: Step[]; /** On the axis. */ level: (value: number) => string; label: string };

const counted = (trades: number) => `${trades} ${trades === 1 ? "trade" : "trades"}`;

function inMoney(curve: CurvePoint[], currency: string): Line {
  const unit = minorPerUnit(currency);
  return {
    steps: curve.map(({ at, name, net, total }) => ({ at, name, change: formatPnl(net, currency), total: total / unit, sum: formatPnl(total, currency) })),
    level: (value) => `${value < 0 ? "−" : ""}${new Intl.NumberFormat("en-GB", { style: "currency", currency, currencyDisplay: "narrowSymbol", maximumFractionDigits: Number.isInteger(value) ? 0 : 2 }).format(Math.abs(value))}`,
    label: `Net over ${counted(curve.length)}, ending at ${formatPnl(curve[curve.length - 1].total, currency)}`,
  };
}

function inR(results: RResult[]): Line {
  let total = 0;
  const steps = results.map(({ at, name, r }) => ({ at, name, change: shortR(r), total: (total += r), sum: shortR(total) }));
  return { steps, level: (value) => `${value < 0 ? "−" : ""}${Math.abs(value)}R`, label: `R over ${counted(results.length)}, ending at ${shortR(total)}` };
}

/** The net as steps: each trade moves the level. results: in R instead, over the trades that had a stop. Without any there's no line. */
export function NetSteps({ curve, currency, results }: { curve: CurvePoint[]; currency: string; results?: RResult[] }) {
  if (results?.length === 0) return null;
  const line = results ? inR(results) : inMoney(curve, currency);
  return (
    <>
      <Drawing line={line} width={362} height={108} className="desk:hidden" />
      <Drawing line={line} width={760} height={262} className="max-desk:hidden" />
    </>
  );
}

function Drawing({ line: { steps, level, label }, width, height, className }: { line: Line; width: number; height: number; className: string }) {
  const { path, end, ticks, start } = stepLine({ totals: steps.map(({ total }) => total), width, height });
  const last = steps[steps.length - 1];
  const step = (end.x - start) / steps.length;
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${width} ${height}`} className={`block w-full ${className}`}>
      {ticks.map(({ value, y }) => (
        <g key={value}>
          <path d={`M0 ${y}H${width}`} strokeOpacity={value === 0 ? 0.7 : 0.35} className="stroke-side" />
          <AxisText x={width - 14} y={y - 5}>{level(value)}</AxisText>
        </g>
      ))}
      <path d={path} pathLength={1} fill="none" strokeWidth={2} className="line-draw stroke-ink" />
      <path d={`M${end.x} ${end.y}h10`} strokeWidth={2} className="stroke-ink" />
      <rect x={end.x + 6} y={end.y - 4.5} width={9} height={9} rx={2} className="fill-ink" />
      {steps.map((point, i) => (
        <rect key={i} x={start + step * i} y={0} width={step} height={height - 22} fill="transparent"><title>{`${dayOf(point.at)}, ${point.name}: ${point.change}, ${point.sum} in all`}</title></rect>
      ))}
      <AxisText x={start} y={height - 5} anchor="start">{dayOf(steps[0].at)}</AxisText>
      {steps.length > 1 && <AxisText x={end.x} y={height - 5}>{dayOf(last.at)}</AxisText>}
    </svg>
  );
}
