"use client";

import { Calculator, CalendarSearch, FileUp, History, Plus, Tags } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Menu, type MenuItem } from "@/components/Menu";
import { PageHeader } from "@/components/PageHeader";
import { monthName, shortDate } from "@/lib/dates";
import { journalPath, PLAN_STATUS_LABELS, SOURCE_LABELS, tradeName } from "@/lib/trading";
import type { JournalViewData } from "@/server/queries";
import { DayList, Days, OpenDaySheet } from "./Days";
import { FilterBar, type FilterGroup } from "./FilterBar";
import { ModeSwitch } from "./ModeSwitch";
import { News } from "./News";
import { PlanSheet } from "./PlanForm";
import { PlanStatusButtons } from "./PlanStatus";
import { PropAccounts } from "./PropAccounts";
import { PositionSizeSheet, type SizedTrade } from "./PositionSize";
import { SessionCard } from "./SessionCard";
import { SideSwitch } from "./SideSwitch";
import { Stats } from "./Stats";
import { TradeSheet } from "./TradeForm";
import { WrapUpCard } from "./WrapUp";

const PATH = journalPath("futures_forex");

/** The futures and forex side of the journal in one mode: the stats, today, then the month's days. Backtests have the same page without a today. */
export function JournalView(props: JournalViewData) {
  const { today, mode, backtests, month, range, source, tag, whole, current, unanswered, stats, lists, sources, now } = props;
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
  const list = { side: "futures_forex" as const, today, days: props.days, next: props.next, filtered: source !== "" || tag !== "" };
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
      <OpenDaySheet open={finding} side="futures_forex" today={today} onClose={() => setFinding(false)} />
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
        <section aria-label="Days" className="flex min-w-0 flex-col gap-6"><DayList {...list} none="No backtests yet" /></section>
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
            <ModeSwitch name="mode-desktop" mode={mode} className="w-52" />
            <SideSwitch side="futures_forex" className="w-72" />
            <Menu label="More" items={[importCsv, ...rest]} />
          </>
        }
      />
      <SideSwitch side="futures_forex" className="-mt-2 desk:hidden" />
      <ModeSwitch name="mode-phone" mode={mode} className="-mt-3 w-52 desk:hidden" />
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
          <Days {...list} currency={currency} month={month} weekStart={props.weekStart} onMonth={(next) => go({ month: next })} />
        </section>
      </div>
      {sheets}
    </div>
  );
}
