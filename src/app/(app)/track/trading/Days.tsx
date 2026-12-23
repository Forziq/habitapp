"use client";

import { CalendarDays, ChartCandlestick, Coffee, List, NotebookPen } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { Field } from "@/components/Field";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { MonthCalendar } from "@/components/MonthCalendar";
import { Section } from "@/components/Section";
import { Sheet } from "@/components/Sheet";
import { monthName } from "@/lib/dates";
import { dayPath, formatPnl, minorPerUnit, NO_TRADE_LABELS, SOL_CURRENCY, type TradingSide } from "@/lib/trading";
import type { WeekStart } from "@/lib/day";
import type { DayView } from "@/server/services/trading-days";
import { CoachSection } from "./Coach";
import { dayTitle, PlanListRow, TradeListRow } from "./rows";
import { sessionLine } from "./SessionCard";
import { netOf, Pnl } from "./shared";

type ListProps = {
  side: TradingSide;
  today: string;
  days: DayView[];
  /** Set when there were too many trades to list. */
  next: number | null;
  /** A filter is on, so an empty list can mean it hides something. */
  filtered: boolean;
  /** What an empty list says. */
  none?: string;
};

/** A day's result in a calendar cell: whole units, or SOL to three decimals (".046"), since a day often moves less than a hundredth. */
function short(minor: number, currency: string): string {
  const sign = minor > 0 ? "+" : minor < 0 ? "−" : "";
  if (currency === SOL_CURRENCY) {
    const sol = Math.abs(minor) / minorPerUnit(currency);
    const text = sol >= 1 ? sol.toFixed(sol >= 100 ? 0 : 1) : sol.toFixed(3).replace(/^0/, "");
    return `${sign}${text === ".000" ? "0" : text}`;
  }
  const whole = Math.round(Math.abs(minor) / 100);
  return `${whole === 0 ? "" : sign}${whole >= 10_000 ? `${Math.round(whole / 1000)}k` : whole}`;
}

/** The day's results, the currency of the stats first: amounts in SOL and in dollars can't be compared by size. */
function resultsOf(trades: DayView["trades"], currency: string | null) {
  const { sums } = netOf(trades);
  return [...sums.filter((sum) => sum.currency === currency), ...sums.filter((sum) => sum.currency !== currency)];
}

/** The month's days, green or red with what each came to, and the one that's picked in full. Or all of them as a list. */
export function Days({ currency, month, weekStart, onMonth, ...list }: ListProps & { /** Of the stats: its amounts come first. */ currency: string | null; month: string; weekStart: WeekStart; onMonth: (month: string) => void }) {
  const { today, days } = list;
  const [asList, setAsList] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const byDate = new Map(days.map((day) => [day.date, day]));
  const isBusy = (day: DayView | undefined) => !!day && day.trades.length + day.plans.length > 0;
  // Today once something happened or it's wrapped up, else the latest day with something to show.
  const latest = isBusy(byDate.get(today)) || byDate.get(today)?.wrapUp ? today : days.find(isBusy)?.date;
  const selected = picked?.startsWith(month) ? picked : (latest ?? (month === today.slice(0, 7) ? today : `${month}-01`));
  const sums = resultsOf(days.flatMap((day) => day.trades), currency);
  const traded = days.flatMap((day) => resultsOf(day.trades, currency).slice(0, 1));
  const up = traded.filter((net) => net.minor > 0).length;
  const Icon = asList ? CalendarDays : List;
  const chosen = byDate.get(selected);
  const review = chosen?.wrapUp;

  return (
    <>
      <Section
        label="Your days"
        node={asList ? "open" : "filled"}
        aside={
          <Button variant="ghost" size="small" onClick={() => setAsList(!asList)} className="-my-3 -mr-3">
            <Icon aria-hidden strokeWidth={1.8} className="size-4.5" />{asList ? "Show the calendar" : "Show as a list"}
          </Button>
        }
      >
        <MonthCalendar
          month={month}
          today={today}
          weekStart={weekStart}
          title={monthName(month, today)}
          note={
            traded.length === 0 ? "No results yet" : (
              <>{sums.map((sum) => <span key={sum.currency}><Pnl {...sum} /> · </span>)}<span className="mono">{up}</span> of <span className="mono">{traded.length}</span> {traded.length === 1 ? "day" : "days"} up</>
            )
          }
          selected={selected}
          onSelect={setPicked}
          onMonth={onMonth}
          cell={(date) => {
            const day = byDate.get(date);
            const [net] = resultsOf(day?.trades ?? [], currency);
            const count = day?.trades.length ?? 0;
            if (net) return { tone: net.minor > 0 ? "up" : net.minor < 0 ? "down" : undefined, mark: short(net.minor, net.currency), says: `${formatPnl(net.minor, net.currency)}, ${count} ${count === 1 ? "trade" : "trades"}` };
            const reason = day?.wrapUp?.noTradesReason;
            if (count === 0 && reason) return { mark: <Coffee className="size-3.5" />, says: `No trades: ${NO_TRADE_LABELS[reason].toLowerCase()}` };
            const plans = day?.plans.length ?? 0;
            if (count + plans > 0) return { mark: "•", says: [count > 0 && `${count} without a result`, plans > 0 && `${plans} planned`].filter(Boolean).join(", ") };
            return { says: date > today ? "Still to come" : "No trades" };
          }}
        >
          {asList && <div className="px-1.5 pt-2"><DayList {...list} /></div>}
        </MonthCalendar>
      </Section>
      {/* Today's session and wrap-up have their own cards, so without a plan or trade it has no rows. */}
      {!asList && (chosen && (selected !== today || isBusy(chosen)) ? (
        <DayGroup day={chosen} today={today} />
      ) : (
        <Section label={dayTitle(selected, today)} title={<DayLink side={list.side} date={selected} today={today} />}>
          <ListGroup label={dayTitle(selected, today)}><ListRow leading={<Mark Icon={Coffee} />} title={selected > today ? "Still to come" : "No trades"} /></ListGroup>
        </Section>
      ))}
      {!asList && review && <CoachSection title="The day’s review" job={{ type: "review_day", targetId: review.id }} coach={review.coach} queued={review.reviewQueued} waiting="No review yet." />}
    </>
  );
}

/** Every day with something in it, newest first. */
export function DayList({ days, today, next, filtered, none = "Nothing here" }: ListProps) {
  // Today's session and wrap-up have their own cards, so today is listed for its plans and trades.
  const listed = days.filter((day) => day.date !== today || day.plans.length + day.trades.length > 0);
  if (listed.length === 0) return <EmptyState icon={ChartCandlestick} title={none} message={filtered ? "Try another filter." : undefined} className="py-6" />;
  return (
    <div className="flex flex-col gap-6">
      {listed.map((day) => <DayGroup key={day.date} day={day} today={today} />)}
      {next !== null && <p className="text-small text-ink-2">Showing the latest {days.reduce((sum, day) => sum + day.trades.length, 0)} trades.</p>}
    </div>
  );
}

function DayLink({ side, date, today }: { side: TradingSide; date: string; today: string }) {
  const title = dayTitle(date, today);
  return <Link href={dayPath(side, date)} aria-label={`Open day: ${title}`} className="-my-3.5 flex min-h-11 items-center hover:text-ink">{title}</Link>;
}

const DAY_FORM = "open-day-form";

export function OpenDaySheet({ open, side, today, onClose }: { open: boolean; side: TradingSide; today: string; onClose: () => void }) {
  const router = useRouter();
  const [date, setDate] = useState(today);
  return (
    <Sheet open={open} onClose={onClose} title="Open another day" primaryAction={{ label: "Open", form: DAY_FORM }}>
      <form
        id={DAY_FORM}
        onSubmit={(event) => {
          event.preventDefault();
          onClose();
          router.push(dayPath(side, date));
        }}
      >
        <Field id="open-day" label="Day" type="date" figure required max={today} value={date} onChange={(e) => setDate(e.target.value)} />
      </form>
    </Sheet>
  );
}

/** One day: its session plan, planned trades, trades and wrap-up, each a row that opens it, with what it came to beside its name. */
function DayGroup({ day, today }: { day: DayView; today: string }) {
  const { date, side, session, plans, trades, wrapUp } = day;
  const href = dayPath(side, date);
  const title = dayTitle(date, today);
  const above = date === today;
  const [net] = netOf(trades).sums;
  const line = (words: string) => <span className="line-clamp-2">{words}</span>;
  const wrapped = wrapUp && !wrapUp.noTradesReason && (wrapUp.comment || (wrapUp.screenshots.length > 0 ? "Screenshots" : null));
  return (
    <Section
      label={title}
      title={<DayLink side={side} date={date} today={today} />}
      aside={net && <Pnl {...net} className="text-sm" />}
    >
      <ListGroup label={title}>
        {!above && (session.plan || session.bias || session.mood) && <ListRow href={href} chevron={false} leading={<Mark Icon={NotebookPen} />} title={line(session.plan ?? "Session")} subtitle={sessionLine(session)} />}
        {plans.map((plan) => <PlanListRow key={`plan-${plan.id}`} plan={plan} />)}
        {trades.map((trade) => <TradeListRow key={trade.id} trade={trade} />)}
        {!above && trades.length === 0 && wrapUp?.noTradesReason && <ListRow href={href} chevron={false} leading={<Mark Icon={Coffee} />} title="No trades" subtitle={[NO_TRADE_LABELS[wrapUp.noTradesReason], wrapUp.comment].filter(Boolean).join(" · ")} />}
        {!above && wrapped && <ListRow href={href} chevron={false} leading={<Mark Icon={NotebookPen} />} title={line(wrapped)} subtitle={wrapUp?.coach ? "Wrap-up · reviewed" : "Wrap-up"} />}
      </ListGroup>
    </Section>
  );
}

function Mark({ Icon }: { Icon: typeof Coffee }) {
  return <span className="grid size-10 place-items-center rounded-field bg-row text-ink-2"><Icon aria-hidden strokeWidth={1.8} className="size-4.5" /></span>;
}
