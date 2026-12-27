"use client";

import { BookMarked, Calculator, CalendarSearch, FileUp, GraduationCap, History, Tags } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { LockedLine, MoneyToggle, useCalm } from "@/components/Calm";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Menu, type MenuItem } from "@/components/Menu";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { useNow } from "@/components/useClock";
import { monthName, shortDate } from "@/lib/dates";
import { formatPips } from "@/lib/forex";
import { DETAIL_LABELS, formatPnl, journalPath, PLAN_STATUS_LABELS, shortR, SIDE_LABELS, SOURCE_LABELS, tradeName } from "@/lib/trading";
import type { JournalViewData, StatsRange } from "@/server/queries";
import { Balances } from "./Balances";
import { Breakdowns } from "./Breakdowns";
import { Clock, growNext } from "./charts/Clock";
import { LevelTile } from "./charts/marks";
import { NetSteps } from "./charts/NetSteps";
import { CoachPanel } from "./CoachPanel";
import { DayResult, Heads } from "./DayResult";
import { DayList, Days, OpenDaySheet } from "./Days";
import { FilterButton, FilterLine, type FilterGroup } from "./FilterBar";
import { ModeSwitch } from "./ModeSwitch";
import { clockEvents, NewsCard } from "./News";
import { PlanSheet } from "./PlanForm";
import { PlanStatusButtons } from "./PlanStatus";
import { PositionSizeSheet, type SizedTrade } from "./PositionSize";
import { ShotStack } from "./Screenshots";
import { SessionSheet } from "./SessionSheet";
import { isPlanned, Lead, LeftOut, Pnl, Rates, rulesOf, sessionLine, TooFew, useLead, useWinRate } from "./shared";
import { SideDoor } from "./SideDoor";
import { StudyDesk } from "./StudyDesk";
import { FoldedTotals, LastTrades, useFold } from "./Totals";
import { TradeSheet } from "./TradeForm";
import { WrapUpRows } from "./WrapUp";

const PATH = journalPath("futures_forex");
const DEFAULT_RANGE: StatsRange = "month";
const HERO = "glass side-wash overflow-hidden rounded-hero";
const PRACTICE = "border-[1.5px]! border-dashed! border-ink-3!";

/** The session: today by the clock with the month under it, the coach, the news, the days and where the result comes from. Backtests have the same page without a today. */
export function JournalView(props: JournalViewData) {
  const { today, mode, backtests, month, range, source, tag, whole, current, unanswered, stats, lists, sources, gaps } = props;
  const router = useRouter();
  const toast = useToast();
  const now = useNow(props.now);
  const [logging, setLogging] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [sizing, setSizing] = useState(false);
  /** What the calculator hands to the plan it starts. */
  const [sized, setSized] = useState<SizedTrade>();
  const [finding, setFinding] = useState(false);
  const { folded, open: openTotals } = useFold(whole);
  const { locked } = useCalm();
  const thisMonth = today.slice(0, 7);

  /** What the address holds, apart from the filters. */
  const place = { ...(props.view && { view: props.view }), ...(backtests && { kind: "backtest" }), ...(month !== thisMonth && { month }), ...(range !== DEFAULT_RANGE && { days: range }) };
  function go(change: { month?: string; days?: string }) {
    const next = { ...place, ...(source && { source }), ...(tag && { tag }), ...change };
    const query = new URLSearchParams(Object.entries(next).filter(([key, value]) => value !== (key === "month" ? thisMonth : key === "days" ? DEFAULT_RANGE : ""))).toString();
    router.replace(query ? `${PATH}?${query}` : PATH, { scroll: false });
  }

  const importCsv: MenuItem = { label: "Import a CSV", icon: FileUp, onSelect: () => router.push(`${PATH}/import`) };
  const listsItem: MenuItem = { label: "Accounts, instruments and rules", icon: Tags, onSelect: () => router.push(`${PATH}/lists`) };
  const playbook: MenuItem = { label: "Playbook", icon: BookMarked, onSelect: () => router.push(`${PATH}/lists?show=setups`) };
  const menu: MenuItem[] = backtests
    ? [playbook, importCsv, listsItem]
    : [playbook, { label: "Study desk", icon: GraduationCap, onSelect: () => router.push(`${PATH}?view=desk`) }, importCsv, { label: "Backtests", icon: History, onSelect: () => router.push(`${PATH}?kind=backtest`) }, listsItem, { label: "Open another day", icon: CalendarSearch, onSelect: () => setFinding(true) }];
  const list = { side: "futures_forex" as const, today, days: props.days, next: props.next, filtered: source !== "" || tag !== "" };
  const { currency, currencies } = stats;
  const filters: FilterGroup[] = [
    { key: "source", legend: "Market", options: sources.map((value) => ({ value, label: SOURCE_LABELS[value] })), value: source, none: "All markets" },
    { key: "tag", legend: "Tag", options: lists.tags.map(({ name }) => ({ value: name, label: name })), value: tag, none: "Any tag" },
    ...(currencies.length > 1 && currency ? [{ key: "currency", legend: "Currency of the stats", options: currencies.map((value) => ({ value, label: value })), value: currency }] : []),
  ];
  const ranges = [{ value: "month" as const, label: monthName(month, today) }, { value: "90" as const, label: "90 days" }, { value: "all" as const, label: "All" }];
  const period = backtests ? "all" : ranges.find((one) => one.value === range)!.label;
  const figures = locked ? (
    <section aria-label="Totals" className="px-5 desk:px-6">
      <LockedLine title={`Totals, ${period}`} />
      <FilterLine path={PATH} groups={filters} keep={place} />
    </section>
  ) : <Figures data={props} period={period} range={backtests ? null : { value: range, options: ranges, onChange: (days) => go({ days }) }} filters={filters} keep={place} gaps={gaps} />;

  const sheets = (
    <>
      <OpenDaySheet open={finding} side="futures_forex" today={today} onClose={() => setFinding(false)} />
      <TradeSheet
        open={logging}
        onClose={() => setLogging(false)}
        lists={lists}
        kind={backtests ? "backtest" : mode}
        onCreated={(id, onClock) => {
          if (!onClock || backtests) return router.push(`${PATH}/${id}`);
          // It shows on the clock where he is; its page is a press away.
          growNext(id);
          toast("Trade logged, queued for Claude's review", { action: { label: "Open", onClick: () => router.push(`${PATH}/${id}`) } });
        }}
      />
      <PlanSheet open={planning} onClose={() => setPlanning(false)} lists={lists} day={today} today={today} kind={mode} sized={sized} />
      <PositionSizeSheet
        open={sizing}
        onClose={() => setSizing(false)}
        kind={mode}
        instruments={lists.instruments}
        accountId={(mode === "paper" && lists.accounts.find((account) => account.active && account.source === "forex")?.id) || null}
        onUse={(used) => {
          setSized(used);
          setPlanning(true);
        }}
      />
    </>
  );
  const header = (
    <PageHeader
      title={SIDE_LABELS.futures_forex}
      back={backtests ? { href: PATH, label: SIDE_LABELS.futures_forex } : { href: "/track", label: "Track" }}
      backOnPhoneOnly={!backtests}
      beside={backtests ? <Badge tone="dashed" className="on-field">Backtests</Badge> : <ModeSwitch mode={mode} />}
      actions={<><SideDoor to="solana" /><Menu label="More" items={menu} /></>}
    />
  );

  if (backtests) {
    return (
      <div className="flex flex-col gap-5.5 desk:gap-6">
        {header}
        <section aria-label="Backtests" className={`${HERO} ${PRACTICE}`}>
          {figures}
          <div className="border-t border-line p-5"><Button onClick={() => setLogging(true)} className="w-full desk:w-auto">Log a trade</Button></div>
        </section>
        <Breakdowns data={stats} period="All dates" />
        <section aria-label="Days" className="flex min-w-0 flex-col gap-6"><DayList {...list} none="No backtests yet" /></section>
        {sheets}
      </div>
    );
  }

  if (props.desk) {
    return (
      <div className="flex flex-col gap-5.5 desk:gap-6">
        {header}
        <StudyDesk desk={props.desk} balances={props.balances} paper={mode === "paper"} />
        {sheets}
      </div>
    );
  }

  const { session } = current;
  const written = isPlanned(session);
  /** Shut, and nothing on it: there's no session to plan and no day to draw. */
  const shut = current.closed !== null && current.trades.length === 0;
  const open = current.trades.filter((trade) => trade.open && trade.missing.length === 0).length;
  const untimed = current.trades.filter((trade) => trade.entryAt === null).length;
  const [asked, ...more] = unanswered;

  return (
    <div className="flex flex-col gap-5.5 desk:gap-6">
      {header}

      <div className={`${HERO} ${mode === "paper" ? PRACTICE : ""}`}>
        <Balances accounts={props.balances} />
        <section aria-label="Today’s session" className={shut ? "" : "desk:grid desk:grid-cols-[minmax(300px,1fr)_minmax(0,2.3fr)] desk:grid-rows-[auto_1fr]"}>
          <div className="flex flex-col gap-3.5 p-5 pb-3.5 desk:p-6 desk:pb-3.5">
            <div className="flex min-h-6 items-center justify-between gap-3">
              <h2 className="eyebrow flex flex-wrap items-center gap-x-2.5 gap-y-1">Today’s session{mode === "paper" && <Badge tone="dashed" className="tracking-normal normal-case">Paper money</Badge>}</h2>
              {shut ? <Button variant="ghost" size="small" href={PATH} className="-my-3 -mr-3">Study desk</Button> : <SessionLink written={written} session={session} />}
            </div>
            <DayResult isToday trades={current.trades} session={session} closed={current.closed} none={current.trades.length > 0 ? "No result yet" : "No trades yet"}>
              {open > 0 && <> · <span className="mono">{open}</span> still open</>}
            </DayResult>
            <Heads recent={props.recent} trades={current.trades} />
          </div>
          {!shut && <div className="flex flex-col justify-end desk:col-start-2 desk:row-span-2 desk:row-start-1">
            <Clock trades={current.trades} news={clockEvents(props.news, props.newsFilter)} maxTrades={session.maxTrades} now={now} />
          </div>}
          <div className="flex flex-col gap-3.5 p-5 pt-3.5 desk:p-6 desk:pt-0">
            {untimed > 0 && <LeftOut><span className="mono">{untimed}</span> without a time, not on the clock</LeftOut>}
            {(session.plan || sessionLine(session) || session.screenshots.length > 0) && (
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  {session.plan && <p className="line-clamp-4 text-[0.9375rem] whitespace-pre-line wrap-anywhere">{session.plan}</p>}
                  {sessionLine(session) && <p className="text-small text-ink-2">{sessionLine(session)}</p>}
                </div>
                <ShotStack shots={session.screenshots} />
              </div>
            )}
            <div className="mt-auto grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_48px] gap-2 desk:max-w-100">
              <Button onClick={() => setLogging(true)} className="px-2!">Log a trade</Button>
              <Button variant="quiet" onClick={() => { setSized(undefined); setPlanning(true); }} className="px-2!">Add plan</Button>
              <IconButton label="Position size" onClick={() => setSizing(true)} className="size-12!" icon={<Calculator aria-hidden strokeWidth={1.8} className="size-5" />} />
            </div>
          </div>
        </section>
        {!props.empty && (folded ? <FoldedTotals period={period} onOpen={openTotals} /> : <div className="border-t border-line">{figures}</div>)}
      </div>

      {props.empty ? (
        <>
          <section aria-label="Getting started" className="glass flex flex-col gap-5 rounded-panel p-5 desk:flex-row desk:items-center desk:justify-between desk:p-6">
            <TooFew trades={0} />
            <Button variant="quiet" href={`${PATH}/import`}><FileUp aria-hidden strokeWidth={1.8} className="size-4.5" />Import a CSV</Button>
          </section>
          <div className="glass overflow-hidden rounded-panel py-1"><WrapUpRows day={whole} /></div>
        </>
      ) : (
        <CoachPanel reviews={props.reviews} day={whole} />
      )}

      <div className={`flex flex-col gap-5.5 desk:grid desk:gap-6 ${props.empty ? "" : "desk:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]"}`}>
        <div className="flex min-w-0 flex-col gap-5.5 desk:order-2 desk:gap-6">
          {asked && (
            <Section label="What happened?" title={<span className="max-desk:hidden">What happened?</span>} node="none" className="max-desk:gap-0 max-desk:[&>div:first-child]:hidden">
              <div className="flex flex-col gap-5.5">
                {[asked, ...more].map((plan) => (
                  <div key={plan.id} className="glass flex flex-col gap-2.5 rounded-panel bg-warn-soft! px-4 pb-4 pt-3.5">
                    <ListRow
                      as="div"
                      className="-mx-4 -my-1"
                      href={`${PATH}/plan/${plan.id}`}
                      chevron={false}
                      leading={<LevelTile direction={plan.direction} plan />}
                      title={<><span className="desk:hidden">What happened to </span>{tradeName(plan, "this planned trade")}<span className="desk:hidden">?</span></>}
                      subtitle={[shortDate(plan.day), plan.entryPrice && `entry ${plan.entryPrice}`, `was ${PLAN_STATUS_LABELS[plan.status].toLowerCase()}`].filter(Boolean).join(" · ")}
                    />
                    <PlanStatusButtons plan={plan} lists={lists} ask />
                  </div>
                ))}
              </div>
            </Section>
          )}
          <NewsCard news={props.news} filter={props.newsFilter} weekStart={props.weekStart} now={now} accounts={props.propAccounts} />
        </div>
        {!props.empty && (
          <div className="min-w-0">
            <Days {...list} whole={whole} currency={currency} month={month} weekStart={props.weekStart} onMonth={(next) => go({ month: next })} />
          </div>
        )}
      </div>
      {currency && <LastTrades compare={props.recent.compare} currency={currency} />}
      <Breakdowns data={stats} period={period} />
      {sheets}
    </div>
  );
}

function SessionLink({ written, session }: { written: boolean; session: JournalViewData["current"]["session"] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" size="small" aria-label={written ? "Edit session" : "Plan the session"} onClick={() => setOpen(true)} className="-my-3 -mr-3">{written ? "Edit" : "Plan it"}</Button>
      <SessionSheet open={open} onClose={() => setOpen(false)} session={session} />
    </>
  );
}

type FiguresProps = {
  data: JournalViewData;
  period: string;
  /** Null: there is nothing to pick. */
  range: { value: StatsRange; options: { value: StatsRange; label: string }[]; onChange: (range: StatsRange) => void } | null;
  filters: FilterGroup[];
  keep: Record<string, string>;
  gaps: JournalViewData["gaps"];
};

/** What the trades of a period came to: the net and the way there, then the rates once there are enough. */
function Figures({ data: { stats: { stats, currency }, current, backtests }, period, range, filters, keep, gaps }: FiguresProps) {
  const [listing, setListing] = useState(false);
  const { overall, curve } = stats;
  const { calm, hidden } = useCalm();
  const rules = rulesOf(stats.byRules);
  const lead = useLead({ marked: rules.marked, r: overall.totalR });
  const winRate = useWinRate(overall);
  const inR = overall.totalR !== null && lead !== "r" && lead !== "money";
  const some = currency !== null && overall.trades > 0;
  return (
    <section aria-label="Totals" className="desk:grid desk:grid-cols-[minmax(300px,1fr)_minmax(0,2.3fr)]">
      <div className="flex flex-col gap-3.5 p-5 pb-0 desk:pb-6 desk:pl-6">
        <div className="flex gap-2">
          <div className="min-w-0 flex-1">{range && <SegmentedControl small name="stats-range" legend="Stats for" hideLegend options={range.options} value={range.value} onChange={range.onChange} />}</div>
          <FilterButton path={PATH} groups={filters} keep={keep} />
        </div>
        <FilterLine path={PATH} groups={filters} keep={keep} />
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 desk:flex-col">
          <div>
            <h2 className="eyebrow">{lead === "money" ? "Net" : lead === "r" ? "R" : "Rules"}, {period}</h2>
            {some ? <div className="mt-2"><Lead {...rules} r={overall.totalR} sum={{ minor: overall.net, currency }} none={<p className="text-lg font-medium">Rules not checked yet</p>} className="text-[1.75rem] desk:text-[2rem]" /></div> : <p className="mt-1 text-lg font-medium text-ink-2">No results</p>}
          </div>
          {some && (
            <p className="text-small text-right text-ink-2 desk:text-left">
              <span className="mono">{overall.trades}</span> {overall.trades === 1 ? "trade" : "trades"}
              {inR && <> · <span className="mono">{shortR(overall.totalR!)}</span></>}
              {!hidden && lead !== "money" && <> · <Pnl minor={overall.net} currency={currency} /></>}
              {overall.pips !== null && <><br className="desk:hidden" /><span className="max-desk:hidden"> · </span><span className="mono">{formatPips(overall.pips)}</span> in forex</>}
            </p>
          )}
        </div>
      </div>
      {some && <div className="mt-1 flex flex-col justify-end desk:col-start-2 desk:row-span-2 desk:row-start-1"><NetSteps curve={curve} currency={currency} results={hidden ? stats.results : undefined} /></div>}
      <div className="flex flex-col gap-3.5 p-5 pt-2.5 desk:pt-0 desk:pl-6">
        {some && (overall.trades < calm.ratesFrom ? (
          <TooFew trades={overall.trades} />
        ) : (
          <Rates
            rates={[
              { label: "Win rate", note: `${overall.wins} of ${overall.trades}`, figure: winRate },
              { label: "Average", note: "a trade", figure: overall.avgR === null ? "–" : shortR(overall.avgR) },
              ...(hidden ? [] : [{ label: "Expect", note: "a trade", figure: overall.expectancy === null ? "–" : formatPnl(Math.round(overall.expectancy), currency) }]),
            ]}
          />
        ))}
        {/* Today has one of its own above, once it has a result. */}
        {some && (backtests || !current.trades.some((trade) => trade.netMinor !== null)) && <MoneyToggle className="-my-2 -ml-3.5 self-start" />}
        {gaps.length > 0 && <LeftOut onClick={() => setListing(true)}><span className="mono">{gaps.length}</span> {gaps.length === 1 ? "needs" : "need"} details, not counted</LeftOut>}
        {stats.open > 0 && <LeftOut><span className="mono">{stats.open}</span> without a P&L, not counted</LeftOut>}
      </div>
      <Sheet open={listing} onClose={() => setListing(false)} title="Trades that need details" intro="They count once they have them.">
        <ListGroup label="Trades that need details">
          {gaps.map((gap) => <ListRow key={gap.id} href={`${PATH}/${gap.id}`} title={gap.name} subtitle={`${shortDate(gap.day)} · needs ${gap.missing.map((one) => DETAIL_LABELS[one]).join(", ")}`} />)}
        </ListGroup>
      </Sheet>
    </section>
  );
}
