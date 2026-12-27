import { Badge } from "@/components/Badge";
import { useCalm } from "@/components/Calm";
import { ListRow } from "@/components/ListGroup";
import { fullDate, shortDate, weekdayName } from "@/lib/dates";
import { formatPips } from "@/lib/forex";
import type { HeldNews } from "@/lib/news";
import type { BeadKind } from "@/lib/trade-charts";
import { formatSol, KIND_LABELS, PLAN_STATUS_LABELS, shortR, solFigure, tradeName, type PlanStatus } from "@/lib/trading";
import { isPlannedLoss } from "@/lib/trading-calm";
import type { PlanRow } from "@/server/services/trade-plans";
import type { TradeRow } from "@/server/services/trading";
import { HoldDial, ImpactMark, LevelTile, StillInDial } from "./charts/marks";
import { Pnl, toneOf } from "./shared";

function Name({ item, fallback }: { item: TradeRow | PlanRow; fallback: string }) {
  if (!item.instrument) return tradeName(item, fallback);
  if (item.source === "solana") return item.instrument;
  return <>{item.instrument} <span className="font-normal text-ink-2">{item.direction}</span></>;
}

/** "Friday 18", or the whole date for another year's, such as a backtest's. */
export function dayTitle(day: string, today: string): string {
  if (day === today) return `${weekdayName(day)} ${Number(day.slice(8))}, today`;
  if (day.slice(0, 7) === today.slice(0, 7)) return `${weekdayName(day)} ${Number(day.slice(8))}`;
  return day.slice(0, 4) === today.slice(0, 4) ? shortDate(day) : fullDate(day);
}

/** Why its practice account leaves a trade out. */
export const NOT_COUNTED: Record<NonNullable<TradeRow["notCounted"]>, string> = { paused: "account paused", ended: "after the end", passed: "after the pass" };

const PLAN_TONES: Record<PlanStatus, "dashed" | "warn" | "good" | "neutral"> = { watching: "dashed", order_placed: "warn", filled: "good", not_filled: "neutral", skipped: "neutral" };

export function PlanBadge({ status }: { status: PlanStatus }) {
  return <Badge tone={PLAN_TONES[status]}>{PLAN_STATUS_LABELS[status]}</Badge>;
}

/** "42 s", "20 min", "3 h 10 min", "4 days". */
export function lasting(seconds: number | null): string {
  if (seconds === null) return "–";
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  return `${Math.floor(hours / 24)} days`;
}

export const KIND_OF_OUTCOME = { win: "won", loss: "lost", breakeven: "even" } as const satisfies Record<NonNullable<TradeRow["outcome"]>, BeadKind>;

/** The strongest news a trade was held through, and how many more. */
export function HeldThrough({ news, className = "" }: { news: HeldNews[]; className?: string }) {
  if (news.length === 0) return null;
  const main = news.find((one) => one.impact === "high") ?? news[0];
  return (
    <span className={`side-tint inline-flex min-h-6 max-w-full items-center gap-1.5 rounded-[7px] py-0.5 pl-1.5 pr-2 text-xs text-ink ${className}`}>
      <ImpactMark impact={main.impact} />
      <span className="min-w-0 wrap-anywhere">Held through news: {main.title}, <span className="mono">{main.time}</span>{news.length > 1 && ` and ${news.length - 1} more`}</span>
    </span>
  );
}

/** showDay: for a list that isn't grouped by day already. hideKind: the page is about one kind. */
export function TradeListRow({ trade, showDay, hideKind, hideSetup, onClick }: { trade: TradeRow; showDay?: boolean; hideKind?: boolean; /** The page is about one setup. */ hideSetup?: boolean; onClick?: () => void }) {
  const { onChain } = trade;
  const { calm, hidden, locked } = useCalm();
  const planned = calm.plannedLoss && isPlannedLoss(trade);
  const result = locked ? null : onChain ? (onChain.roi === null ? null : `${onChain.roi > 0 ? "+" : onChain.roi < 0 ? "−" : ""}${Math.abs(onChain.roi * 100).toFixed(0)}%`) : [trade.pips !== null && formatPips(trade.pips), trade.r !== null && !hidden && shortR(trade.r)].filter(Boolean).join(" · ");
  const badges = (!hideKind && trade.kind !== "live") || trade.missing.length > 0 || trade.notCounted !== null || planned;
  return (
    <ListRow
      {...(onClick ? { onClick } : { href: `/track/trading/${trade.id}`, chevron: false })}
      leading={onChain ? trade.open ? <StillInDial part={onChain.solIn > 0 ? onChain.stillIn / onChain.solIn : 0} /> : <HoldDial holdSeconds={onChain.holdSeconds} solIn={onChain.solIn} kind={trade.outcome ? KIND_OF_OUTCOME[trade.outcome] : "even"} /> : <LevelTile direction={trade.direction} />}
      title={<Name item={trade} fallback="Trade" />}
      subtitle={
        <>
          {onChain ? (
            <>{showDay && `${shortDate(trade.day)} · `}{trade.open ? "still open" : <>held <span className="mono">{lasting(onChain.holdSeconds)}</span></>} · <span className="mono">{onChain.solIn.toFixed(2)}</span> in{trade.setup && !hideSetup && ` · ${trade.setup}`}</>
          ) : (
            <>{showDay && `${shortDate(trade.day)} · `}{trade.entryTime && <><span className="mono">{trade.entryTime}</span>{!hideSetup && " · "}</>}{!hideSetup && (trade.setup ?? "No setup yet")}</>
          )}
          {badges && (
            <span className="mt-1 flex flex-wrap gap-1.5">
              {!hideKind && trade.kind !== "live" && <Badge tone="dashed">{KIND_LABELS[trade.kind]}</Badge>}
              {planned && <Badge>Planned loss</Badge>}
              {trade.missing.length > 0 && <Badge tone="warn">Needs details</Badge>}
              {trade.notCounted && <Badge tone="dashed">Not counted, {NOT_COUNTED[trade.notCounted]}</Badge>}
            </span>
          )}
        </>
      }
      footer={trade.heldNews.length > 0 && <HeldThrough news={trade.heldNews} />}
      after={
        <span className="shrink-0 self-start pt-0.5 text-right">
          {onChain && trade.netMinor !== null && !hidden ? (
            <span className={`mono block font-medium ${planned ? "text-ink-2" : toneOf(trade.netMinor)}`}>{solFigure(trade.netMinor)}<span className="sr-only"> SOL</span></span>
          ) : onChain && trade.netMinor === null ? (
            <span className="mono block font-medium">{formatSol(onChain.stillIn).replace(" SOL", " in")}</span>
          ) : (
            <Pnl minor={trade.netMinor} currency={trade.currency} r={trade.r} open={trade.open && trade.missing.length === 0} className={`block ${planned ? "text-ink-2!" : ""}`} />
          )}
          {result && <span className="mono block text-xs leading-5 text-ink-2">{result}</span>}
        </span>
      }
    />
  );
}

export function PlanListRow({ plan }: { plan: PlanRow }) {
  return (
    <ListRow
      href={`/track/trading/plan/${plan.id}`}
      chevron={false}
      leading={<LevelTile direction={plan.direction} plan />}
      title={<Name item={plan} fallback="Planned trade" />}
      subtitle={[plan.kind !== "live" && KIND_LABELS[plan.kind], plan.reason ?? plan.setup?.name ?? "Plan", plan.entryPrice && `entry ${plan.entryPrice}`].filter(Boolean).join(" · ")}
      after={<PlanBadge status={plan.status} />}
    />
  );
}
