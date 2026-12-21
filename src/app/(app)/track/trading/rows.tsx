import { Badge } from "@/components/Badge";
import { ListRow } from "@/components/ListGroup";
import { fullDate, shortDate } from "@/lib/dates";
import { formatPips } from "@/lib/forex";
import { KIND_LABELS, PLAN_STATUS_LABELS, tradeName } from "@/lib/trading";
import type { PlanRow } from "@/server/services/trade-plans";
import type { TradeRow } from "@/server/services/trading";
import { Pnl, RValue } from "./shared";

function Name({ item, fallback }: { item: TradeRow | PlanRow; fallback: string }) {
  if (!item.instrument) return <span className="font-medium">{tradeName(item, fallback)}</span>;
  return <span className="font-medium">{item.instrument} <span className="font-normal text-ink-2">{item.direction}</span></span>;
}

/** "Mon 21 Dec", with the year for a date in another one, such as a backtest's. */
export function dayTitle(day: string, today: string): string {
  if (day === today) return "Today";
  return day.slice(0, 4) === today.slice(0, 4) ? shortDate(day) : fullDate(day);
}

/** showDay: for a list that isn't grouped by day already. */
export function TradeListRow({ trade, index, showDay, onClick }: { trade: TradeRow; index: number; showDay?: boolean; onClick?: () => void }) {
  const details = [showDay && shortDate(trade.day), trade.kind !== "live" && KIND_LABELS[trade.kind], trade.entryTime, trade.setup, trade.reviewed && "reviewed"];
  return (
    <ListRow
      index={index}
      {...(onClick ? { onClick } : { href: `/track/trading/${trade.id}` })}
      title={<Name item={trade} fallback="Trade" />}
      subtitle={
        <>
          {details.filter(Boolean).join(" · ")}
          {trade.missing.length > 0 && <Badge tone="warn" className="ml-1.5 first:ml-0">Needs details</Badge>}
        </>
      }
      after={
        <span className="text-right">
          <Pnl minor={trade.netMinor} currency={trade.currency} open={trade.open && trade.missing.length === 0} className="block" />
          {trade.pips !== null && <span className="text-small mono block text-ink-2">{formatPips(trade.pips)}</span>}
          {trade.r !== null && <span className="text-small block text-ink-2"><RValue r={trade.r} /></span>}
        </span>
      }
    />
  );
}

export function PlanListRow({ plan, index, onClick }: { plan: PlanRow; index: number; onClick?: () => void }) {
  const status = plan.reason ? `${PLAN_STATUS_LABELS[plan.status]}: ${plan.reason}` : PLAN_STATUS_LABELS[plan.status];
  return (
    <ListRow
      index={index}
      {...(onClick ? { onClick, disclosure: true } : { href: `/track/trading/plan/${plan.id}` })}
      title={<Name item={plan} fallback="Planned trade" />}
      subtitle={[plan.overdue ? "What happened?" : "Plan", plan.kind !== "live" && KIND_LABELS[plan.kind], status, plan.reviewed && "reviewed"].filter(Boolean).join(" · ")}
      after={plan.entryPrice && <span className="mono text-small text-ink-2">{plan.entryPrice}</span>}
    />
  );
}
