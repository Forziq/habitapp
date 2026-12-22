import { ChartCandlestick, GraduationCap, Inbox, ListTodo, Moon, SlidersHorizontal } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { HabitsIcon } from "@/components/icons";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { SearchButton } from "@/components/Search";
import { relativeDay } from "@/lib/dates";
import { getTrackView } from "@/server/queries";

/** Track: everything that isn't Today, one row per place. */
export default async function TrackPage() {
  const { toSort, habits, openTasks, wake, trading, today } = await getTrackView();
  const icon = (Icon: LucideIcon) => <Icon aria-hidden strokeWidth={1.75} className="size-5 text-ink-2" />;
  const count = (n: number) => <span className="mono text-small text-ink-3">{n}</span>;
  return (
    <div className="space-y-4.5 desk:space-y-5">
      <PageHeader title="Track" actions={<SearchButton />} />
      <ListGroup label="Track">
        <ListRow prefetch href="/inbox" leading={icon(Inbox)} title="To sort" subtitle={toSort === 0 ? "Nothing waiting" : "Captured, waiting to be sorted"} after={toSort > 0 ? count(toSort) : undefined} />
        <ListRow prefetch href="/habits" leading={<HabitsIcon aria-hidden strokeWidth={1.75} className="size-5 text-ink-2" />} title="Habits" after={count(habits)} />
        <ListRow prefetch href="/tasks/inbox" leading={icon(ListTodo)} title="Tasks" after={count(openTasks)} />
        <ListRow prefetch href="/classes" leading={icon(GraduationCap)} title="Classes" />
        <ListRow prefetch href="/track/sleep" leading={icon(Moon)} title="Sleep" subtitle={`Wake-up ${relativeDay(wake.date, today).toLowerCase()}: ${wake.wake ?? "not set"}`} />
        <ListRow prefetch href="/track/trading" leading={icon(ChartCandlestick)} title="Trading" subtitle={trading.active ? `${trading.session.trades} logged today` : "Futures and forex journal"} />
        <ListRow prefetch href="/settings" leading={icon(SlidersHorizontal)} title="Settings" />
      </ListGroup>
    </div>
  );
}
