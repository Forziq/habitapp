import { Badge } from "@/components/Badge";
import { ListRow } from "@/components/ListGroup";
import { fullDate, shortDate, weekdayName } from "@/lib/dates";
import { formatPips } from "@/lib/forex";
import { KIND_LABELS, PLAN_STATUS_LABELS, formatR, tradeName, type PlanStatus } from "@/lib/trading";
import type { PlanRow } from "@/server/services/trade-plans";
import type { TradeRow } from "@/server/services/trading";
import { DirectionTile, Pnl } from "./shared";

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

const PLAN_TONES: Record<PlanStatus, "dashed" | "warn" | "good" | "neutral"> = { watching: "dashed", order_placed: "warn", filled: "good", not_filled: "neutral", skipped: "neutral" };

export function PlanBadge({ status }: { status: PlanStatus }) {
  return <Badge tone={PLAN_TONES[status]}>{PLAN_STATUS_LABELS[status]}</Badge>;
}

/** showDay: for a list that isn't grouped by day already. */
export function TradeListRow({ trade, showDay, onClick }: { trade: TradeRow; showDay?: boolean; onClick?: () => void }) {
  const result = [trade.pips !== null && formatPips(trade.pips), trade.r !== null && formatR(trade.r)].filter(Boolean).join(" · ");
  return (
    <ListRow
      {...(onClick ? { onClick } : { href: `/track/trading/${trade.id}`, chevron: false })}
      leading={<DirectionTile direction={trade.direction} />}
      title={<Name item={trade} fallback="Trade" />}
      subtitle={
        <>
          {[showDay && shortDate(trade.day), trade.entryTime, trade.setup ?? "No setup yet"].filter(Boolean).join(" · ")}
          {(trade.kind !== "live" || trade.missing.length > 0 || trade.reviewed) && (
            <span className="mt-1 flex flex-wrap gap-1.5">
              {trade.kind !== "live" && <Badge tone="dashed">{KIND_LABELS[trade.kind]}</Badge>}
              {trade.missing.length > 0 && <Badge tone="warn">Needs details</Badge>}
              {trade.reviewed && <Badge tone="good">Reviewed</Badge>}
            </span>
          )}
        </>
      }
      after={
        <span className="shrink-0 text-right">
          <Pnl minor={trade.netMinor} currency={trade.currency} open={trade.open && trade.missing.length === 0} className="block" />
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
      leading={<DirectionTile direction={plan.direction} plan />}
      title={<Name item={plan} fallback="Planned trade" />}
      subtitle={
        <>
          {[plan.kind !== "live" && KIND_LABELS[plan.kind], plan.reason ?? plan.setup?.name ?? "Plan", plan.entryPrice && `entry ${plan.entryPrice}`].filter(Boolean).join(" · ")}
          {plan.reviewed && <span className="mt-1 block"><Badge tone="good">Reviewed</Badge></span>}
        </>
      }
      after={<PlanBadge status={plan.status} />}
    />
  );
}
