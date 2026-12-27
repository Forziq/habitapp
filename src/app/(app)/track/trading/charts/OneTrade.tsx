import { useCalm } from "@/components/Calm";
import { instantParts } from "@/lib/dates";
import { formatPips } from "@/lib/forex";
import { fillsThread, priceLevels, type LevelsChart } from "@/lib/trade-charts";
import { shortR } from "@/lib/trading";
import type { SolanaDetail } from "@/server/services/solana-positions";
import type { TradeView } from "@/server/services/trading";
import { AxisText, BeadShape, ChartLabel } from "./marks";

/** What was planned beside what came of it, on the same price levels. Profit is up, on a short too. Until the wrap-up it's only what was planned. */
export function PriceLevels({ trade }: { trade: TradeView }) {
  const { locked } = useCalm();
  const input = {
    direction: trade.direction,
    trade: { entry: trade.entryPrice, stop: trade.stopPrice, target: trade.targetPrice },
    plan: trade.plan && { entry: trade.plan.entryPrice, stop: trade.plan.stopPrice, target: trade.plan.targetPrice },
    exit: locked ? null : trade.exitPrice,
  };
  const phone = priceLevels({ ...input, height: 220 });
  const desk = priceLevels({ ...input, height: 270 });
  if (!phone || !desk) return null;
  const result = locked ? null : trade.pips?.result != null ? formatPips(trade.pips.result) : trade.r !== null ? shortR(trade.r) : null;
  return (
    <>
      <Levels chart={phone} result={result} inR={!locked} width={362} height={220} className="desk:hidden" />
      <Levels chart={desk} result={result} inR={!locked} width={700} height={270} className="max-desk:hidden" />
    </>
  );
}

function Levels({ chart: { lines, planned, real }, result, inR, width, height, className }: { chart: LevelsChart; result: string | null; /** The plan's reward and stop in R, too. */ inR: boolean; width: number; height: number; className: string }) {
  const column = width > 500 ? 140 : 72;
  const [first, second] = width > 500 ? [70, 250] : [36, 130];
  const right = width - 14;
  const words = lines.map((line) => `${line.name} ${line.price}`).join(", ");
  return (
    <svg role="img" aria-label={`${words}${inR && planned?.rr ? `. Planned ${planned.rr}R` : ""}${result ? `, came to ${result}` : ""}`} viewBox={`0 0 ${width} ${height}`} className={`block w-full ${className}`}>
      {planned && (
        <g strokeWidth={1.2} strokeDasharray="4 3" className="stroke-ink-2">
          {planned.target !== null && <rect x={first} y={Math.min(planned.target, planned.entry)} width={column} height={Math.abs(planned.entry - planned.target)} style={{ fill: "color-mix(in srgb, var(--side) 16%, transparent)" }} />}
          {planned.stop !== null && <rect x={first} y={Math.min(planned.stop, planned.entry)} width={column} height={Math.abs(planned.stop - planned.entry)} className="fill-surface" fillOpacity={0.6} />}
        </g>
      )}
      {lines.map((line) => (
        <g key={line.name}>
          <path d={`M0 ${line.y}H${width}`} strokeDasharray={line.name === "Stop" ? "6 4" : undefined} strokeOpacity={line.name === "Stop" ? 1 : 0.6} className={line.name === "Stop" ? "stroke-ink-2" : "stroke-side"} />
          <text x={right} y={line.labelY} textAnchor="end" fontSize={12} paintOrder="stroke" stroke="var(--ground)" strokeOpacity={0.7} strokeWidth={3} className="fill-ink-2">{line.name} <tspan className="mono fill-ink" fontWeight={500}>{line.price}</tspan></text>
        </g>
      ))}
      {real && (real.won ? <rect x={second} y={real.top} width={column} height={Math.max(3, real.bottom - real.top)} rx={3} className="fill-ink" /> : <rect x={second} y={real.top} width={column} height={Math.max(3, real.bottom - real.top)} rx={3} strokeWidth={1.8} className="fill-surface stroke-ink" />)}
      {real && result && <ChartLabel x={second + column / 2} y={real.won ? real.top - 8 : real.bottom + 17}>{result}</ChartLabel>}
      {planned && planned.target !== null && (
        <>
          <ChartLabel x={first + column / 2} y={(planned.target + planned.entry) / 2}>Planned</ChartLabel>
          {inR && planned.rr !== null && <AxisText x={first + column / 2} y={(planned.target + planned.entry) / 2 + 15} anchor="middle">{planned.rr}R</AxisText>}
        </>
      )}
      {planned && planned.target === null && planned.stop !== null && <ChartLabel x={first + column / 2} y={planned.entry - 8}>Planned</ChartLabel>}
      {inR && planned && planned.stop !== null && Math.abs(planned.stop - planned.entry) > 18 && <AxisText x={first + column / 2} y={(planned.stop + planned.entry) / 2 + 4} anchor="middle">−1R</AxisText>}
    </svg>
  );
}

/** "0 s", "1 m 5 s", "3 h 10 m": how long after the first buy. */
export function after(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return seconds % 60 ? `${minutes} m ${seconds % 60} s` : `${minutes} m`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} h ${minutes % 60} m` : `${Math.floor(hours / 24)} days`;
}

/** SOL in hangs below the thread, SOL out stands on it, each at its time. */
export function FillsChart({ solana }: { solana: SolanaDetail }) {
  if (solana.fills.length === 0) return null;
  return (
    <>
      <Fills solana={solana} width={362} height={210} className="desk:hidden" />
      <Fills solana={solana} width={700} height={236} className="max-desk:hidden" />
    </>
  );
}

function Fills({ solana, width, height, className }: { solana: SolanaDetail; width: number; height: number; className: string }) {
  const open = solana.status === "open";
  const start = Date.parse(solana.fills[0].at);
  const chart = fillsThread({ fills: solana.fills.map((fill) => ({ at: Date.parse(fill.at), kind: fill.kind, sol: fill.sol === null ? null : Number(fill.sol) })), open, width, height });
  const { line } = chart;
  const when = (at: number) => (open ? instantParts(new Date(at).toISOString()).time : after(at - start));
  const told = solana.fills.map((fill) => `${fill.kind === "buy" ? "bought for" : fill.kind === "sell" ? "sold for" : fill.kind}${fill.sol ? ` ${Number(fill.sol).toFixed(3)} SOL` : ""} at ${instantParts(fill.at).time}`).join(", ");
  return (
    <svg role="img" aria-label={`${told}${open ? ", still open" : ""}`} viewBox={`0 0 ${width} ${height}`} className={`block w-full ${className}`}>
      <path d={`M0 ${line}H${width}`} className="stroke-line" />
      <path d={`M${chart.marks[0].x} ${line}H${chart.end}`} strokeWidth={2} className="stroke-side" />
      {chart.now !== null && (
        <>
          <path d={`M${chart.end} ${line}H${chart.now}`} strokeWidth={1.6} strokeDasharray="2 4" className="stroke-side" />
          <BeadShape x={chart.now} y={line} r={9} kind="open" stroke={1.8} />
          <text x={chart.now} y={line + 26} textAnchor="middle" fontSize={12} className="fill-ink-2">now</text>
        </>
      )}
      {chart.marks.map((mark, i) => {
        const up = mark.y < line;
        return (
          <g key={i}>
            <title>{`${mark.kind}${mark.sol === null ? "" : ` ${mark.sol} SOL`}, ${when(mark.at)}`}</title>
            <path d={`M${mark.x} ${line}V${mark.y}`} strokeWidth={1.8} className="stroke-ink" />
            <BeadShape x={mark.x} y={mark.y} r={mark.r} kind={up ? "won" : "lost"} stroke={1.8} />
            {mark.words && (
              <>
                <AxisText x={mark.x} y={up ? line + 16 : line - 8} anchor="middle">{when(mark.at)}</AxisText>
                {mark.sol !== null && (up ? <Amount x={mark.x} y={mark.y - mark.r - 7} anchor="middle" sol={mark.sol} word="out" /> : <Amount x={mark.x + mark.r + 6} y={mark.y + 4} anchor="start" sol={mark.sol} word="in" />)}
              </>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function Amount({ x, y, anchor, sol, word }: { x: number; y: number; anchor: "start" | "middle"; sol: number; word: string }) {
  return <text x={x} y={y} textAnchor={anchor} fontSize={12} className="fill-ink-2"><tspan className="mono fill-ink" fontWeight={500}>{sol.toFixed(3)}</tspan> {word}</text>;
}
