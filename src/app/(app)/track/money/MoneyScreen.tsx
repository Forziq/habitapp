"use client";

import { ArrowDownLeft, CalendarDays, ChevronLeft, ChevronRight, FileDown, FileUp, List, ReceiptText, Repeat, Split } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Chip } from "@/components/Chip";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Menu } from "@/components/Menu";
import { MonthCalendar } from "@/components/MonthCalendar";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { ToneSquare } from "@/components/TonePicker";
import { useOpenKey } from "@/components/useSheetDialog";
import { monthName, relativeDay, weekdayName } from "@/lib/dates";
import { addDays } from "@/lib/day";
import { formatEntry, formatMoney, MONEY_KIND_LABELS } from "@/lib/money";
import type { MoneyView } from "@/server/queries";
import type { EntryItem } from "@/server/services/money";
import { AskCategories, CategoryIcon, WhereItWent } from "./categories";
import { EntrySheet } from "./EntrySheet";
import { ExportSheet } from "./ExportSheet";
import { PaceChart, PaceFinding, SixMonths } from "./MonthCharts";
import { AddScreenshot, WaitingScreenshots } from "./Screenshots";
import { ProfitCard } from "./ProfitCard";
import { BigAmount } from "./shared";
import { SplitSheet } from "./SplitSheet";

const PATH = "/track/money";

const nameOf = (entry: EntryItem) => entry.note || MONEY_KIND_LABELS[entry.kind];
const dayName = (date: string, today: string) => (date === addDays(today, -1) ? "Yesterday" : relativeDay(date, today));
const spentIn = (entries: EntryItem[], currency: string) => entries.reduce((sum, entry) => (entry.kind === "expense" && entry.currency === currency ? sum + entry.amountMinor : sum), 0);

function pathTo(month: string | null, list: number | null): string {
  const query = new URLSearchParams({ ...(month && { month }), ...(list !== null && { list: String(list) }) }).toString();
  return query ? `${PATH}?${query}` : PATH;
}

/** One month of money: what went against last month, on what, and on which days. The chips narrow all of it to one list. */
export function MoneyScreen(props: MoneyView) {
  const { today, month, previous, lists, chosen, usualList, renewsSoon, suggested, entries, currency, categories, choices, months, shots, profit, splits } = props;
  const router = useRouter();
  const [sheet, setSheet] = useState<{ entry?: EntryItem } | null>(null);
  const [exporting, setExporting] = useState(false);
  const exportKey = useOpenKey(exporting);
  const [splitting, setSplitting] = useState(false);
  const asked = month === today.slice(0, 7) ? null : month;
  const open = (entry: EntryItem) => setSheet({ entry });

  return (
    <div className="flex flex-col gap-6 desk:max-w-280">
      <PageHeader
        title="Money"
        back={{ href: "/track", label: "Track" }}
        actions={
          <Menu
            label="Lists, splits, subscriptions, import and export"
            items={[
              { label: "Lists", icon: List, onSelect: () => router.push(`${PATH}/lists`) },
              { label: "Splits", icon: Split, onSelect: () => router.push(`${PATH}/splits`) },
              { label: "Subscriptions", icon: Repeat, onSelect: () => router.push(`${PATH}/subscriptions`) },
              { label: "Import a statement", icon: FileUp, onSelect: () => router.push(`${PATH}/import`) },
              { label: "Export", icon: FileDown, onSelect: () => setExporting(true) },
            ]}
          />
        }
      />

      <Hero {...props} onAdd={() => setSheet({})} onSplit={() => setSplitting(true)} />
      {profit?.card && <ProfitCard today={today} card={profit.card} choices={profit.choices} yearGoals={profit.yearGoals} />}
      <WaitingScreenshots shots={shots} />
      <AskCategories entries={entries} choices={choices} onOpen={open} />
      <ListChips lists={lists} chosen={chosen?.id ?? null} month={asked} />

      {/* Phone: where it went, the days, six months. Desktop: the days beside the other two. */}
      <div className="flex flex-col gap-6 desk:grid desk:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] desk:items-start">
        <div className="contents desk:flex desk:min-w-0 desk:flex-col desk:gap-6">
          <WhereItWent key={`${month} ${chosen?.id}`} shares={categories} currency={currency} before={monthName(previous, today)} />
          <div className="max-desk:order-3"><SixMonths months={months} today={today} currency={currency} /></div>
        </div>
        <div className="contents desk:flex desk:min-w-0 desk:flex-col desk:gap-6">
          <Days {...props} onOpen={open} onMonth={(next) => router.push(pathTo(next === today.slice(0, 7) ? null : next, chosen?.id ?? null), { scroll: false })} />
          {suggested > 0 && (
            <ListGroup label="Suggested subscriptions" className="max-desk:order-4">
              <ListRow href={`${PATH}/subscriptions`} leading={<Tile><Repeat aria-hidden strokeWidth={1.8} className="size-5" /></Tile>} title={`${suggested} ${suggested === 1 ? "payment looks" : "payments look"} like a subscription`} />
            </ListGroup>
          )}
          {renewsSoon.length > 0 && (
            <Section label="Renews soon" className="max-desk:order-4">
              <ListGroup label="Renews soon">
                {renewsSoon.map((one) => (
                  <ListRow
                    key={one.id}
                    href={`${PATH}/subscriptions`}
                    chevron={false}
                    leading={<Tile><Repeat aria-hidden strokeWidth={1.8} className="size-5" /></Tile>}
                    title={one.name}
                    subtitle={relativeDay(one.nextRenewal, today)}
                    after={<Amount>{formatMoney(one.amountMinor, one.currency)}</Amount>}
                  />
                ))}
              </ListGroup>
            </Section>
          )}
        </div>
      </div>

      <EntrySheet open={sheet !== null} onClose={() => setSheet(null)} today={today} lists={lists} usualList={usualList} categories={choices} entry={sheet?.entry} />
      <SplitSheet open={splitting} onClose={() => setSplitting(false)} {...splits} />
      <ExportSheet key={exportKey} open={exporting} onClose={() => setExporting(false)} today={today} lists={lists} list={usualList} />
    </div>
  );
}

/** What was spent and how that compares, with the two ways to add to it and the split calculator. */
function Hero({ today, month, previous, next, chosen, currency, total, others, pace, paceBefore, onAdd, onSplit }: MoneyView & { onAdd: () => void; onSplit: () => void }) {
  const list = chosen?.id ?? null;
  const current = month === today.slice(0, 7);
  const before = monthName(previous, today);
  const chevron = "size-5";
  return (
    <Card as="section" hero aria-label={`Spent in ${monthName(month, today)}`} className="flex flex-col gap-4 p-5 desk:p-8">
      <div className="flex flex-col gap-4 desk:grid desk:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] desk:items-center desk:gap-10">
        <div className="flex flex-col gap-3">
          <div className="-mx-2 -mt-2 flex items-center justify-between gap-2 desk:justify-start">
            <IconButton variant="plain" label={before} href={pathTo(previous, list)} icon={<ChevronLeft aria-hidden strokeWidth={1.8} className={chevron} />} />
            <h2 className="eyebrow text-center text-ink-2!">Spent in {monthName(month, today)}</h2>
            {next ? (
              <IconButton variant="plain" label={monthName(next, today)} href={next === today.slice(0, 7) ? pathTo(null, list) : pathTo(next, list)} icon={<ChevronRight aria-hidden strokeWidth={1.8} className={chevron} />} />
            ) : (
              <IconButton variant="plain" label="Next month" disabled onClick={() => {}} icon={<ChevronRight aria-hidden strokeWidth={1.8} className={chevron} />} />
            )}
          </div>
          <div>
            <BigAmount amount={formatMoney(total.expense, currency)} />
            {total.income > 0 && <p className="text-sm text-ink-2"><span className="mono">{formatMoney(total.income, currency)}</span> came in</p>}
            {others.map((sum) => (
              <p key={sum.currency} className="text-small text-ink-2">
                Also {sum.expense > 0 && <><span className="mono">{formatMoney(sum.expense, sum.currency)}</span> spent</>}
                {sum.expense > 0 && sum.income > 0 && ", "}
                {sum.income > 0 && <><span className="mono">{formatMoney(sum.income, sum.currency)}</span> in</>}
              </p>
            ))}
          </div>
          <PaceFinding pace={pace} paceBefore={paceBefore} before={before} current={current} currency={currency} />
        </div>
        {total.expense > 0 && <div><PaceChart pace={pace} paceBefore={paceBefore} month={monthName(month, today)} before={before} currency={currency} /></div>}
      </div>
      <div className="flex flex-wrap gap-2.5">
        <AddScreenshot />
        <Button variant="quiet" onClick={onAdd} className="max-desk:flex-1">Type one in</Button>
        <Button variant="quiet" onClick={onSplit} className="max-desk:flex-1"><Split aria-hidden strokeWidth={1.8} className="size-4.5" />Split</Button>
      </div>
    </Card>
  );
}

/** How dark a day is: against the month's other days, so one big one doesn't leave the rest blank. */
function shades(totals: number[]): (minor: number) => 1 | 2 | 3 | 4 | undefined {
  const sorted = totals.filter((minor) => minor > 0).sort((a, b) => a - b);
  const steps = [0.4, 0.7, 0.9].map((part) => sorted[Math.floor(part * sorted.length)]);
  return (minor) => (minor <= 0 ? undefined : ((1 + steps.filter((step) => minor >= step).length) as 1 | 2 | 3 | 4));
}

/** The month's days, darker where more went, and what is in the one that's picked. Or all of them as a list. */
function Days({ today, month, weekStart, entries, currency, renewals, onOpen, onMonth }: MoneyView & { onOpen: (entry: EntryItem) => void; onMonth: (month: string) => void }) {
  const [asList, setAsList] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const name = monthName(month, today);
  const dates = [...new Set(entries.map((entry) => entry.date))];
  const selected = picked?.startsWith(month) ? picked : month === today.slice(0, 7) && (dates.includes(today) || dates.length === 0) ? today : (dates[0] ?? `${month}-01`);
  const spentOn = (date: string) => spentIn(entries.filter((entry) => entry.date === date), currency);
  const shade = shades(dates.map(spentOn));
  const byWeekday = new Map<string, number>();
  for (const date of dates) byWeekday.set(weekdayName(date), (byWeekday.get(weekdayName(date)) ?? 0) + spentOn(date));
  const [dearest] = [...byWeekday].sort((a, b) => b[1] - a[1]);
  const renewing = (date: string) => renewals.filter((one) => one.nextRenewal === date);
  const Icon = asList ? CalendarDays : List;

  return (
    <div className="flex min-w-0 flex-col gap-6 max-desk:order-2">
      <Section
        label="Your days"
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
          title={dearest && dearest[1] > 0 ? `${dearest[0]}s cost the most` : name}
          note={dearest && dearest[1] > 0 ? <><span className="mono">{formatMoney(dearest[1], currency)}</span> in {name}</> : "Nothing spent"}
          selected={selected}
          onSelect={setPicked}
          onMonth={onMonth}
          cell={(date) => {
            const [due] = renewing(date);
            if (due) return { tone: "planned", mark: Math.round(due.amountMinor / 100), says: `${due.name} renews, ${formatMoney(due.amountMinor, due.currency)}` };
            const minor = spentOn(date);
            return minor > 0 ? { tone: shade(minor), mark: Math.round(minor / 100), says: `${formatMoney(minor, currency)} spent` } : { says: dates.includes(date) ? "Nothing spent in the main currency" : "Nothing spent" };
          }}
        >
          {asList && <DayLists dates={dates} entries={entries} today={today} spentOn={spentOn} currency={currency} empty={`Nothing in ${name}${month === today.slice(0, 7) ? " yet" : ""}`} onOpen={onOpen} />}
        </MonthCalendar>
        {!asList && (
          <p aria-hidden className="text-small flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-ink-2">
            <span className="flex items-center gap-1.5"><span className="flex gap-1">{["bg-ink/18", "bg-ink/38", "bg-ink/64", "bg-ink"].map((step) => <span key={step} className={`size-3 rounded-[4px] ${step}`} />)}</span>more spent</span>
            {renewals.length > 0 && <span className="flex items-center gap-1.5"><span className="size-3 rounded-[4px] border-[1.5px] border-dashed border-ink-3" />renews</span>}
          </p>
        )}
      </Section>
      {!asList && (
        <div id={`day-${selected}`} className="scroll-mt-24">
          <Section label={dayName(selected, today)} aside={spentOn(selected) > 0 && <span className="mono">{formatMoney(spentOn(selected), currency)}</span>}>
            <ListGroup label={dayName(selected, today)}>
              {entries.filter((entry) => entry.date === selected).map((entry) => <EntryRow key={entry.id} entry={entry} onOpen={onOpen} />)}
              {renewing(selected).map((one) => (
                <ListRow
                  key={`renews-${one.id}`}
                  href={`${PATH}/subscriptions`}
                  chevron={false}
                  leading={<Tile><Repeat aria-hidden strokeWidth={1.8} className="size-5" /></Tile>}
                  title={one.name}
                  subtitle={<Badge tone="dashed">Renews</Badge>}
                  after={<Amount>{formatMoney(one.amountMinor, one.currency)}</Amount>}
                />
              ))}
              {!dates.includes(selected) && renewing(selected).length === 0 && <ListRow title={selected > today ? "Still to come" : "Nothing spent"} />}
            </ListGroup>
          </Section>
        </div>
      )}
    </div>
  );
}

/** Every entry of the month, a list a day, newest first. */
function DayLists({ dates, entries, today, spentOn, currency, empty, onOpen }: { dates: string[]; entries: EntryItem[]; today: string; spentOn: (date: string) => number; currency: string; empty: string; onOpen: (entry: EntryItem) => void }) {
  if (dates.length === 0) return <EmptyState icon={ReceiptText} title={empty} className="py-6" />;
  return (
    <div className="flex flex-col gap-4 px-1.5 pt-2">
      {dates.map((date) => {
        const label = dayName(date, today);
        return (
          <Section key={date} label={label} node="none" aside={spentOn(date) > 0 && <span className="mono">{formatMoney(spentOn(date), currency)}</span>}>
            <ListGroup label={label}>{entries.filter((entry) => entry.date === date).map((entry) => <EntryRow key={entry.id} entry={entry} onOpen={onOpen} />)}</ListGroup>
          </Section>
        );
      })}
    </div>
  );
}

function EntryRow({ entry, onOpen }: { entry: EntryItem; onOpen: (entry: EntryItem) => void }) {
  const income = entry.kind === "income";
  return (
    <ListRow
      onClick={() => onOpen(entry)}
      leading={<Tile>{income ? <ArrowDownLeft aria-hidden strokeWidth={1.8} className="size-5" /> : <CategoryIcon icon={entry.categoryIcon} />}</Tile>}
      title={nameOf(entry)}
      subtitle={
        <>
          <span className="flex max-w-full items-center gap-1.5">
            {entry.categoryName && <span className="shrink-0">{entry.categoryName} ·</span>}
            <ToneSquare tone={entry.listColour} className="size-2" /><span className="truncate">{entry.listName}</span>
          </span>
          {entry.readBy && <span className="block">Added by {entry.readBy}</span>}
          {!income && !entry.category && <Badge tone="warn" className="mt-1">Pick a category</Badge>}
        </>
      }
      after={<Amount><span className={income ? "text-ok-text" : "text-ink"}>{formatEntry(entry.kind, entry.amountMinor, entry.currency)}</span></Amount>}
    />
  );
}

function ListChips({ lists, chosen, month }: { lists: MoneyView["lists"]; chosen: number | null; month: string | null }) {
  return (
    <div role="group" aria-label="Lists" className="flex flex-wrap gap-2">
      <Chip selected={chosen === null} href={pathTo(month, null)}>All</Chip>
      {lists
        .filter((list) => !list.archived || list.id === chosen)
        .map((list) => (
          <Chip key={list.id} selected={list.id === chosen} href={pathTo(month, list.id)} className="max-w-full">
            <ToneSquare tone={list.colour} />
            <span className="truncate">{list.name}</span>
          </Chip>
        ))}
    </div>
  );
}

const Amount = ({ children }: { children: ReactNode }) => <span className="figure-sm shrink-0 whitespace-nowrap">{children}</span>;
const Tile = ({ children }: { children: ReactNode }) => <span className="grid size-10 place-items-center rounded-field bg-row text-ink-2">{children}</span>;
