import { Settings, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { CaptureButton } from "@/components/Capture";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { SearchButton, SearchOrAddButton } from "@/components/Search";
import { placeHref, TRACK_PLACES, type PlaceName } from "@/components/shell/places";
import { longDate, relativeDay } from "@/lib/dates";
import { formatPercent } from "@/lib/grades";
import { formatMoney, splitCents } from "@/lib/money";
import { estimateWords, formatSleep } from "@/lib/sleep";
import { getTrackView } from "@/server/queries";

type Fact = {
  /** The one thing the place is opened for, in a line. */
  line: ReactNode;
  /** The same on desktop, as a figure with a few words. */
  figure: string;
  words: string;
};

/** Track: everything that isn't Today, one row per place on the phone and a card each on desktop. */
export default async function TrackPage() {
  const { today, toSort, oldestNote, habits, tasks, classNow, nextClass, wake, body, trading, tradingSide, grades, money, parcels, dayEnd } = await getTrackView();
  const time = (value: string) => <span className="mono">{value}</span>;
  const wakeDay = relativeDay(wake.date, today).toLowerCase();
  const overdue = tasks.overdue > 0 ? `, ${tasks.overdue} overdue` : "";
  const logged = trading.session.trades + (trading.solana?.trades ?? 0);
  const journal = trading.active || logged > 0;
  const spent = formatMoney(money.month.expense, money.month.currency);

  const facts: Record<PlaceName | "settings", Fact> = {
    sort: { line: toSort === 0 ? "Nothing waiting" : `${toSort} waiting`, figure: String(toSort), words: "" },
    habits: habits.due === 0 ? { line: "None due today", figure: "–", words: "none due today" } : { line: `${habits.done} of ${habits.due} today`, figure: `${habits.done}/${habits.due}`, words: "today" },
    tasks: { line: tasks.due + tasks.overdue === 0 ? "Nothing due today" : `${tasks.due} due today${overdue}`, figure: String(tasks.due), words: `due today${overdue}` },
    classes: classNow
      ? { line: <>{classNow.title} now, until {time(classNow.end)}</>, figure: classNow.end, words: `${classNow.title} ends` }
      : nextClass
        ? { line: <>{nextClass.title}, {relativeDay(nextClass.date, today).toLowerCase()} at {time(nextClass.start)}</>, figure: nextClass.start, words: `${nextClass.title}, ${relativeDay(nextClass.date, today).toLowerCase()}` }
        : { line: "No classes coming up", figure: "–", words: "none coming up" },
    grades: grades ? { line: <>{time(formatPercent(grades.average))} on average</>, figure: formatPercent(grades.average), words: "on average" } : { line: "Marks, and what the exam needs", figure: "–", words: "no marks yet" },
    sleep: wake.time ? { line: <>Up at {time(wake.time)} {wakeDay}</>, figure: wake.time, words: `up ${wakeDay}` } : { line: `No wake-up set for ${wakeDay}`, figure: "–", words: `not set for ${wakeDay}` },
    body: bodyFact(body) ?? { line: "Sleep, steps and workouts", figure: "–", words: "sleep, steps, workouts" },
    trading: trading.closed && trading.active && logged === 0 ? { line: trading.closed.why === "holiday" ? `Market closed, ${trading.closed.name}` : "Market closed today", figure: "–", words: "market closed" } : journal ? { line: `${logged} ${logged === 1 ? "trade" : "trades"} today`, figure: String(logged), words: `${logged === 1 ? "trade" : "trades"} today` } : { line: "Futures, forex and Solana", figure: "–", words: "futures, forex and Solana" },
    money: money.active ? { line: <>{time(spent)} spent this month</>, figure: splitCents(spent)[0], words: "spent this month" } : { line: "Spending, income and subscriptions", figure: "–", words: "spending and income" },
    parcels: parcels.count === 0 ? { line: "Nothing on its way", figure: "–", words: "nothing on its way" } : { line: `${parcels.count} on the way${parcels.next ? `, next ${parcels.next}` : ""}`, figure: String(parcels.count), words: `on the way${parcels.next ? `, next ${parcels.next}` : ""}` },
    settings: { line: <>Day ends at {time(dayEnd)}</>, figure: dayEnd, words: "day ends" },
  };
  const places: { name: PlaceName | "settings"; href: string; label: string; Icon: LucideIcon }[] = [...TRACK_PLACES.map((place) => ({ ...place, href: placeHref(place, tradingSide) })), { name: "settings", href: "/settings", label: "Settings", Icon: Settings }];
  const [sort, ...rest] = places;

  return (
    <div className="flex flex-col gap-5 desk:gap-6">
      <PageHeader title="Track" eyebrow={longDate(today)} actions={<SearchButton />} desktopActions={<><SearchOrAddButton /><CaptureButton /></>} />

      <div className="desk:hidden">
        <ListGroup label="Track">
          {places.map(({ name, href, label, Icon }) => (
            <ListRow
              key={name}
              tall
              prefetch
              href={href}
              leading={<Tile Icon={Icon} />}
              title={label}
              subtitle={facts[name].line}
              after={name === "sort" && toSort > 0 && <span aria-hidden className="mono grid h-8 min-w-8 place-items-center rounded-lg bg-accent px-2 text-sm font-medium text-on-accent">{toSort}</span>}
            />
          ))}
        </ListGroup>
      </div>

      <div className="hidden grid-cols-[1.2fr_2fr] gap-6 desk:grid">
        <Link href={sort.href} prefetch className="glass glass-strong pressable flex min-h-75 flex-col justify-between rounded-hero p-7">
          <span className="flex items-center gap-3 text-lg font-medium"><sort.Icon aria-hidden strokeWidth={1.8} className="size-6" />{sort.label}</span>
          <span>
            <span className="mono block text-[5.25rem] font-medium leading-none">{toSort}</span>
            <span className="mt-2 block text-ink-2">{toSort === 0 ? "nothing waiting" : `${toSort === 1 ? "note" : "notes"} waiting${oldestNote ? `, oldest ${oldestNote}` : ""}`}</span>
          </span>
        </Link>
        <div className="grid grid-cols-2 content-start gap-4">
          {rest.map(({ name, href, label, Icon }) => (
            <Link key={name} href={href} prefetch className="row pressable flex min-h-22 items-center gap-4 rounded-[20px] px-5 py-4">
              <Tile Icon={Icon} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{label}</span>
                <span className="text-small block text-ink-2">{facts[name].words}</span>
              </span>
              <span className="mono text-[1.625rem] font-medium">{facts[name].figure}</span>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Sleep a night, else steps. null: neither has come in this week. */
function bodyFact({ sleep, estimated, nights, steps, stepsToday }: Awaited<ReturnType<typeof getTrackView>>["body"]): Fact | null {
  if (sleep !== null) {
    const estimate = estimateWords(estimated, nights);
    return { line: <><span className="mono">{formatSleep(sleep)}</span> of sleep a night this week{estimate && `, ${estimate}`}</>, figure: formatSleep(sleep), words: ["of sleep a night", estimate].filter(Boolean).join(", ") };
  }
  const [walked, words] = steps !== null ? [steps, "steps a day this week"] : [stepsToday, "steps today"];
  if (walked === null) return null;
  const figure = walked.toLocaleString("en-GB");
  return { line: <><span className="mono">{figure}</span> {words}</>, figure, words };
}

function Tile({ Icon }: { Icon: LucideIcon }) {
  return <span className="grid size-10 shrink-0 place-items-center rounded-field bg-row text-ink-2"><Icon aria-hidden strokeWidth={1.8} className="size-5" /></span>;
}
