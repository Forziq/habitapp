import type { ReactNode } from "react";
import type { NewsImpact } from "@/lib/news";
import type { Bead, BeadKind } from "@/lib/trade-charts";

const FILLED: Record<Exclude<NewsImpact, "holiday">, { bars: number; colour: string }> = {
  high: { bars: 3, colour: "fill-danger" },
  medium: { bars: 2, colour: "fill-warn" },
  low: { bars: 1, colour: "fill-ink-2" },
};

/** How much an event tends to move the market, as one to three bars in a 12 × 12 square, so it doesn't rest on the colour. */
export function ImpactBars({ impact, x = 0, y = 0 }: { impact: Exclude<NewsImpact, "holiday">; x?: number; y?: number }) {
  const { bars, colour } = FILLED[impact];
  return (
    <g transform={`translate(${x} ${y})`}>
      {[0, 1, 2].map((bar) => <rect key={bar} x={bar * 4} y={8 - bar * 3} width={2.8} height={4 + bar * 3} rx={1} className={bar < bars ? colour : "fill-track"} />)}
    </g>
  );
}

export function ImpactMark({ impact, className = "size-3.5" }: { impact: Exclude<NewsImpact, "holiday">; className?: string }) {
  return <svg viewBox="0 0 11 12" aria-hidden className={`shrink-0 ${className}`}><ImpactBars impact={impact} /></svg>;
}

/** Words on a chart, with a soft edge so a line behind them doesn't run through. */
export function ChartLabel({ x, y, anchor = "middle", children, className = "" }: { x: number; y: number; anchor?: "start" | "middle" | "end"; children: ReactNode; className?: string }) {
  return (
    <text x={x} y={y} textAnchor={anchor} fontSize={12.5} fontWeight={500} paintOrder="stroke" strokeWidth={4} strokeLinejoin="round" stroke="var(--ground)" strokeOpacity={0.8} className={`fill-ink ${className}`}>
      {children}
    </text>
  );
}

/** A small figure beside a line or under a tick. */
export function AxisText({ x, y, anchor = "end", className = "fill-ink-2", children }: { x: number; y: number; anchor?: "start" | "middle" | "end"; className?: string; children: ReactNode }) {
  return <text x={x} y={y} textAnchor={anchor} fontSize={11} className={`mono ${className}`}>{children}</text>;
}

/** Won is solid, lost is hollow, broke even is hollow with a bar, still open is a broken ring with a dot. stroke: its outline. */
export function BeadShape({ x, y, r, kind, stroke = 1.3 }: Pick<Bead, "x" | "y" | "r" | "kind"> & { stroke?: number }) {
  if (kind === "won") return <circle cx={x} cy={y} r={r} className="fill-ink" />;
  if (kind === "open") {
    const dash = (2 * Math.PI * r) / 4;
    return (
      <>
        <circle cx={x} cy={y} r={r} strokeWidth={stroke} strokeDasharray={`${(dash * 0.67).toFixed(2)} ${(dash * 0.33).toFixed(2)}`} className="fill-ground stroke-ink" />
        <circle cx={x} cy={y} r={r * 0.32} className="fill-ink" />
      </>
    );
  }
  return (
    <>
      <circle cx={x} cy={y} r={r} strokeWidth={stroke} className="fill-surface stroke-ink" />
      {kind === "even" && <path d={`M${x - r} ${y}h${r * 2}`} strokeWidth={stroke * 1.25} className="stroke-ink" />}
    </>
  );
}

const KIND_WORDS: Record<BeadKind, string> = { won: "won", lost: "lost", even: "even", open: "open" };

/** What the beads mean, only those that are there. */
export function BeadKey({ kinds, each = 1, className = "" }: { kinds: Set<BeadKind>; each?: number; className?: string }) {
  return (
    <p className={`flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink-2 ${className}`}>
      {(Object.keys(KIND_WORDS) as BeadKind[]).filter((kind) => kinds.has(kind)).map((kind) => (
        <span key={kind} className="inline-flex items-center gap-1.5">
          <svg viewBox="0 0 13 13" aria-hidden className="size-[13px]"><BeadShape x={6.5} y={6.5} r={4.9} kind={kind} stroke={1.5} /></svg>
          {KIND_WORDS[kind]}
        </span>
      ))}
      {each > 1 && <span>each bead is <span className="mono">{each}</span> trades</span>}
    </p>
  );
}

/** Which way a trade went from its level, in a square tile. A plan has a dashed one, so it never looks like a trade. */
export function LevelTile({ direction, plan }: { direction: "long" | "short" | null; plan?: boolean }) {
  const [level, target] = direction === "short" ? [11, 29] : [29, 11];
  return (
    <svg viewBox="0 0 40 40" role="img" aria-label={`${plan ? "Planned " : ""}${direction ?? "Direction not known"}`} className="block size-10 shrink-0">
      <rect x={0.75} y={0.75} width={38.5} height={38.5} rx={10} strokeWidth={1.5} strokeDasharray={plan ? "4 3" : undefined} className={plan ? "stroke-ink-3" : ""} style={{ fill: "color-mix(in srgb, var(--side, var(--ink-3)) 14%, transparent)" }} />
      <path d={`M9 ${level}H31`} strokeWidth={2.2} strokeLinecap="round" className="stroke-ink" />
      <path d={`M9 ${target}H31`} strokeWidth={1.5} strokeLinecap="round" strokeDasharray="1.5 4" className="stroke-ink-3" />
      {direction && <path d={direction === "short" ? "M20 15V26M15.5 22L20 26.5L24.5 22" : "M20 25V14M15.5 18L20 13.5L24.5 18"} fill="none" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className="stroke-ink" />}
    </svg>
  );
}

const TURN = 2 * Math.PI * 15;

/** A Solana trade in a round dial: the arc is how long it was held, the bead how much SOL went in. */
export function HoldDial({ holdSeconds, solIn, kind }: { holdSeconds: number | null; solIn: number | null; kind: BeadKind }) {
  // From seconds to a day on one dial, so 40 seconds and 4 hours both show.
  const part = holdSeconds === null ? 0 : Math.min(1, Math.max(0.06, Math.log10(1 + holdSeconds) / Math.log10(86_400)));
  const r = solIn === null ? 4.5 : Number(Math.min(8, 3.4 + Math.sqrt(solIn) * 6.4).toFixed(1));
  return (
    <svg viewBox="0 0 40 40" aria-hidden className="block size-10 shrink-0">
      <circle cx={20} cy={20} r={19.5} style={{ fill: "color-mix(in srgb, var(--side, var(--ink-3)) 14%, transparent)" }} />
      <circle cx={20} cy={20} r={15} fill="none" strokeWidth={2.4} className="stroke-side" strokeOpacity={0.22} />
      {kind !== "open" && <circle cx={20} cy={20} r={15} fill="none" strokeWidth={2.4} strokeLinecap="round" strokeDasharray={`${(TURN * part).toFixed(1)} ${TURN.toFixed(1)}`} transform="rotate(-90 20 20)" className="stroke-side" />}
      <BeadShape x={20} y={20} r={r} kind={kind} stroke={1.8} />
    </svg>
  );
}

/** An open trade: the ring is the part of the SOL that is still in. */
export function StillInDial({ part }: { part: number }) {
  return (
    <svg viewBox="0 0 40 40" aria-hidden className="block size-10 shrink-0">
      <circle cx={20} cy={20} r={19.5} style={{ fill: "color-mix(in srgb, var(--side, var(--ink-3)) 14%, transparent)" }} />
      <circle cx={20} cy={20} r={15} fill="none" strokeWidth={1.5} strokeDasharray="2 4" className="stroke-ink-3" />
      <circle cx={20} cy={20} r={15} fill="none" strokeWidth={4} strokeDasharray={`${(TURN * Math.min(1, Math.max(0, part))).toFixed(1)} ${TURN.toFixed(1)}`} transform="rotate(-90 20 20)" className="stroke-ink" />
    </svg>
  );
}
