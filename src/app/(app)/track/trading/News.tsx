"use client";

import { CalendarOff, ExternalLink, SlidersHorizontal } from "lucide-react";
import { useOptimistic, useState, useTransition } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Chip } from "@/components/Chip";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Section } from "@/components/Section";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { useNow } from "@/components/useClock";
import { useToast } from "@/components/Toast";
import { hoursAndMinutes, instantParts, relativeDay, timeAgo } from "@/lib/dates";
import type { WeekStart } from "@/lib/day";
import { everything, inView, NEWS_CURRENCIES, NEWS_IMPACT_LABELS, NEWS_IMPACTS, NEWS_TYPE_LABELS, NEWS_TYPES, NEWS_VIEW_LABELS, NEWS_VIEWS, passes, type NewsEvent, type NewsFilter, type NewsImpact, type NewsView } from "@/lib/news";
import { updateSettings } from "@/server/actions/settings";
import type { News as StoredNews } from "@/server/services/news";

const MINUTE_MS = 60_000;
/** Longer ahead than this, the time alone says enough. */
const SOON_MINUTES = 12 * 60;

const BARS: Record<Exclude<NewsImpact, "holiday">, { filled: number; colour: string }> = {
  high: { filled: 3, colour: "fill-danger" },
  medium: { filled: 2, colour: "fill-warn" },
  low: { filled: 1, colour: "fill-ink-2" },
};

/** How much an event tends to move the market: one to three bars, so it doesn't rest on the colour. */
function ImpactIcon({ impact, className = "size-5" }: { impact: NewsImpact; className?: string }) {
  if (impact === "holiday") return <CalendarOff aria-hidden strokeWidth={1.8} className={`text-ink-2 ${className}`} />;
  const { filled, colour } = BARS[impact];
  return (
    <svg viewBox="0 0 20 20" aria-hidden className={className}>
      {[0, 1, 2].map((bar) => <rect key={bar} x={2 + bar * 6} y={12 - bar * 5} width={4} height={6 + bar * 5} rx={1.5} className={bar < filled ? colour : "fill-track"} />)}
    </svg>
  );
}

const forexFactory = (date: string) => {
  const [month, day] = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`)).toLowerCase().split(" ");
  return `https://www.forexfactory.com/calendar?day=${month}${day}.${date.slice(0, 4)}`;
};

/** What can move the market, through Egor's filter: the day first, tomorrow or the week a press away. */
export function News({ news, filter: saved, weekStart, now: serverNow }: { news: StoredNews; filter: NewsFilter; weekStart: WeekStart; now: number }) {
  const toast = useToast();
  const now = useNow(serverNow);
  const [, start] = useTransition();
  const [filter, showFilter] = useOptimistic(saved);
  const [picked, setPicked] = useState<NewsView | null>(null);
  const [filtering, setFiltering] = useState(false);
  const view = picked ?? filter.view;
  const today = instantParts(new Date(now).toISOString()).date;
  const wanted = news.events.filter((event) => passes(event, filter));
  const shown = wanted.filter((event) => inView(event, view, today, weekStart));
  const next = wanted.find((event) => event.time !== null && Date.parse(event.at) > now);
  const days = [...new Set(shown.map((event) => event.date))];

  function apply(chosen: NewsFilter) {
    setFiltering(false);
    setPicked(null);
    start(async () => {
      showFilter(chosen);
      const result = await updateSettings({ newsFilter: chosen });
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  return (
    <Section
      label="News"
      aside={
        <Button variant="ghost" size="small" onClick={() => setFiltering(true)} className="-my-3 -mr-3">
          <SlidersHorizontal aria-hidden strokeWidth={1.8} className="size-4.5" />Filter
        </Button>
      }
    >
      <SegmentedControl name="news-view" legend="Which news" hideLegend options={NEWS_VIEWS.map((value) => ({ value, label: NEWS_VIEW_LABELS[value] }))} value={view} onChange={setPicked} />
      {shown.length === 0 ? (
        <Card className="p-5">
          <p className="font-medium">{news.fetchedAt === null ? "The calendar hasn’t come in yet" : `Nothing ${view === "week" ? "this week" : view}`}</p>
          {news.fetchedAt !== null && (
            <p className="text-small mt-0.5 text-ink-2">{next ? <>Next: {next.title}, {relativeDay(next.date, today)} <span className="mono">{next.time}</span></> : "Your filter leaves nothing else this week."}</p>
          )}
        </Card>
      ) : (
        days.map((date) => (
          <div key={date} className="flex flex-col gap-1.5">
            {view === "week" && <h3 className="text-small px-1 font-medium text-ink-2">{relativeDay(date, today)}</h3>}
            <ListGroup label={`News ${relativeDay(date, today)}`}>
              {shown.filter((event) => event.date === date).map((event) => <NewsRow key={`${event.at} ${event.currency} ${event.title}`} event={event} now={now} next={event === next} />)}
            </ListGroup>
          </div>
        ))
      )}
      <p className="text-small flex flex-wrap items-center justify-between gap-x-3 px-1 text-ink-2">
        <a href={forexFactory(days[0] ?? today)} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5 font-medium text-accent">
          Results on Forex Factory<ExternalLink aria-hidden strokeWidth={1.8} className="size-4" />
        </a>
        {news.fetchedAt && <span>Updated {timeAgo(news.fetchedAt, now)}</span>}
      </p>
      <FilterSheet open={filtering} filter={filter} onApply={apply} onClose={() => setFiltering(false)} />
    </Section>
  );
}

function NewsRow({ event, now, next }: { event: NewsEvent; now: number; next: boolean }) {
  const minutes = Math.ceil((Date.parse(event.at) - now) / MINUTE_MS);
  const past = event.time !== null && minutes <= 0;
  const figures = [event.forecast && ["forecast", event.forecast], event.previous && ["last", event.previous]].filter((one) => !!one);
  return (
    <ListRow
      leading={<span className="grid size-10 place-items-center rounded-field bg-row"><ImpactIcon impact={event.impact} /></span>}
      title={<><span className="sr-only">{event.impact === "holiday" ? "Holiday" : `${NEWS_IMPACT_LABELS[event.impact]} impact`}: </span><span className={past ? "font-normal text-ink-2" : ""}>{event.title}</span></>}
      subtitle={
        <>
          <span className="font-medium text-ink">{event.currency}</span>
          {figures.map(([name, value]) => <span key={name}> · {name} <span className="mono">{value}</span></span>)}
        </>
      }
      after={
        <span className="flex shrink-0 flex-col items-end gap-1">
          <span className={event.time ? "mono font-medium" : "text-small text-ink-2"}>{event.time ?? (event.tentative ? "Tentative" : "All day")}</span>
          {next && minutes <= SOON_MINUTES ? <Badge tone="accent">in {hoursAndMinutes(minutes)}</Badge> : past && <span className="text-small text-ink-2">out</span>}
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
          label={(impact) => <><ImpactIcon impact={impact} className="size-4.5" />{NEWS_IMPACT_LABELS[impact]}</>}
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
