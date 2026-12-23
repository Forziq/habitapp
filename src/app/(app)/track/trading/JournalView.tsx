"use client";

import { Calculator, CalendarDays, CalendarSearch, ChartCandlestick, Coffee, FileUp, History, List, NotebookPen, Plus, Tags } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { Field } from "@/components/Field";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Menu, type MenuItem } from "@/components/Menu";
import { MonthCalendar } from "@/components/MonthCalendar";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { Sheet } from "@/components/Sheet";
import { SolanaSync } from "@/components/SolanaSync";
import { monthName, shortDate } from "@/lib/dates";
import { formatPnl, NO_TRADE_LABELS, PLAN_STATUS_LABELS, SOL_CURRENCY, SOURCE_LABELS, tradeName } from "@/lib/trading";
import type { JournalViewData } from "@/server/queries";
import type { DayView } from "@/server/services/trading-days";
import { CoachSection } from "./Coach";
import { FilterBar, type FilterGroup } from "./FilterBar";
import { ModeSwitch } from "./ModeSwitch";
import { News } from "./News";
import { PlanSheet } from "./PlanForm";
import { PlanStatusButtons } from "./PlanStatus";
import { PropAccounts } from "./PropAccounts";
import { PositionSizeSheet, type SizedTrade } from "./PositionSize";
import { dayTitle, PlanListRow, TradeListRow } from "./rows";
import { SessionCard, sessionLine } from "./SessionCard";
import { netOf, Pnl } from "./shared";
import { Stats } from "./Stats";
import { TradeSheet } from "./TradeForm";
import { WrapUpCard } from "./WrapUp";

const PATH = "/track/trading";

/** The trading journal in one mode: the stats, today, then the month's days. Backtests have the same page without a today. */
export function JournalView(props: JournalViewData) {
  const { today, mode, backtests, month, range, source, tag, whole, current, unanswered, stats, lists, sources, solana, now } = props;
  const router = useRouter();
  const [logging, setLogging] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [sizing, setSizing] = useState(false);
  /** What the calculator hands to the plan it starts. */
  const [sized, setSized] = useState<SizedTrade>();
  const [finding, setFinding] = useState(false);
  const thisMonth = today.slice(0, 7);

  /** What the address holds, apart from the filters. */
  const place = { ...(backtests && { kind: "backtest" }), ...(month !== thisMonth && { month }), ...(range !== "90" && { days: range }) };
  function go(change: { month?: string; days?: string }) {
    const next = { ...place, ...(source && { source }), ...(tag && { tag }), ...change };
    const query = new URLSearchParams(Object.entries(next).filter(([key, value]) => value !== (key === "month" ? thisMonth : key === "days" ? "90" : ""))).toString();
    router.replace(query ? `${PATH}?${query}` : PATH, { scroll: false });
  }

  const importCsv: MenuItem = { label: "Import a CSV", icon: FileUp, onSelect: () => router.push(`${PATH}/import`) };
  const rest: MenuItem[] = [
    { label: "Backtests", icon: History, onSelect: () => router.push(`${PATH}?kind=backtest`) },
    { label: "Accounts, tags and rules", icon: Tags, onSelect: () => router.push(`${PATH}/lists`) },
    { label: "Open another day", icon: CalendarSearch, onSelect: () => setFinding(true) },
  ];
  const plus = <Plus aria-hidden strokeWidth={2} className="size-4.5" />;
  const { currency, currencies } = stats;
  const filters: FilterGroup[] = [
    { key: "source", legend: "Market", options: sources.map((value) => ({ value, label: SOURCE_LABELS[value] })), value: source, none: "All markets" },
    { key: "tag", legend: "Tag", options: lists.tags.map(({ name }) => ({ value: name, label: name })), value: tag, none: "Any tag" },
    ...(currencies.length > 1 && currency ? [{ key: "currency", legend: "Currency of the stats", options: currencies.map((value) => ({ value, label: value })), value: currency }] : []),
  ];
  const filterBar = <FilterBar path={PATH} groups={filters} keep={place} />;
  const statsSection = (
    <Stats
      startsOpen={props.statsOpen}
      data={stats}
      range={range}
      ranges={backtests ? [{ value: range, label: "all dates" }] : [{ value: "month", label: monthName(month, today) }, { value: "90", label: "90 days" }, { value: "all", label: "All" }]}
      onRange={(days) => go({ days })}
      word={backtests ? "backtest" : mode}
    />
  );
  const sheets = (
    <>
      <OpenDaySheet open={finding} today={today} onClose={() => setFinding(false)} />
      <TradeSheet open={logging} onClose={() => setLogging(false)} lists={lists} kind={backtests ? "backtest" : mode} onCreated={(id) => router.push(`${PATH}/${id}`)} />
      <PlanSheet open={planning} onClose={() => setPlanning(false)} lists={lists} day={today} today={today} kind={mode} sized={sized} />
      <PositionSizeSheet
        startsPlan
        open={sizing}
        onClose={() => setSizing(false)}
        onUse={(used) => {
          setSized(used);
          setPlanning(true);
        }}
      />
    </>
  );

  if (backtests) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Backtests" back={{ href: PATH, label: "Trading" }} subtitle="Practice on past charts, by the chart’s dates" actions={<Menu label="More" items={[importCsv, rest[1]]} />} />
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => setLogging(true)}>{plus}Log a trade</Button>
          {filterBar}
        </div>
        {statsSection}
        <section aria-label="Days" className="flex min-w-0 flex-col gap-6"><DayList {...props} /></section>
        {sheets}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Trading"
        back={{ href: "/track", label: "Track" }}
        actions={<Menu label="More" items={[importCsv, ...rest]} />}
        desktopActions={
          <>
            <ModeSwitch name="mode-desktop" mode={mode} className="w-70" />
            <Menu label="More" items={[importCsv, ...rest]} />
          </>
        }
      />
      <ModeSwitch name="mode-phone" mode={mode} className="-mt-2 desk:hidden" />
      {statsSection}

      <div className="flex flex-col gap-6 desk:grid desk:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] desk:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          <SessionCard day={current} mode={mode}>
            <Button onClick={() => setLogging(true)} className="flex-1 px-3!">{plus}Log a trade</Button>
            <Button variant="quiet" onClick={() => { setSized(undefined); setPlanning(true); }} className="flex-1 px-3!">Add plan</Button>
            <Button variant="ghost" size="small" onClick={() => setSizing(true)} className="-my-1.5 basis-full"><Calculator aria-hidden strokeWidth={1.8} className="size-4.5" />Position size</Button>
          </SessionCard>

          <PropAccounts accounts={props.propAccounts} />

          <News news={props.news} filter={props.newsFilter} weekStart={props.weekStart} now={now} />

          {unanswered.length > 0 && (
            <section aria-label="What happened?" className="flex flex-col gap-3">
              {unanswered.map((plan) => (
                <Card key={plan.id} className="flex flex-col gap-3 bg-warn-soft! p-5">
                  <div className="flex items-baseline justify-between gap-3">
                    <h2 className="text-title">What happened?</h2>
                    <span className="text-small text-ink-2">{shortDate(plan.day)}</span>
                  </div>
                  <Link href={`${PATH}/plan/${plan.id}`} className="-my-2 flex min-h-11 items-center text-sm text-ink-2 hover:text-ink">
                    {[tradeName(plan, "Planned trade"), plan.entryPrice && `entry ${plan.entryPrice}`, `was ${PLAN_STATUS_LABELS[plan.status].toLowerCase()}`].filter(Boolean).join(" · ")}
                  </Link>
                  <PlanStatusButtons plan={plan} lists={lists} ask />
                </Card>
              ))}
            </section>
          )}
          <WrapUpCard day={whole} isToday />
        </div>

        <section aria-label="Days" className="flex min-w-0 flex-col gap-6">
          {filterBar}
          {source === "solana" && solana.wallet && <SolanaSync status={solana} now={now} />}
          <Days {...props} onMonth={(next) => go({ month: next })} />
        </section>
      </div>
      {sheets}
    </div>
  );
}

/** A day's result in a calendar cell: whole units, or a few decimals of SOL. */
function short(minor: number, currency: string): string {
  if (currency === SOL_CURRENCY) return formatPnl(minor, currency).replace(/[^\d.,+−]/g, "").replace(/(\.\d{2})\d+/, "$1");
  const whole = Math.round(Math.abs(minor) / 100);
  return `${whole === 0 ? "" : minor > 0 ? "+" : "−"}${whole >= 10_000 ? `${Math.round(whole / 1000)}k` : whole}`;
}

/** The day's results, the currency of the stats first: amounts in SOL and in dollars can't be compared by size. */
function resultsOf(trades: DayView["trades"], currency: string | null) {
  const { sums } = netOf(trades);
  return [...sums.filter((sum) => sum.currency === currency), ...sums.filter((sum) => sum.currency !== currency)];
}

/** The month's days, green or red with what each came to, and the one that's picked in full. Or all of them as a list. */
function Days(props: JournalViewData & { onMonth: (month: string) => void }) {
  const { today, month, weekStart, days, onMonth } = props;
  const { currency } = props.stats;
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
          {asList && <div className="px-1.5 pt-2"><DayList {...props} /></div>}
        </MonthCalendar>
      </Section>
      {/* Today's session and wrap-up have their own cards, so without a plan or trade it has no rows. */}
      {!asList && (chosen && (selected !== today || isBusy(chosen)) ? (
        <DayGroup day={chosen} today={today} />
      ) : (
        <Section label={dayTitle(selected, today)} title={<DayLink date={selected} today={today} />}>
          <ListGroup label={dayTitle(selected, today)}><ListRow leading={<Mark Icon={Coffee} />} title={selected > today ? "Still to come" : "No trades"} /></ListGroup>
        </Section>
      ))}
      {!asList && review && <CoachSection title="The day’s review" job={{ type: "review_day", targetId: review.id }} coach={review.coach} queued={review.reviewQueued} waiting="No review yet." />}
    </>
  );
}

/** Every day with something in it, newest first. */
function DayList({ days, today, next, backtests, source, tag }: JournalViewData) {
  // Today's session and wrap-up have their own cards, so today is listed for its plans and trades.
  const listed = days.filter((day) => day.date !== today || day.plans.length + day.trades.length > 0);
  if (listed.length === 0) return <EmptyState icon={ChartCandlestick} title={backtests ? "No backtests yet" : "Nothing here"} message={source || tag ? "Try another filter." : undefined} className="py-6" />;
  return (
    <div className="flex flex-col gap-6">
      {listed.map((day) => <DayGroup key={day.date} day={day} today={today} />)}
      {next !== null && <p className="text-small text-ink-2">Showing the latest {days.reduce((sum, day) => sum + day.trades.length, 0)} trades.</p>}
    </div>
  );
}

function DayLink({ date, today }: { date: string; today: string }) {
  const title = dayTitle(date, today);
  return <Link href={`${PATH}/day/${date}`} aria-label={`Open day: ${title}`} className="-my-3.5 flex min-h-11 items-center hover:text-ink">{title}</Link>;
}

const DAY_FORM = "open-day-form";

function OpenDaySheet({ open, today, onClose }: { open: boolean; today: string; onClose: () => void }) {
  const router = useRouter();
  const [date, setDate] = useState(today);
  return (
    <Sheet open={open} onClose={onClose} title="Open another day" primaryAction={{ label: "Open", form: DAY_FORM }}>
      <form
        id={DAY_FORM}
        onSubmit={(event) => {
          event.preventDefault();
          onClose();
          router.push(`/track/trading/day/${date}`);
        }}
      >
        <Field id="open-day" label="Day" type="date" figure required max={today} value={date} onChange={(e) => setDate(e.target.value)} />
      </form>
    </Sheet>
  );
}

/** One day: its session plan, planned trades, trades and wrap-up, each a row that opens it, with what it came to beside its name. */
function DayGroup({ day, today }: { day: DayView; today: string }) {
  const { date, session, plans, trades, wrapUp } = day;
  const href = `/track/trading/day/${date}`;
  const title = dayTitle(date, today);
  const above = date === today;
  const [net] = netOf(trades).sums;
  const line = (words: string) => <span className="line-clamp-2">{words}</span>;
  const wrapped = wrapUp && !wrapUp.noTradesReason && (wrapUp.comment || (wrapUp.screenshots.length > 0 ? "Screenshots" : null));
  return (
    <Section
      label={title}
      title={<DayLink date={date} today={today} />}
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
