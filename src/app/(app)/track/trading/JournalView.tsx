"use client";

import { CalendarSearch, ChartCandlestick, ChartNoAxesColumn, Coffee, FileUp, History, NotebookPen, Plus, Tags } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { Field } from "@/components/Field";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Menu, type MenuItem } from "@/components/Menu";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { Sheet } from "@/components/Sheet";
import { SolanaSync } from "@/components/SolanaSync";
import { shortDate } from "@/lib/dates";
import { KIND_LABELS, NO_TRADE_LABELS, PLAN_STATUS_LABELS, SOURCE_LABELS, TRADE_KINDS, tradeName, type TradeKind, type TradeSource } from "@/lib/trading";
import type { SolanaStatus } from "@/server/services/solana-sync";
import type { PlanRow } from "@/server/services/trade-plans";
import type { TradingLists } from "@/server/services/trading";
import type { DayView } from "@/server/services/trading-days";
import { FilterBar, type FilterGroup } from "./FilterBar";
import { PlanSheet } from "./PlanForm";
import { PlanStatusButtons } from "./PlanStatus";
import { dayTitle, PlanListRow, TradeListRow } from "./rows";
import { SessionCard, sessionLine } from "./SessionCard";
import { netOf, Pnl, RANGES } from "./shared";
import { TradeSheet } from "./TradeForm";
import { WrapUpCard } from "./WrapUp";

type Props = {
  today: string;
  current: DayView;
  /** Plans whose day is over with nothing said about what came of them. */
  unanswered: PlanRow[];
  days: DayView[];
  next: number | null;
  lists: TradingLists;
  /** Markets to choose from: Solana only once there's a wallet. */
  sources: TradeSource[];
  solana: SolanaStatus;
  now: number;
  range: string;
  source: string;
  kind: TradeKind | "";
  tag: string;
};

/** The trading journal: today's session, plans waiting for an answer, then the days, newest first. */
export function JournalView({ today, current, unanswered, days, next, lists, sources, solana, now, range, source, kind, tag }: Props) {
  const router = useRouter();
  const [logging, setLogging] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [finding, setFinding] = useState(false);
  // Today's session and wrap-up have their own cards above, so today is listed for its plans and trades.
  const listed = days.filter((day) => day.date !== today || day.plans.length + day.trades.length > 0);

  const stats: MenuItem = { label: "Stats", icon: ChartNoAxesColumn, onSelect: () => router.push("/track/trading/stats") };
  const importCsv: MenuItem = { label: "Import a CSV", icon: FileUp, onSelect: () => router.push("/track/trading/import") };
  const rest: MenuItem[] = [
    { label: "Backtests", icon: History, onSelect: () => router.push("/track/trading?kind=backtest") },
    { label: "Accounts, tags and rules", icon: Tags, onSelect: () => router.push("/track/trading/lists") },
    { label: "Open another day", icon: CalendarSearch, onSelect: () => setFinding(true) },
  ];
  const plus = <Plus aria-hidden strokeWidth={2} className="size-4.5" />;
  const filters: FilterGroup[] = [
    { key: "days", legend: "Dates", options: RANGES.map(({ value, label }) => ({ value, label })), value: range },
    { key: "source", legend: "Market", options: sources.map((value) => ({ value, label: SOURCE_LABELS[value] })), value: source, none: "All markets" },
    { key: "kind", legend: "Type", options: TRADE_KINDS.map((value) => ({ value, label: KIND_LABELS[value] })), value: kind, none: "All types" },
    { key: "tag", legend: "Tag", options: lists.tags.map(({ name }) => ({ value: name, label: name })), value: tag, none: "Any tag" },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Trading"
        back={{ href: "/track", label: "Track" }}
        actions={<Menu label="More" items={[stats, importCsv, ...rest]} />}
        desktopActions={
          <>
            <Button variant="quiet" size="small" href="/track/trading/stats"><ChartNoAxesColumn aria-hidden strokeWidth={1.8} className="size-4.5" />Stats</Button>
            <Button variant="quiet" size="small" href="/track/trading/import"><FileUp aria-hidden strokeWidth={1.8} className="size-4.5" />Import</Button>
            <Menu label="More" items={rest} />
          </>
        }
      />

      <div className="flex flex-col gap-6 desk:grid desk:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] desk:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          <SessionCard day={current}>
            <Button onClick={() => setLogging(true)} className="flex-1 px-3!">{plus}Log a trade</Button>
            <Button variant="quiet" onClick={() => setPlanning(true)} className="flex-1 px-3!">Add plan</Button>
          </SessionCard>

          {unanswered.length > 0 && (
            <section aria-label="What happened?" className="flex flex-col gap-3">
              {unanswered.map((plan) => (
                <Card key={plan.id} className="flex flex-col gap-3 bg-warn-soft! p-5">
                  <div className="flex items-baseline justify-between gap-3">
                    <h2 className="text-title">What happened?</h2>
                    <span className="text-small text-ink-2">{shortDate(plan.day)}</span>
                  </div>
                  <Link href={`/track/trading/plan/${plan.id}`} className="-my-2 flex min-h-11 items-center text-sm text-ink-2 hover:text-ink">
                    {[tradeName(plan, "Planned trade"), plan.entryPrice && `entry ${plan.entryPrice}`, `was ${PLAN_STATUS_LABELS[plan.status].toLowerCase()}`].filter(Boolean).join(" · ")}
                  </Link>
                  <PlanStatusButtons plan={plan} lists={lists} ask />
                </Card>
              ))}
            </section>
          )}
          <WrapUpCard day={current} isToday />
        </div>

        <section aria-label="Days" className="flex min-w-0 flex-col gap-6">
          <FilterBar path="/track/trading" groups={filters} />
          {source === "solana" && solana.wallet && <SolanaSync status={solana} now={now} />}
          {listed.length === 0 ? (
            <EmptyState icon={ChartCandlestick} title="Nothing here" message={source || kind || tag ? "Try another filter." : undefined}>
              {!source && !kind && !tag && (
                <>
                  <Button variant="quiet" onClick={() => setLogging(true)}>Log a trade</Button>
                  <Button variant="ghost" href="/track/trading/import">Import a CSV</Button>
                </>
              )}
            </EmptyState>
          ) : (
            listed.map((day, index) => <DayGroup key={day.date} day={day} today={today} first={index === 0} />)
          )}
          {next !== null && <p className="text-small text-ink-2">Showing the latest {days.reduce((sum, day) => sum + day.trades.length, 0)} trades. Pick a shorter range to see fewer.</p>}
        </section>
      </div>

      <OpenDaySheet open={finding} today={today} onClose={() => setFinding(false)} />
      <TradeSheet open={logging} onClose={() => setLogging(false)} lists={lists} kind={kind || "live"} onCreated={(id) => router.push(`/track/trading/${id}`)} />
      <PlanSheet open={planning} onClose={() => setPlanning(false)} lists={lists} day={today} today={today} />
    </div>
  );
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
function DayGroup({ day, today, first }: { day: DayView; today: string; first: boolean }) {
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
      node={first ? "filled" : "open"}
      title={<Link href={href} aria-label={`Open day: ${title}`} className="-my-3.5 flex min-h-11 items-center hover:text-ink">{title}</Link>}
      aside={net && <Pnl {...net} className="text-sm" />}
    >
      <ListGroup label={title}>
        {!above && (session.plan || session.bias || session.mood) && <ListRow href={href} chevron={false} leading={<Mark Icon={NotebookPen} />} title={line(session.plan ?? "Session")} subtitle={sessionLine(session)} />}
        {plans.map((plan) => <PlanListRow key={`plan-${plan.id}`} plan={plan} />)}
        {trades.map((trade) => <TradeListRow key={trade.id} trade={trade} />)}
        {!above && wrapUp?.noTradesReason && <ListRow href={href} chevron={false} leading={<Mark Icon={Coffee} />} title="No trades" subtitle={[NO_TRADE_LABELS[wrapUp.noTradesReason], wrapUp.comment].filter(Boolean).join(" · ")} />}
        {!above && wrapped && <ListRow href={href} chevron={false} leading={<Mark Icon={NotebookPen} />} title={line(wrapped)} subtitle={wrapUp?.coach ? "Wrap-up · reviewed" : "Wrap-up"} />}
      </ListGroup>
    </Section>
  );
}

function Mark({ Icon }: { Icon: typeof Coffee }) {
  return <span className="grid size-10 place-items-center rounded-field bg-row text-ink-2"><Icon aria-hidden strokeWidth={1.8} className="size-4.5" /></span>;
}
