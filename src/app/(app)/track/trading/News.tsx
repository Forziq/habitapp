"use client";

import { CalendarOff, ExternalLink, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useOptimistic, useState, useTransition, type ReactNode } from "react";
import { Badge } from "@/components/Badge";
import { useCalm } from "@/components/Calm";
import { Button } from "@/components/Button";
import { Chip } from "@/components/Chip";
import { IconButton } from "@/components/IconButton";
import { ListRow } from "@/components/ListGroup";
import { Section } from "@/components/Section";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { hoursAndMinutes, instantParts, relativeDay, timeAgo } from "@/lib/dates";
import type { WeekStart } from "@/lib/day";
import { dayNews, everything, inView, NEWS_CURRENCIES, NEWS_IMPACT_LABELS, NEWS_IMPACTS, NEWS_TYPE_LABELS, NEWS_TYPES, NEWS_VIEW_LABELS, NEWS_VIEWS, passes, type NewsEvent, type NewsFilter, type NewsImpact, type NewsView } from "@/lib/news";
import { RULE_LABELS, roomToday, shortMoney, STAGE_LABELS } from "@/lib/prop-firm";
import type { ClockEvent } from "@/lib/trade-charts";
import { updateSettings } from "@/server/actions/settings";
import type { News as StoredNews } from "@/server/services/news";
import type { PracticeAccount } from "@/server/services/practice";
import type { PropAccount } from "@/server/services/prop-firms";
import { AttemptBadge } from "./AttemptBadge";
import { LevelBar } from "./charts/Account";
import { ImpactMark } from "./charts/marks";

const MINUTE_MS = 60_000;
/** Longer ahead than this, the time alone says enough. */
const SOON_MINUTES = 12 * 60;
/** How many events the page itself shows on desktop. */
const ON_PAGE = 3;

function ImpactIcon({ impact, className = "size-4.5" }: { impact: NewsImpact; className?: string }) {
  return impact === "holiday" ? <CalendarOff aria-hidden strokeWidth={1.8} className={`text-ink-2 ${className}`} /> : <ImpactMark impact={impact} className={className} />;
}

const forexFactory = (date: string) => {
  const [month, day] = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`)).toLowerCase().split(" ");
  return `https://www.forexfactory.com/calendar?day=${month}${day}.${date.slice(0, 4)}`;
};

/** The events the clock can place: those with a set time that Egor's filter lets through. */
export function clockEvents(news: StoredNews, filter: NewsFilter): ClockEvent[] {
  return news.events.flatMap((event) => (event.time !== null && event.impact !== "holiday" && passes(event, filter) ? [{ title: event.title, at: Date.parse(event.at), impact: event.impact }] : []));
}

/** What is next, and how much room each prop firm account has left. The whole calendar is a press away. */
export function NewsCard({ news, filter: saved, weekStart, now, accounts }: { news: StoredNews; filter: NewsFilter; weekStart: WeekStart; now: number; accounts: (PropAccount | PracticeAccount)[] }) {
  const toast = useToast();
  const [, start] = useTransition();
  const [filter, showFilter] = useOptimistic(saved);
  const [open, setOpen] = useState(false);
  const today = instantParts(new Date(now).toISOString()).date;
  const wanted = news.events.filter((event) => passes(event, filter));
  const { next, holidays, listed: ofToday } = dayNews(wanted, today, now);
  const listed = ofToday.slice(0, ON_PAGE);

  function apply(chosen: NewsFilter) {
    start(async () => {
      showFilter(chosen);
      const result = await updateSettings({ newsFilter: chosen });
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  const name = accounts.length > 0 ? "Room and news" : "News";
  return (
    <Section label={name} node="filled" aside={<Button variant="ghost" size="small" onClick={() => setOpen(true)} className="on-field -my-3 -mr-3">All news</Button>}>
      <ul aria-label={name} className="glass overflow-hidden rounded-panel py-1">
        {accounts.map((account) => <RoomRow key={account.id} account={account} />)}
        {holidays.length > 0 && <HolidayRow holidays={holidays} />}
        {listed.map((event, i) => <NewsRow key={`${event.at} ${event.title}`} event={event} now={now} next={event === next} className={i > 0 ? "max-desk:hidden" : ""} />)}
        {listed.length + holidays.length === 0 && (
          <li className="border-t border-line px-(--row-x) py-3 first:border-t-0">
            <p className="font-medium">{news.fetchedAt === null ? "The calendar hasn’t come in yet" : "No news today"}</p>
            {news.fetchedAt !== null && <NextLine next={next} today={today} />}
          </li>
        )}
      </ul>
      <NewsSheet open={open} onClose={() => setOpen(false)} news={news} wanted={wanted} filter={filter} onApply={apply} weekStart={weekStart} now={now} today={today} next={next} />
    </Section>
  );
}

/** Today's bank holidays in one row: the banks of each currency that are shut. */
function HolidayRow({ holidays }: { holidays: NewsEvent[] }) {
  return (
    <ListRow
      leading={<span className="grid size-10 place-items-center rounded-field bg-row"><ImpactIcon impact="holiday" /></span>}
      title="Bank holiday"
      subtitle={[...new Set(holidays.map(({ currency }) => currency))].join(" · ")}
      after={<span className="text-small shrink-0 text-ink-2">All day</span>}
    />
  );
}

function NextLine({ next, today }: { next: NewsEvent | undefined; today: string }) {
  return <p className="text-small mt-0.5 text-ink-2">{next ? <>Next: {next.title}, {relativeDay(next.date, today)} <span className="mono">{next.time}</span></> : "Your filter leaves nothing else this week."}</p>;
}

/** What an account with a firm's rules can still lose today, as a bar down to its limit. */
function RoomRow({ account }: { account: PropAccount | PracticeAccount }) {
  const { id, name, currency, stops } = account;
  const { locked } = useCalm();
  const practice = "practice" in account;
  const status = practice ? account.attempt.stage.status : account.status;
  const { left, rule } = practice ? account.room : roomToday(account.status);
  /** Passed, failed or stopped: there's nothing left to lose, so there's no figure. */
  const resting = practice && account.attempt.state !== "running" && account.attempt.state !== "paused";
  const whole = rule === "daily_loss" ? status.daily!.limit : practice ? account.stage.maxLoss.limit : account.rules.drawdownMinor;
  // Until the wrap-up in full losses, and without how far the target is or that it was made.
  const losses = stops && stops.today;
  const made = locked && (practice ? account.attempt.state === "passed" : account.status.reached && !account.status.broken);
  return (
    <li className="border-t border-line first:border-t-0">
      <Link href={`/track/trading/account/${id}`} className="flex flex-col gap-2 px-(--row-x) py-3 -outline-offset-2 hover:bg-row">
        <span className="flex items-start justify-between gap-3">
          <span className="min-w-0">
            <span className="block font-medium wrap-anywhere">{name}</span>
            <span className="text-small block text-ink-2">{status.target && !locked ? <><span className="mono">{Math.floor(status.target.part * 100)}%</span> of the target</> : practice ? account.attempt.stage.name : STAGE_LABELS[account.stage]}</span>
            <span className="mt-1 flex flex-wrap gap-1.5 empty:hidden">
              {practice ? <><Badge tone="dashed">Practice</Badge>{!made && account.attempt.state !== "running" && <AttemptBadge state={account.attempt.state} />}</> : !made && <StateBadge status={account.status} />}
            </span>
          </span>
          {!resting && (
            <span className="shrink-0 text-right">
              <span className={`mono block font-medium ${left === 0 && !practice ? "text-danger" : ""}`}>{!locked ? shortMoney(left, currency) : left === 0 ? "None" : (losses ?? `${Math.round((left / whole) * 100)}%`)}</span>
              <span className="text-small block text-ink-2">{!locked || left === 0 ? `to the ${rule === "drawdown" ? "floor" : "daily limit"}` : losses === null ? "of the limit left" : `full ${losses === 1 ? "loss" : "losses"} left`}</span>
            </span>
          )}
        </span>
        {!resting && <span aria-hidden className="block"><LevelBar part={left / whole} label="" /></span>}
      </Link>
    </li>
  );
}

/** A broken rule, or the target made. Nothing in between. */
export function StateBadge({ status }: { status: PropAccount["status"] }) {
  if (status.broken) return <Badge tone="danger">{RULE_LABELS[status.broken.rule].replace(/^./, (letter) => letter.toUpperCase())} broken</Badge>;
  return status.reached ? <Badge tone="good">Target reached</Badge> : null;
}

type SheetProps = { open: boolean; onClose: () => void; news: StoredNews; wanted: NewsEvent[]; filter: NewsFilter; onApply: (filter: NewsFilter) => void; weekStart: WeekStart; now: number; today: string; next: NewsEvent | undefined };

/** The whole calendar through Egor's filter: a day, or the week with today first and then back through it. */
function NewsSheet({ open, onClose, news, wanted, filter, onApply, weekStart, now, today, next }: SheetProps) {
  const [picked, setPicked] = useState<NewsView | null>(null);
  const [filtering, setFiltering] = useState(false);
  const view = picked ?? filter.view;
  const shown = wanted.filter((event) => inView(event, view, today, weekStart));
  const days = [...new Set(shown.map((event) => event.date))];
  const ordered = [...days.filter((date) => date >= today), ...days.filter((date) => date < today).reverse()];
  return (
    <Sheet open={open} onClose={onClose} title="News">
      <div className="flex flex-col gap-4">
        <div className="flex gap-2">
          <div className="min-w-0 flex-1">
            <SegmentedControl small name="news-view" legend="Which news" hideLegend options={NEWS_VIEWS.map((value) => ({ value, label: NEWS_VIEW_LABELS[value] }))} value={view} onChange={setPicked} />
          </div>
          <IconButton label="Filter" onClick={() => setFiltering(true)} icon={<SlidersHorizontal aria-hidden strokeWidth={1.8} className="size-5" />} />
        </div>
        {shown.length === 0 ? (
          <div className="rounded-row bg-fill px-4 py-3.5">
            <p className="font-medium">{news.fetchedAt === null ? "The calendar hasn’t come in yet" : `Nothing ${view === "week" ? "this week" : view}`}</p>
            {news.fetchedAt !== null && <NextLine next={next} today={today} />}
          </div>
        ) : (
          ordered.map((date) => (
            <div key={date} className="flex flex-col gap-1.5">
              {view === "week" && <h3 className="text-small font-medium text-ink-2">{relativeDay(date, today)}</h3>}
              <ul aria-label={`News ${relativeDay(date, today)}`} className="overflow-hidden rounded-row bg-fill [--row-x:12px]">
                {shown.filter((event) => event.date === date).map((event) => <NewsRow key={`${event.at} ${event.currency} ${event.title}`} event={event} now={now} next={event === next} />)}
              </ul>
            </div>
          ))
        )}
        <p className="text-small flex flex-wrap items-center justify-between gap-x-3 text-ink-2">
          <a href={forexFactory(ordered[0] ?? today)} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5 font-medium text-accent">
            Results on Forex Factory<ExternalLink aria-hidden strokeWidth={1.8} className="size-4" />
          </a>
          {news.fetchedAt && <span>Updated {timeAgo(news.fetchedAt, now)}</span>}
        </p>
      </div>
      <FilterSheet open={filtering} filter={filter} onApply={(chosen) => { setFiltering(false); setPicked(null); onApply(chosen); }} onClose={() => setFiltering(false)} />
    </Sheet>
  );
}

function NewsRow({ event, now, next, className }: { event: NewsEvent; now: number; next: boolean; className?: string }) {
  const minutes = Math.ceil((Date.parse(event.at) - now) / MINUTE_MS);
  const past = event.time !== null && minutes <= 0;
  const figures: [string, string][] = [...(event.forecast ? [["forecast", event.forecast] as [string, string]] : []), ...(event.previous ? [["last", event.previous] as [string, string]] : [])];
  const line: ReactNode = (
    <>
      <span className="font-medium text-ink">{event.currency}</span>
      {figures.map(([name, value]) => <span key={name}> · {name} <span className="mono">{value}</span></span>)}
    </>
  );
  return (
    <ListRow
      className={className}
      leading={<span className="grid size-10 place-items-center rounded-field bg-row"><ImpactIcon impact={event.impact} /></span>}
      title={<><span className="sr-only">{event.impact === "holiday" ? "Holiday" : `${NEWS_IMPACT_LABELS[event.impact]} impact`}: </span><span className={past ? "font-normal text-ink-2" : ""}>{event.title}</span></>}
      subtitle={line}
      after={
        <span className="flex shrink-0 flex-col items-end gap-1">
          <span className={event.time ? "mono font-medium" : "text-small text-ink-2"}>{event.time ?? (event.tentative ? "Tentative" : "All day")}</span>
          {next && minutes <= SOON_MINUTES ? <Badge tone="accent" figure>in {hoursAndMinutes(minutes)}</Badge> : past && <span className="text-small text-ink-2">out</span>}
        </span>
      }
    />
  );
}

/** The same choices as Forex Factory's filter. Nothing changes until it's applied. */
function FilterSheet({ open, filter, onApply, onClose }: { open: boolean; filter: NewsFilter; onApply: (filter: NewsFilter) => void; onClose: () => void }) {
  const [chosen, setChosen] = useState(filter);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setChosen(filter);
  }
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Filter the news"
      primaryAction={{ label: "Apply filter", onClick: () => onApply(chosen) }}
      secondaryAction={{ label: "Show everything", onClick: () => onApply(everything(chosen.view)) }}
    >
      <div className="flex flex-col gap-5">
        <Choices
          legend="Expected impact"
          options={NEWS_IMPACTS}
          chosen={chosen.impacts}
          onChange={(impacts) => setChosen({ ...chosen, impacts })}
          label={(impact) => <><ImpactIcon impact={impact} className="size-4" />{NEWS_IMPACT_LABELS[impact]}</>}
        />
        <Choices legend="Event types" options={NEWS_TYPES} chosen={chosen.types} onChange={(types) => setChosen({ ...chosen, types })} label={(type) => NEWS_TYPE_LABELS[type]} />
        <Choices legend="Currencies" options={NEWS_CURRENCIES} chosen={chosen.currencies} onChange={(currencies) => setChosen({ ...chosen, currencies })} label={(currency) => currency} />
        <SegmentedControl name="news-default-view" legend="Default view" options={NEWS_VIEWS.map((value) => ({ value, label: NEWS_VIEW_LABELS[value] }))} value={chosen.view} onChange={(view) => setChosen({ ...chosen, view })} />
      </div>
    </Sheet>
  );
}

/** Any number of chips, with All and None beside their name. */
function Choices<T extends string>({ legend, options, chosen, onChange, label }: { legend: string; options: readonly T[]; chosen: T[]; onChange: (chosen: T[]) => void; label: (option: T) => React.ReactNode }) {
  const set = (option: T) => onChange(options.filter((one) => (one === option ? !chosen.includes(one) : chosen.includes(one))));
  return (
    <div role="group" aria-label={legend}>
      <div className="flex items-center justify-between gap-3">
        <p aria-hidden className="text-field-label">{legend}</p>
        <span className="-mr-3 flex">
          <Button variant="ghost" size="small" aria-label={`All: ${legend.toLowerCase()}`} onClick={() => onChange([...options])}>All</Button>
          <Button variant="ghost" size="small" aria-label={`None: ${legend.toLowerCase()}`} onClick={() => onChange([])}>None</Button>
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => <Chip key={option} selected={chosen.includes(option)} onClick={() => set(option)}>{label(option)}</Chip>)}
      </div>
    </div>
  );
}
