"use client";

import { ArrowDownLeft, ArrowUpRight, ChevronLeft, ChevronRight, FileDown, FileUp, List, Plus, ReceiptText, Repeat } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Bars } from "@/components/Bars";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Chip } from "@/components/Chip";
import { DataTable } from "@/components/DataTable";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Menu } from "@/components/Menu";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { ToneSquare } from "@/components/TonePicker";
import { useOpenKey } from "@/components/useSheetDialog";
import { dayMonth, relativeDay } from "@/lib/dates";
import { addDays } from "@/lib/day";
import { formatEntry, formatMoney, MONEY_KIND_LABELS } from "@/lib/money";
import type { MoneyView } from "@/server/queries";
import type { EntryItem } from "@/server/services/money";
import { EntrySheet } from "./EntrySheet";
import { ExportSheet } from "./ExportSheet";
import { AddScreenshot, WaitingScreenshots } from "./Screenshots";
import { BigAmount } from "./shared";

const PATH = "/track/money";
const SHARES_SHOWN = 5;

const nameOf = (entry: EntryItem) => entry.note || MONEY_KIND_LABELS[entry.kind];

/** "December", or "December 2025" once the year has changed. */
function monthName(month: string, today: string): string {
  return new Intl.DateTimeFormat("en-GB", { month: "long", ...(month.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }), timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
}

function pathTo(month: string | null, list: number | null): string {
  const query = new URLSearchParams({ ...(month && { month }), ...(list !== null && { list: String(list) }) }).toString();
  return query ? `${PATH}?${query}` : PATH;
}

/** One month of money: what went, what came in, and every entry. The chips narrow all of it to one list. */
export function MoneyScreen(props: MoneyView) {
  const { today, month, lists, chosen, usualList, renewsSoon, entries, currency, shares, shots } = props;
  const router = useRouter();
  const [sheet, setSheet] = useState<{ entry?: EntryItem } | null>(null);
  const [exporting, setExporting] = useState(false);
  const exportKey = useOpenKey(exporting);
  const asked = month === today.slice(0, 7) ? null : month;

  return (
    <div className="flex flex-col gap-6 desk:max-w-280">
      <PageHeader
        title="Money"
        back={{ href: "/track", label: "Track" }}
        actions={
          <Menu
            label="Lists, subscriptions, import and export"
            items={[
              { label: "Lists", icon: List, onSelect: () => router.push(`${PATH}/lists`) },
              { label: "Subscriptions", icon: Repeat, onSelect: () => router.push(`${PATH}/subscriptions`) },
              { label: "Import a statement", icon: FileUp, onSelect: () => router.push(`${PATH}/import`) },
              { label: "Export", icon: FileDown, onSelect: () => setExporting(true) },
            ]}
          />
        }
      />

      <div className={`flex flex-col gap-6 ${renewsSoon.length > 0 ? "desk:grid desk:grid-cols-[2fr_1fr]" : ""}`}>
        <Hero {...props} onAdd={() => setSheet({})} />
        {/* On the phone the chips come between the two. */}
        <div className="desk:hidden"><ListChips lists={lists} chosen={chosen?.id ?? null} month={asked} /></div>
        {renewsSoon.length > 0 && (
          <Section label="Renews soon">
            <ListGroup label="Renews soon">
              {renewsSoon.map((one) => (
                <ListRow
                  key={one.id}
                  href={`${PATH}/subscriptions`}
                  chevron={false}
                  leading={<Tile><Repeat aria-hidden strokeWidth={1.8} className="size-5" /></Tile>}
                  title={one.name}
                  subtitle={<>{relativeDay(one.nextRenewal, today)}</>}
                  after={<Amount>{formatMoney(one.amountMinor, one.currency)}</Amount>}
                />
              ))}
            </ListGroup>
          </Section>
        )}
      </div>
      <WaitingScreenshots shots={shots} />
      <div className="max-desk:hidden"><ListChips lists={lists} chosen={chosen?.id ?? null} month={asked} /></div>

      {entries.length === 0 ? (
        <EmptyState icon={ReceiptText} title={`Nothing in ${monthName(month, today)}${asked ? "" : " yet"}`} className="py-6" />
      ) : (
        <div className={`flex flex-col gap-6 ${shares.length > 0 ? "desk:grid desk:grid-cols-[2fr_1fr] desk:items-start" : ""}`}>
          {/* First on the phone, where a month of days would bury it; beside the table on desktop. */}
          {shares.length > 0 && <Shares key={`${month} ${chosen?.id}`} {...props} className="desk:order-last" />}
          <div className="flex flex-col gap-6 desk:hidden">
            <Days entries={entries} today={today} currency={currency} onOpen={(entry) => setSheet({ entry })} />
          </div>
          <EntryTable entries={entries} onOpen={(entry) => setSheet({ entry })} />
        </div>
      )}

      <EntrySheet open={sheet !== null} onClose={() => setSheet(null)} today={today} lists={lists} usualList={usualList} entry={sheet?.entry} />
      <ExportSheet key={exportKey} open={exporting} onClose={() => setExporting(false)} today={today} lists={lists} list={usualList} />
    </div>
  );
}

/** What was spent, against what came in, and the button this page is opened for. */
function Hero({ today, month, previous, next, chosen, currency, total, others, weeks, onAdd }: MoneyView & { onAdd: () => void }) {
  const spent = formatMoney(total.expense, currency);
  const over = total.expense - total.income;
  const list = chosen?.id ?? null;
  const chevron = "size-5";
  const highest = Math.max(...weeks.map((week) => week.minor));
  const top = weeks.find((week) => week.minor === highest)!;
  const range = (week: { from: string; to: string }) => (week.from === week.to ? String(Number(week.from.slice(8))) : `${Number(week.from.slice(8))}–${Number(week.to.slice(8))}`);
  return (
    <Card as="section" hero aria-label={`Spent in ${monthName(month, today)}`} className="flex flex-col gap-4 p-5 desk:p-8">
      <div className="-mx-2 -mt-2 flex items-center justify-between gap-2 desk:justify-start">
        <IconButton variant="plain" label={monthName(previous, today)} href={pathTo(previous, list)} icon={<ChevronLeft aria-hidden strokeWidth={1.8} className={chevron} />} />
        <h2 className="eyebrow text-center text-ink-2!">Spent in {monthName(month, today)}</h2>
        {next ? (
          <IconButton variant="plain" label={monthName(next, today)} href={next === today.slice(0, 7) ? pathTo(null, list) : pathTo(next, list)} icon={<ChevronRight aria-hidden strokeWidth={1.8} className={chevron} />} />
        ) : (
          <IconButton variant="plain" label="Next month" disabled onClick={() => {}} icon={<ChevronRight aria-hidden strokeWidth={1.8} className={chevron} />} />
        )}
      </div>
      <div className="flex flex-col gap-4 desk:grid desk:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] desk:gap-10">
        <div className="flex flex-col gap-4">
          <div>
            <BigAmount amount={spent} />
            {total.income > 0 && (
              <p className="text-sm text-ink-2">
                {over > 0 ? (
                  <><span className="mono">{formatMoney(over, currency)}</span> more than came in</>
                ) : (
                  <>of <span className="mono">{formatMoney(total.income, currency)}</span> that came in</>
                )}
              </p>
            )}
          </div>
          {total.income > 0 && (
            <div role="img" aria-label={`${spent} spent, ${formatMoney(total.income, currency)} came in`} className="h-1.5 overflow-hidden rounded-[3px] bg-track">
              <div className="bar-x h-full origin-left rounded-[3px] bg-ink" style={{ width: `${Math.min(100, (total.expense / total.income) * 100)}%` }} />
            </div>
          )}
          {others.map((sum) => (
            <p key={sum.currency} className="text-small text-ink-2">
              Also {sum.expense > 0 && <><span className="mono">{formatMoney(sum.expense, sum.currency)}</span> spent</>}
              {sum.expense > 0 && sum.income > 0 && ", "}
              {sum.income > 0 && <><span className="mono">{formatMoney(sum.income, sum.currency)}</span> in</>}
            </p>
          ))}
        </div>
        <div className="max-desk:hidden">
          <Bars
            height={110}
            className="gap-3"
            label={highest === 0 ? "Nothing spent in any week" : `Spent by week, most from ${dayMonth(top.from)}: ${formatMoney(highest, currency)}`}
            bars={weeks.map((week) => ({ key: week.from, value: Math.round(week.minor / 100), tick: range(week), title: formatMoney(week.minor, currency), current: week.from <= today && today <= week.to, labelled: true }))}
          />
        </div>
          <div className="flex flex-col gap-2.5 desk:col-span-2 desk:flex-row desk:items-center">
            <Button onClick={onAdd}>
              <Plus aria-hidden strokeWidth={2.4} className="size-4.5" />Add an entry
            </Button>
            <AddScreenshot />
          </div>
      </div>
    </Card>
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

function EntryAmount({ entry }: { entry: EntryItem }) {
  return <span className={entry.kind === "income" ? "text-ok-text" : "text-ink"}>{formatEntry(entry.kind, entry.amountMinor, entry.currency)}</span>;
}

/** Phone: a section a day, with what the day came to. */
function Days({ entries, today, currency, onOpen }: { entries: EntryItem[]; today: string; currency: string; onOpen: (entry: EntryItem) => void }) {
  const days = [...new Set(entries.map((entry) => entry.date))];
  return days.map((date) => {
    const ofDay = entries.filter((entry) => entry.date === date);
    const spent = ofDay.reduce((sum, entry) => (entry.kind === "expense" && entry.currency === currency ? sum + entry.amountMinor : sum), 0);
    const label = date === addDays(today, -1) ? "Yesterday" : relativeDay(date, today);
    return (
      <div key={date} id={`day-${date}`} className="scroll-mt-24">
        <Section label={label} aside={spent > 0 && ofDay.length > 1 && <span className="mono">{formatMoney(spent, currency)}</span>}>
          <ListGroup label={label}>
            {ofDay.map((entry) => {
              const Icon = entry.fromSubscription ? Repeat : entry.kind === "income" ? ArrowDownLeft : ArrowUpRight;
              return (
                <ListRow
                  key={entry.id}
                  onClick={() => onOpen(entry)}
                  leading={<Tile><Icon aria-hidden strokeWidth={1.8} className="size-5" /></Tile>}
                  title={nameOf(entry)}
                  subtitle={
                    <>
                      <span className="inline-flex max-w-full items-center gap-1.5"><ToneSquare tone={entry.listColour} className="size-2" /><span className="truncate">{entry.listName}</span></span>
                      {entry.readBy && <span className="block">Added by {entry.readBy}</span>}
                    </>
                  }
                  after={<Amount><EntryAmount entry={entry} /></Amount>}
                />
              );
            })}
          </ListGroup>
        </Section>
      </div>
    );
  });
}

function EntryTable({ entries, onOpen }: { entries: EntryItem[]; onOpen: (entry: EntryItem) => void }) {
  return (
    <DataTable
      label="Entries"
      className="max-desk:hidden"
      columns={[
        { label: "What", className: "" },
        { label: "List", className: "w-[28%]" },
        { label: "Date", className: "w-24" },
        { label: "Amount", className: "w-36", end: true },
      ]}
      rows={entries.map((entry) => ({
        key: entry.id,
        cells: [
          <button key="what" type="button" onClick={() => onOpen(entry)} className="-mx-2 min-h-11 max-w-full rounded-lg px-2 text-left font-medium wrap-anywhere hover:underline">{nameOf(entry)}{entry.readBy && <span className="text-small block font-normal text-ink-2">Added by {entry.readBy}</span>}</button>,
          <span key="list" className="inline-flex max-w-full items-center gap-2"><ToneSquare tone={entry.listColour} /><span className="truncate">{entry.listName}</span></span>,
          <span key="date" className="mono whitespace-nowrap">{dayMonth(entry.date)}</span>,
          <span key="amount" className="mono whitespace-nowrap font-medium"><EntryAmount entry={entry} /></span>,
        ],
      }))}
    />
  );
}

/** Where it went: by list, or inside one list by what the entries are called. */
function Shares({ shares, currency, className }: MoneyView & { className: string }) {
  const [all, setAll] = useState(false);
  const shown = all ? shares : shares.slice(0, SHARES_SHOWN);
  return (
    <Section label="Where it went" className={className}>
      <div className="glass rounded-panel px-(--row-x) py-1">
        <ul className="divide-y divide-line">
          {shown.map(({ key, name, colour, minor }) => (
            <li key={key} className="grid min-h-14 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-2.5">
              <span className="flex min-w-0 items-center gap-2 text-sm font-medium">{colour && <ToneSquare tone={colour} />}<span className="truncate">{name}</span></span>
              <span className="mono text-sm font-medium">{formatMoney(minor, currency)}</span>
              <span aria-hidden className="col-span-2 h-2"><span className="bar-x block h-full origin-left rounded-r-[4px] bg-ink" style={{ width: `${Math.max(1, (minor / shares[0].minor) * 100)}%` }} /></span>
            </li>
          ))}
        </ul>
        {shares.length > SHARES_SHOWN && <button type="button" onClick={() => setAll(!all)} className="min-h-11 w-full border-t border-line text-sm font-medium text-accent">{all ? "Show fewer" : `Show all ${shares.length}`}</button>}
      </div>
    </Section>
  );
}
