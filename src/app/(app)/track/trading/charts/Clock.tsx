"use client";

import { useLayoutEffect, useRef } from "react";
import { useCalm } from "@/components/Calm";
import { instantParts } from "@/lib/dates";
import { duration, EASE, motionLevel } from "@/lib/motion";
import { clockChart, type ClockEvent, type ClockTrade } from "@/lib/trade-charts";
import { formatPnl, OUTCOME_WORDS, shortR } from "@/lib/trading";
import type { TradeRow } from "@/server/services/trading";
import { AxisText, ChartLabel, ImpactBars } from "./marks";

/** For a trade without a stop, so without an R. */
const amountOf = (trade: TradeRow, hidden: boolean) => (trade.netMinor === null ? "no P&L" : hidden ? OUTCOME_WORDS[trade.outcome ?? "breakeven"] : formatPnl(trade.netMinor, trade.currency));

/** locked: only when it was, all of them drawn alike. */
const clockTrade = (trade: TradeRow, hidden: boolean, locked: boolean): ClockTrade => ({
  id: trade.id,
  name: trade.instrument ?? "Trade",
  entry: trade.entryAt === null ? null : Date.parse(trade.entryAt),
  exit: trade.exitAt === null ? null : Date.parse(trade.exitAt),
  open: trade.open,
  r: locked ? null : trade.r,
  amount: locked ? "" : amountOf(trade, hidden),
  outcome: locked ? null : trade.outcome,
});

const time = (at: number) => instantParts(new Date(at).toISOString()).time;

/** The trade that was just logged. Its bar grows the first time the clock shows it. */
let logged: number | null = null;
export function growNext(tradeId: number): void {
  logged = tradeId;
}

type Props = {
  trades: TradeRow[];
  news: ClockEvent[];
  maxTrades: number | null;
  /** Null: a past day. */
  now: number | null;
};

/** A day's trades along its hours: up is won, down is lost, and each is as high as its R. Won is solid, lost is outlined. */
export function Clock(props: Props) {
  return (
    <>
      <Drawing {...props} width={362} height={188} className="desk:hidden" />
      <Drawing {...props} width={760} height={320} withResults className="max-desk:hidden" />
    </>
  );
}

function sentence({ trades, maxTrades, now }: Props, { hidden, locked }: { hidden: boolean; locked: boolean }, from: number, to: number, over: number): string {
  const each = trades
    .filter((trade) => trade.entryTime)
    .map((trade) => {
      const name = trade.instrument ?? "Trade";
      if (trade.open) return `${name} ${trade.entryTime} to now, still open, no result yet`;
      const result = trade.r === null ? `${amountOf(trade, hidden)}, no stop` : shortR(trade.r);
      return `${name} ${trade.entryTime}${trade.exitTime ? ` to ${trade.exitTime}` : ""}${locked ? "" : `, ${result}`}`;
    });
  const limit = maxTrades === null ? "No maximum set" : over > 0 ? `${over} over the maximum of ${maxTrades}` : now === null ? null : `${maxTrades - trades.length} left of ${maxTrades}`;
  return [`${now === null ? "The day" : "Today"} by the clock, ${time(from)} to ${time(to)}`, each.join("; ") || "No trades", limit].filter(Boolean).join(". ") + ".";
}

function Drawing({ trades, news, maxTrades, now, width, height, withResults, className }: Props & { width: number; height: number; withResults?: boolean; className: string }) {
  const svg = useRef<SVGSVGElement>(null);
  const { hidden, locked } = useCalm();
  // Oldest first: the ones past the maximum are the last ones taken.
  const chart = clockChart({ trades: trades.map((trade) => clockTrade(trade, hidden, locked)), news, maxTrades, now, width, height, withResults });
  const { zero, floor, bars, left } = chart;
  const right = width - 14;

  useLayoutEffect(() => {
    const id = logged;
    // A trade is drawn in two layers: its bar, then its name above every bar.
    const [bar, label] = id === null ? [] : (svg.current?.querySelectorAll<SVGGElement>(`[data-trade="${id}"]`) ?? []);
    if (!bar || !svg.current || getComputedStyle(svg.current).display === "none") return;
    logged = null;
    if (motionLevel() === "reduced") return;
    bar.querySelector("[data-bar]")?.animate([{ transform: "scaleY(0)" }, { transform: "none" }], { duration: duration("glide"), easing: EASE.calm });
    label?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: duration("base"), delay: 480, fill: "backwards" });
    if (motionLevel() === "full") svg.current.querySelector("[data-now]")?.animate([{ transform: "scale(1)" }, { transform: "scale(1.8)", offset: 0.4 }, { transform: "scale(1)" }], { duration: 1200, easing: EASE.soft });
  }, [trades]);

  return (
    <svg ref={svg} role="img" aria-label={sentence({ trades, news, maxTrades, now }, { hidden, locked }, chart.from, chart.to, chart.over)} viewBox={`0 0 ${width} ${height}`} className={`block w-full ${className}`}>
      {chart.now !== null && <rect width={chart.now} height={floor} className="fill-side" opacity={0.1} />}
      {chart.levels.filter(({ r }) => !locked || r === 0).map(({ r, y }) => (
        <g key={r}>
          {r === -1 ? <path d={`M0 ${y}H${width}`} strokeDasharray="6 4" className="stroke-ink-2" /> : <path d={`M0 ${y}H${width}`} className={r === 0 ? "stroke-ink-3" : "stroke-side"} strokeOpacity={r === 0 ? 0.7 : 0.45} />}
          {!locked && <AxisText x={right} y={y - 5}>{r === 0 ? "0" : `${r > 0 ? "+" : "−"}${Math.abs(r)}R`}</AxisText>}
        </g>
      ))}
      {left && (
        <g>
          <rect x={left.x} y={left.y} width={left.width} height={left.height} rx={4} strokeWidth={1.2} strokeDasharray="4 3" className="stroke-ink-2" style={{ fill: "color-mix(in srgb, var(--side) 14%, transparent)" }} />
          <text x={left.x + left.width / 2} y={left.y + left.height / 2 + 4.5} textAnchor="middle" fontSize={12} fontWeight={500} className="fill-ink">{left.count} left</text>
        </g>
      )}
      {bars.map((bar) => {
        const { x, y, width: size, height: tall } = bar;
        const solid = bar.won ? "fill-ink" : "fill-surface stroke-ink";
        return (
          <g key={bar.id} data-trade={bar.id}>
            {bar.over && <rect x={x - 6} y={y - 7} width={size + 12} height={tall + 14} rx={6} fill="none" strokeWidth={2} strokeDasharray="2 3" className="stroke-warn" />}
            <g data-bar style={{ transformOrigin: `0 ${zero}px` }}>
              {bar.shape === "bar" && (bar.won ? <rect x={x} y={y} width={size} height={tall} rx={3} className={solid} /> : <rect x={x + 0.9} y={y + 0.9} width={Math.max(1, size - 1.8)} height={Math.max(1, tall - 1.8)} rx={3} strokeWidth={1.8} className={solid} />)}
              {bar.shape === "diamond" && <path d={`M${x} ${zero}L${x + size / 2} ${y}L${x + size} ${zero}L${x + size / 2} ${y + tall}Z`} strokeWidth={bar.won ? 0 : 1.8} strokeLinejoin="round" className={solid} />}
              {/* Still open: it has no right edge. */}
              {bar.shape === "open" && <path d={`M${x + size} ${y}H${x + 3}Q${x} ${y} ${x} ${y + 3}V${y + tall - 3}Q${x} ${y + tall} ${x + 3} ${y + tall}H${x + size}`} strokeWidth={1.8} className="stroke-ink" style={{ fill: "color-mix(in srgb, var(--side) 30%, transparent)" }} />}
            </g>
          </g>
        );
      })}
      {/* After every bar, so no bar covers a name. */}
      {bars.map((bar) => <g key={bar.id} data-trade={bar.id}><ChartLabel x={bar.label.x} y={bar.label.y}>{bar.label.text}</ChartLabel></g>)}
      {chart.news.map((mark) => (
        <g key={`${mark.x} ${mark.title}`}>
          <title>{mark.title}</title>
          <ImpactBars impact={mark.impact} x={mark.x - 5.4} y={floor + 5} />
          {mark.label && <text x={mark.label.x} y={floor + 16} textAnchor={mark.label.anchor} fontSize={12} className="fill-ink-2">{mark.title}</text>}
        </g>
      ))}
      {chart.hours.map((hour) => <AxisText key={hour.text} x={hour.x} y={height - 5} anchor="middle">{hour.text}</AxisText>)}
      {chart.now !== null && (
        <>
          <path d={`M${chart.now} 0V${floor}`} strokeWidth={2} className="stroke-accent" />
          <circle data-now cx={chart.now} cy={floor + 1} r={5} strokeWidth={2} className="fill-ground stroke-accent" style={{ transformBox: "fill-box", transformOrigin: "center" }} />
        </>
      )}
    </svg>
  );
}
