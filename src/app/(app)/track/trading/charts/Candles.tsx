import { instantParts } from "@/lib/dates";
import { candleChart, sizeWords, type CandleChart } from "@/lib/candles";
import type { TradeCandles } from "@/server/services/candles";
import type { TradeView } from "@/server/services/trading";
import { AxisText, BeadShape } from "./marks";

/** The market around the trade, with where it went in and out. Null when there's nothing to draw. */
export function candlesFor(trade: TradeView, market: TradeCandles | null): { phone: CandleChart; desk: CandleChart; minutes: number } | null {
  if (!market || !trade.direction || !trade.entryAt || !trade.exitAt || !trade.entryPrice) return null;
  const input = {
    ...market,
    entryAt: Date.parse(trade.entryAt),
    exitAt: Date.parse(trade.exitAt),
    direction: trade.direction,
    prices: { entry: trade.entryPrice, exit: trade.exitPrice, stop: trade.stopPrice ?? trade.plan?.stopPrice ?? null, target: trade.targetPrice ?? trade.plan?.targetPrice ?? null },
  };
  const phone = candleChart({ ...input, width: 362, height: 270, shown: { before: 24, after: 10 } });
  const desk = candleChart({ ...input, width: 700, height: 320, shown: { before: 60, after: 24 } });
  return phone && desk ? { phone, desk, minutes: market.minutes } : null;
}

export function Candles({ chart: { phone, desk, minutes }, trade }: { chart: NonNullable<ReturnType<typeof candlesFor>>; trade: TradeView }) {
  return (
    <>
      <Chart chart={phone} trade={trade} minutes={minutes} width={362} height={270} className="desk:hidden" />
      <Chart chart={desk} trade={trade} minutes={minutes} width={700} height={320} className="max-desk:hidden" />
    </>
  );
}

/** Rising candles are hollow and falling ones filled, so they need no colour. */
function Chart({ chart, trade, minutes, width, height, className }: { chart: CandleChart; trade: TradeView; minutes: number; width: number; height: number; className: string }) {
  const { candles, levels, entry, exit, times, right } = chart;
  const label = `${sizeWords(minutes)} candles around the trade. ${levels.map((level) => `${level.name} ${level.price}`).join(", ")}. In at ${trade.entryTime}, out at ${trade.exitTime}`;
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${width} ${height}`} className={`block w-full ${className}`}>
      {exit && <rect x={entry.x} y={0} width={Math.max(2, exit.x - entry.x)} height={height - 20} style={{ fill: "color-mix(in srgb, var(--side) 10%, transparent)" }} />}
      {levels.map((level) => (
        <path key={level.name} d={`M${entry.x} ${level.y}H${right + 4}`} strokeWidth={1.4} strokeDasharray={level.name === "Stop" ? "6 4" : level.name === "Target" ? "2 4" : undefined} className={level.name === "Stop" ? "stroke-ink-2" : "stroke-side"} />
      ))}
      {candles.map((candle) => (
        <g key={candle.x} strokeWidth={1}>
          <path d={`M${candle.x} ${candle.high}V${candle.top}M${candle.x} ${candle.top + candle.height}V${candle.low}`} className="stroke-ink-2" />
          <rect x={candle.x - chart.width / 2} y={candle.top} width={chart.width} height={candle.height} className={candle.up ? "fill-surface stroke-ink-2" : "fill-ink-2 stroke-ink-2"} />
        </g>
      ))}
      <path
        d={trade.direction === "short" ? `M${entry.x - 6} ${entry.y - 13}h12l-6 10z` : `M${entry.x - 6} ${entry.y + 13}h12l-6 -10z`}
        strokeWidth={3}
        strokeLinejoin="round"
        paintOrder="stroke"
        stroke="var(--ground)"
        className="fill-ink"
      />
      {exit && <BeadShape x={exit.x} y={exit.y} r={5.5} kind={exit.won === null ? "even" : exit.won ? "won" : "lost"} stroke={2} />}
      {levels.map((level) => (
        <text key={level.name} x={width - 6} y={level.labelY} textAnchor="end" fontSize={11} className="fill-ink-2">{level.name} <tspan className="mono fill-ink" fontWeight={500}>{level.price}</tspan></text>
      ))}
      {times.map(({ x, at }, i) => <AxisText key={x} x={i === 0 ? Math.max(2, x - 3) : x} y={height - 6} anchor={i === 0 ? "start" : "middle"}>{instantParts(new Date(at).toISOString()).time}</AxisText>)}
    </svg>
  );
}
