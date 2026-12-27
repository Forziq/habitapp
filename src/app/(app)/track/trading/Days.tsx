"use client";

import { CalendarDays, CalendarOff, ChartCandlestick, Check, CircleDashed, Coffee, List, NotebookPen, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/Button";
import { useCalm } from "@/components/Calm";
import { EmptyState } from "@/components/EmptyState";
import { Field } from "@/components/Field";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { MonthCalendar } from "@/components/MonthCalendar";
import { Section } from "@/components/Section";
import { Sheet } from "@/components/Sheet";
import { monthName } from "@/lib/dates";
import { marketClosed, type MarketClosed } from "@/lib/market-days";
import { dayPath, formatPnl, NO_TRADE_LABELS, shortPnl, shortR, type TradingSide } from "@/lib/trading";
import { dayRules, dayRulesWords, type DayRules } from "@/lib/trading-calm";
import type { WeekStart } from "@/lib/day";
import type { DayView } from "@/server/services/trading-days";
import { dayTitle, PlanListRow, TradeListRow } from "./rows";
import { useWithheld } from "./Coach";
import { netOf, Pnl, sessionLine } from "./shared";
import { WrapUpRows } from "./WrapUp";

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

/** The day's results, the currency of the stats first: amounts in SOL and in dollars can't be compared by size. */
function resultsOf(trades: DayView["trades"], currency: string | null) {
  const { sums } = netOf(trades);
  return [...sums.filter((sum) => sum.currency === currency), ...sums.filter((sum) => sum.currency !== currency)];
}

const RULE_MARKS: Record<DayRules["verdict"], ReactNode> = {
  kept: <Check strokeWidth={2.6} className="size-3.5" />,
  broken: <X strokeWidth={2.6} className="size-3.5" />,
  unchecked: <CircleDashed className="size-3.5" />,
};

const closedWords = ({ why, name }: MarketClosed) => `Market closed${why === "holiday" ? `, ${name}` : ""}`;

/** How many of a day's trades the panel lists: the rest are on the day's page. */
const LISTED = { phone: 3, desk: 7 };

/** The month's days, each with how it went by the rules or what it came to, and the one that's picked beside them. Or all of them as a list. */
export function Days({ currency, month, weekStart, onMonth, whole, ...list }: ListProps & { /** Of the stats: its amounts come first. */ currency: string | null; month: string; weekStart: WeekStart; onMonth: (month: string) => void; /** Today with every trade, for its wrap-up. */ whole: DayView }) {
  const { today, days } = list;
  const [asList, setAsList] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const byDate = new Map(days.map((day) => [day.date, day]));
  const isBusy = (day: DayView | undefined) => !!day && day.trades.length + day.plans.length > 0;
  // This month opens on today, an earlier one on its latest day with something in it.
  const selected = picked?.startsWith(month) ? picked : month === today.slice(0, 7) ? today : (days.find(isBusy)?.date ?? `${month}-01`);
  const sums = resultsOf(days.flatMap((day) => day.trades), currency);
  const traded = days.flatMap((day) => resultsOf(day.trades, currency).slice(0, 1));
  const up = traded.filter((net) => net.minor > 0).length;
  const { calm, hidden } = useCalm();
  const byRules = calm.calendar === "rules";
  const judged = days.flatMap((day) => dayRules(day.trades, day.session.maxTrades) ?? []).filter(({ verdict }) => verdict !== "unchecked");
  const keptDays = judged.filter(({ verdict }) => verdict === "kept").length;
  const Icon = asList ? CalendarDays : List;

  return (
    <Section
      label="Your days"
      className="h-full"
      aside={
        <Button variant="ghost" size="small" onClick={() => setAsList(!asList)} className="on-field -my-3 -mr-3">
          <Icon aria-hidden strokeWidth={1.8} className="size-4.5" />{asList ? "Show the calendar" : "Show as a list"}
        </Button>
      }
    >
      <div className={`glass flex-1 overflow-hidden rounded-panel ${asList ? "" : "desk:grid desk:grid-cols-2"}`}>
        <MonthCalendar
          month={month}
          today={today}
          weekStart={weekStart}
          title={monthName(month, today)}
          note={
            byRules ? (judged.length === 0 ? "No rules checked yet" : <><span className="mono">{keptDays}</span> of <span className="mono">{judged.length}</span> {judged.length === 1 ? "day" : "days"} kept the rules</>) : traded.length === 0 ? "No results yet" : (
              <>{!hidden && sums.map((sum) => <span key={sum.currency}><Pnl short {...sum} /> · </span>)}<span className="mono">{up}</span> of <span className="mono">{traded.length}</span> {traded.length === 1 ? "day" : "days"} up</>
            )
          }
          selected={selected}
          onSelect={setPicked}
          onMonth={onMonth}
          cell={(date) => {
            const day = byDate.get(date);
            const [net] = resultsOf(day?.trades ?? [], currency);
            const count = day?.trades.length ?? 0;
            const rules = byRules && day ? dayRules(day.trades, day.session.maxTrades) : null;
            if (rules) return { tone: rules.verdict === "unchecked" ? undefined : rules.verdict, mark: RULE_MARKS[rules.verdict], says: `${count} ${count === 1 ? "trade" : "trades"}, ${dayRulesWords(rules).toLowerCase()}` };
            if (net && hidden) {
              const { r } = netOf(day!.trades);
              return { tone: net.minor > 0 ? "up" : net.minor < 0 ? "down" : undefined, mark: r === null ? `${count}×` : shortR(r), says: `${r === null ? (net.minor > 0 ? "Up" : net.minor < 0 ? "Down" : "Even") : shortR(r)}, ${count} ${count === 1 ? "trade" : "trades"}` };
            }
            if (net) return { tone: net.minor > 0 ? "up" : net.minor < 0 ? "down" : undefined, mark: shortPnl(net.minor, net.currency), says: `${formatPnl(net.minor, net.currency)}, ${count} ${count === 1 ? "trade" : "trades"}` };
            const reason = day?.wrapUp?.noTradesReason;
            if (count === 0 && reason) return { mark: <Coffee className="size-3.5" />, says: `No trades: ${NO_TRADE_LABELS[reason].toLowerCase()}` };
            const plans = day?.plans.length ?? 0;
            if (count + plans > 0) return { mark: "•", says: [count > 0 && `${count} without a result`, plans > 0 && `${plans} planned`].filter(Boolean).join(", ") };
            const closed = list.side === "solana" ? null : marketClosed(date);
            if (closed) return { tone: "closed", mark: closed.why === "holiday" && <CalendarOff strokeWidth={1.8} className="size-3.5" />, says: closedWords(closed) };
            return { says: date > today ? "Still to come" : "No trades" };
          }}
        >
          {asList && <div className="px-1.5 pt-2"><DayList {...list} /></div>}
        </MonthCalendar>
        {!asList && <PickedDay side={list.side} date={selected} day={byDate.get(selected)} today={today} whole={whole} />}
      </div>
    </Section>
  );
}

/** The picked day beside the calendar: its plans and trades, then how it ends. */
function PickedDay({ side, date, day, today, whole }: { side: TradingSide; date: string; day: DayView | undefined; today: string; whole: DayView }) {
  const trades = day?.trades ?? [];
  const plans = day?.plans ?? [];
  const { sums: [net], r } = netOf(trades);
  const isToday = date === today;
  const wrapUp = day?.wrapUp;
  const href = dayPath(side, date);
  const review = day?.review;
  const withheld = useWithheld(review?.coach);
  const closed = side === "solana" ? null : marketClosed(date);
  return (
    <section aria-label={dayTitle(date, today)} className="min-w-0 border-t border-line py-2 desk:border-l desk:border-t-0">
      <div className="flex items-center justify-between gap-3 px-4">
        <h3 className="font-semibold"><DayLink side={side} date={date} today={today} /></h3>
        {net && <Pnl short {...net} r={r} sum />}
      </div>
      <ul aria-label={dayTitle(date, today)}>
        {plans.map((plan) => <PlanListRow key={`plan-${plan.id}`} plan={plan} />)}
        {trades.slice(0, LISTED.desk).map((trade, i) => <Listed key={trade.id} hidden={i >= LISTED.phone}><TradeListRow trade={trade} hideKind /></Listed>)}
        {trades.length > LISTED.phone && <ListRow className={trades.length > LISTED.desk ? "" : "desk:hidden"} href={href} title={<span className="text-[0.9375rem] text-accent">All <span className="mono">{trades.length}</span> trades of the day</span>} />}
        {trades.length + plans.length === 0 && (!isToday || closed) && (
          <ListRow
            {...(date < today && { href, chevron: false })}
            leading={<Mark Icon={closed ? CalendarOff : Coffee} />}
            title={closed ? "Market closed" : date > today ? "Still to come" : "No trades"}
            subtitle={closed ? `${closed.name}, no trades` : wrapUp?.noTradesReason ? [NO_TRADE_LABELS[wrapUp.noTradesReason], wrapUp.comment].filter(Boolean).join(" · ") : undefined}
          />
        )}
        {!isToday && wrapUp?.comment && !wrapUp.noTradesReason && <ListRow href={href} leading={<Mark Icon={NotebookPen} />} title={<span className="line-clamp-2">{wrapUp.comment}</span>} subtitle="Wrap-up" />}
        {review?.coach && !review.reviewQueued && <ListRow href={`${href}#review`} leading={<Mark Icon={Sparkles} />} title={(!withheld && review.coach.headline) || "Reviewed"} subtitle={`${review.coach.model ? "OpenRouter" : "Claude"}’s review of the day`} />}
      </ul>
      {isToday && <WrapUpRows day={whole} />}
    </section>
  );
}

/** A row the phone leaves out. It takes no room of its own. */
function Listed({ hidden, children }: { hidden: boolean; children: ReactNode }) {
  return hidden ? <li className="border-t border-line max-desk:hidden"><ul>{children}</ul></li> : children;
}

/** Every day with something in it, newest first. */
export function DayList({ days, today, next, filtered, none = "Nothing here" }: ListProps) {
  // Today's session and wrap-up are elsewhere on the page, so today is listed for its plans and trades.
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
  const { sums: [net], r } = netOf(trades);
  const line = (words: string) => <span className="line-clamp-2">{words}</span>;
  const wrapped = wrapUp && !wrapUp.noTradesReason && (wrapUp.comment || (wrapUp.screenshots.length > 0 ? "Screenshots" : null));
  return (
    <Section
      label={title}
      title={<DayLink side={side} date={date} today={today} />}
      aside={net && <Pnl short {...net} r={r} sum className="text-sm" />}
    >
      <ListGroup label={title}>
        {!above && (session.plan || session.bias || session.mood) && <ListRow href={href} chevron={false} leading={<Mark Icon={NotebookPen} />} title={line(session.plan ?? "Session")} subtitle={sessionLine(session) || undefined} />}
        {plans.map((plan) => <PlanListRow key={`plan-${plan.id}`} plan={plan} />)}
        {trades.map((trade) => <TradeListRow key={trade.id} trade={trade} hideKind />)}
        {!above && trades.length === 0 && wrapUp?.noTradesReason && <ListRow href={href} chevron={false} leading={<Mark Icon={Coffee} />} title="No trades" subtitle={[NO_TRADE_LABELS[wrapUp.noTradesReason], wrapUp.comment].filter(Boolean).join(" · ")} />}
        {!above && wrapped && <ListRow href={href} chevron={false} leading={<Mark Icon={NotebookPen} />} title={line(wrapped)} subtitle={wrapUp?.coach ? "Wrap-up · reviewed" : "Wrap-up"} />}
      </ListGroup>
    </Section>
  );
}

function Mark({ Icon }: { Icon: typeof Coffee }) {
  return <span className="grid size-10 place-items-center rounded-field bg-row text-ink-2"><Icon aria-hidden strokeWidth={1.8} className="size-4.5" /></span>;
}
