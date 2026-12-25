"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { useCalm } from "@/components/Calm";
import { dayMonth, instantParts } from "@/lib/dates";
import { duration, EASE, motionLevel } from "@/lib/motion";
import { dayThread, threadOpening, tradeThread, type BeadKind } from "@/lib/trade-charts";
import { OUTCOME_WORDS, solFigure, type CurvePoint } from "@/lib/trading";
import type { TradeRow } from "@/server/services/trading";
import { AxisText, BeadKey, BeadShape } from "./marks";

const dayOf = (at: number) => dayMonth(instantParts(new Date(at).toISOString()).date);
const SOL = 1e9;

/** The net as a thread, a bead for each trade: bigger is more SOL in. Open trades hang off its end and are never counted. */
export function NetThread({ curve, open, bare }: { curve: CurvePoint[]; open: number; /** The shape without its amounts. */ bare?: boolean }) {
  const points = curve.map((point) => ({ ...point, total: point.total / SOL, net: point.net / SOL }));
  const phone = tradeThread({ points, open, width: 362, height: 172 });
  const desk = tradeThread({ points, open, width: 1094, height: 350 });
  const kinds = new Set<BeadKind>([...desk.beads.map((bead) => bead.kind), ...(open > 0 ? (["open"] as const) : [])]);
  return (
    <>
      <NetDrawing bare={bare} curve={curve} thread={phone} open={open} width={362} height={172} className="desk:hidden" />
      <NetDrawing bare={bare} curve={curve} thread={desk} open={open} width={1094} height={350} className="max-desk:hidden" />
      <div className="px-5 desk:-mt-7 desk:pb-3.5 desk:pl-0">
        <BeadKey kinds={kinds} each={phone.each} className="mt-2 desk:hidden" />
        <BeadKey kinds={kinds} each={desk.each} className="justify-center max-desk:hidden" />
      </div>
    </>
  );
}

function NetDrawing({ bare, curve, thread, open, width, height, className }: { bare?: boolean; curve: CurvePoint[]; thread: ReturnType<typeof tradeThread>; open: number; width: number; height: number; className: string }) {
  const svg = useRef<SVGSVGElement>(null);
  const known = useRef(curve.length);
  const last = curve[curve.length - 1];
  const { beads, tail } = thread;

  // The beads pop one by one each time the thread opens. A new trade joins the ones that are there.
  const shown = `${curve[0]?.at} ${last?.at} ${curve.length} ${open}`;
  const [opening, setOpening] = useState<string | null>(shown);
  if (opening !== null && opening !== shown) setOpening(null);
  const { step, pace } = threadOpening(thread);
  const turn = (i: number) => ({ "--i": i }) as CSSProperties;

  // A finished sync sends its trades along the thread: up to three one after the other, more all at once.
  useLayoutEffect(() => {
    const added = curve.length - known.current;
    known.current = curve.length;
    if (added <= 0 || !svg.current || getComputedStyle(svg.current).display === "none") return;
    const fresh = [...svg.current.querySelectorAll<SVGGElement>("[data-bead]")].slice(-Math.ceil(added / thread.each));
    const start = thread.beads[Math.max(0, thread.beads.length - fresh.length - 1)];
    fresh.forEach((bead, i) => {
      const own = thread.beads[thread.beads.length - fresh.length + i];
      const moves = motionLevel() !== "reduced";
      bead.animate(moves ? [{ opacity: 0, transform: `translate(${start.x - own.x}px, ${start.y - own.y}px)` }, { opacity: 1, offset: 0.17 }, { opacity: 1, transform: "none" }] : [{ opacity: 0 }, { opacity: 1 }], {
        duration: duration(moves ? "streak" : "fast"),
        delay: moves && fresh.length <= 3 ? i * 160 : 0,
        easing: EASE.soft,
        fill: "backwards",
      });
    });
  }, [curve.length, thread]);

  const label = [
    `Net over ${curve.length} trades, ${thread.each === 1 ? "each a bead" : `${thread.each} to a bead`}${bare ? "" : `, ending at ${solFigure(last?.total ?? 0)} SOL`}`,
    open > 0 && `${open} still open, not counted`,
  ].filter(Boolean).join(". ");
  return (
    <svg ref={svg} role="img" aria-label={label} viewBox={`0 0 ${width} ${height}`} data-opening={opening === null ? undefined : ""} style={{ "--step": `${step}ms`, "--beads": beads.length, "--pace": pace } as CSSProperties} className={`block w-full ${className}`}>
      {thread.ticks.map(({ value, y }) => (
        <g key={value}>
          <path d={`M0 ${y}H${width}`} strokeWidth={value === 0 ? 1.5 : 1} className="stroke-line" />
          {(!bare || value === 0) && <AxisText x={width - 14} y={y - 5}>{String(value).replace("-", "−")}</AxisText>}
        </g>
      ))}
      <path d={thread.path} pathLength={1} fill="none" strokeWidth={1.8} strokeOpacity={0.75} className="thread-draw stroke-side" />
      {tail && <path d={tail.path} fill="none" strokeWidth={1.6} strokeDasharray="2 3" style={turn(beads.length)} className="thread-tail stroke-side" />}
      {beads.map((bead, i) => {
        const [first, end] = [curve[bead.from], curve[bead.to]];
        return (
          <g key={i} data-bead style={turn(i + 1)} className="bead">
            <title>{bare ? (thread.each === 1 ? `${dayOf(first.at)}, ${first.name}` : `${bead.to - bead.from + 1} trades to ${dayOf(end.at)}`) : thread.each === 1 ? `${dayOf(first.at)}, ${first.name}: ${solFigure(first.net)}, ${solFigure(first.total)} in all` : `${bead.to - bead.from + 1} trades to ${dayOf(end.at)}: ${solFigure(end.total)} in all`}</title>
            <BeadShape {...bead} />
          </g>
        );
      })}
      {tail?.beads.map((bead, i) => <g key={bead.x} style={turn(beads.length + i + 1)} className="bead"><BeadShape {...bead} /></g>)}
      {tail && tail.more > 0 && <g style={turn(beads.length + tail.beads.length)} className="thread-tail"><AxisText x={tail.beads[tail.beads.length - 1].x + 4} y={tail.beads[0].y + 20}>+{tail.more}</AxisText></g>}
      {curve.length > 0 && <AxisText x={thread.start} y={height - 5} anchor="start">{dayOf(curve[0].at)}</AxisText>}
      {curve.length > 1 && <AxisText x={width - 54} y={height - 5}>{dayOf(last.at)}</AxisText>}
    </svg>
  );
}

/** One day's trades in a row, with how long each was held under it and dashed beads for the ones that are left. */
export function DayThreadChart({ trades, maxTrades, past }: { /** Oldest first. */ trades: TradeRow[]; maxTrades: number | null; /** The day is over: nothing is left. */ past?: boolean }) {
  const all = trades.map((trade) => ({ id: trade.id, name: trade.instrument ?? "Token", outcome: trade.outcome, open: trade.open, solIn: trade.onChain?.solIn ?? null, holdSeconds: trade.onChain?.holdSeconds ?? null }));
  const { hidden } = useCalm();
  const limit = past && maxTrades !== null && trades.length <= maxTrades ? null : maxTrades;
  const label = [
    `${past ? "The day" : "Today"}: ${trades.map((trade) => `${trade.instrument ?? "Token"} ${trade.open ? "still open" : trade.netMinor === null ? "no result" : hidden ? OUTCOME_WORDS[trade.outcome ?? "breakeven"] : solFigure(trade.netMinor)}`).join("; ") || "no trades"}`,
    limit === null ? null : trades.length > limit ? `${trades.length - limit} over the maximum of ${limit}` : `${limit - trades.length} left of ${limit}`,
  ].filter(Boolean).join(". ");
  return (
    <>
      <DayDrawing label={label} chart={dayThread({ trades: all, maxTrades: limit, width: 322 })} width={322} className="desk:hidden" />
      <DayDrawing label={label} chart={dayThread({ trades: all, maxTrades: limit, width: 700, names: true })} width={700} names className="max-desk:hidden" />
    </>
  );
}

function DayDrawing({ chart, label, width, names, className }: { chart: ReturnType<typeof dayThread>; label: string; width: number; names?: boolean; className: string }) {
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${width} ${chart.height}`} className={`block w-full ${className}`}>
      {chart.limit !== null && (
        <>
          <path d={`M${chart.limit.from} 0H${chart.limit.to - 8}Q${chart.limit.to} 0 ${chart.limit.to} 8V48Q${chart.limit.to} 56 ${chart.limit.to - 8} 56H${chart.limit.from}Z`} className="fill-warn-soft" />
          <path d={`M${chart.limit.from} 0V56`} strokeWidth={2} strokeDasharray="3 3" className="stroke-warn" />
        </>
      )}
      {chart.rest && <path d={chart.rest} fill="none" strokeWidth={1.2} strokeDasharray="2 4" className="stroke-ink-3" />}
      <path d={chart.path} fill="none" strokeWidth={2} className="stroke-side" />
      {chart.left.map((bead) => <circle key={bead.x} cx={bead.x} cy={bead.y} r={bead.r} fillOpacity={0.5} strokeWidth={1.2} strokeDasharray="3 2.5" className="fill-surface stroke-ink-2" />)}
      {chart.beads.map((bead) => (
        <g key={bead.id}>
          <title>{`${bead.name}, ${bead.held}`}</title>
          <BeadShape {...bead} stroke={1.8} />
          {!chart.crowded && names && <text x={bead.x} y={bead.heldY} textAnchor="middle" fontSize={11.5} fontWeight={500} className="fill-ink">{bead.name.length > 9 ? `${bead.name.slice(0, 8)}…` : bead.name}</text>}
          {!chart.crowded && <AxisText x={bead.x} y={bead.heldY + (names ? 14 : 0)} anchor="middle">{bead.held}</AxisText>}
        </g>
      ))}
    </svg>
  );
}
