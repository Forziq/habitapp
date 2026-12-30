import { Check, EyeOff, Quote } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/Badge";
import { Bars } from "@/components/Bars";
import { Ring } from "@/components/Ring";
import { brainHref } from "@/lib/brain";
import { dayMonth, monthName, shortDate } from "@/lib/dates";
import { goalHref, goalShort, goalStanding, isMonthPeriod, periodName } from "@/lib/goals";
import { MEDIA_KINDS, MEDIA_WORDS, mediaHref } from "@/lib/media";
import { formatMoney } from "@/lib/money";
import { estimateWords, formatSleep } from "@/lib/sleep";
import { formatPnl, KIND_LABELS } from "@/lib/trading";
import type { WrappedCard } from "@/lib/wrapped";
import { AFTER_WRAP_UP } from "@/lib/trading-calm";
import type { Viewed } from "@/server/services/reviews";
import type { Wrapped } from "@/server/services/wrapped";
import { AfterWrapUp } from "@/components/Calm";
import { Cover, Rating } from "../../brain/parts";
import { whole } from "../../track/money/MonthCharts";
import { HeatKey, isWithheld, MonthHeat, netOf, shadeOf } from "../reviews/charts";
import type { DeckCard } from "./CardDeck";

const count = (value: number) => value.toLocaleString("en-GB");
/** Goals reached of those that can be shown. */
function reached({ goals: { all }, tradingLocked }: Viewed<Wrapped>): { done: number; of: number; waiting: number } {
  const shown = all.filter(({ withResults }) => !(tradingLocked && withResults));
  return { done: shown.filter(({ progress }) => progress.state === "done").length, of: shown.length, waiting: all.length - shown.length };
}
const counted = (value: number, one: string) => `${count(value)} ${one}${value === 1 ? "" : "s"}`;
const initial = (month: string) => monthName(month, month).charAt(0);
const TOP_TITLES = 3;
const GOALS_SHOWN = 6;
const LISTS_SHOWN = 5;

/** One of the cards with what is on it. Only for a card the service listed. */
export function cardOf(card: WrappedCard, found: Viewed<Wrapped>): DeckCard {
  return { key: card, ...CARDS[card](found) };
}

const CARDS: Record<WrappedCard, (found: Viewed<Wrapped>) => Omit<DeckCard, "key">> = {
  total: ({ habits, tasksDone, period, today, to, weekStart }) => {
    const ticks = habits?.ticks ?? 0;
    const parts = [ticks > 0 && counted(ticks, "habit tick"), tasksDone > 0 && counted(tasksDone, "task")].filter(Boolean);
    return {
      title: `Your ${periodName(period, today)}`,
      figure: count(ticks + tasksDone),
      words: `${ticks + tasksDone === 1 ? "thing" : "things"} ticked off${to >= today ? " so far" : ""}`,
      note: parts.join(" and "),
      body: habits && habits.due > 0 && (isMonthPeriod(period) ? <MonthHeat days={habits.days} today={today} weekStart={weekStart} /> : <YearHeat days={habits.days} year={period} />),
    };
  },
  best_month: ({ bestMonth, habits, today, period }) => ({
    title: `Your best month was ${monthName(bestMonth!.month, today)}`,
    figure: `${bestMonth!.percent}%`,
    words: "of your habits kept",
    note: `${count(bestMonth!.done)} of ${count(bestMonth!.due)}`,
    body: (
      <YearBars
        year={period}
        most={100}
        label="Habits kept each month"
        values={new Map(habits!.months.flatMap(({ month, percent }) => (percent === null ? [] : [[month, percent]])))}
        figure={(value) => `${value}%`}
        current={bestMonth!.month}
      />
    ),
  }),
  streak: ({ streak }) => ({
    title: "Your longest streak",
    figure: count(streak!.length),
    words: `${streak!.unit}s in a row`,
    note: <><span className="font-medium text-ink">{streak!.name}</span>, {dayMonth(streak!.from)} to {dayMonth(streak!.to)}</>,
  }),
  workouts: ({ workouts, period }) => ({
    title: "How often you trained",
    figure: count(workouts.days),
    words: workouts.days === 1 ? "day with a workout" : "days with a workout",
    body: <YearBars year={period} label="Days with a workout each month" values={new Map(workouts.months.map(({ month, days }) => [month, days]))} />,
  }),
  goals: (found) => {
    const { goals, today, tradingLocked } = found;
    const { done, of, waiting } = reached(found);
    return {
    title: "What you aimed for",
    figure: of > 0 ? `${done}/${of}` : undefined,
    words: of > 0 ? "goals reached" : AFTER_WRAP_UP,
    note: [waiting > 0 && of > 0 && `${waiting} ${waiting === 1 ? "shows" : "show"} after your wrap-up`, goals.all.some(({ progress }) => progress.state === "open") && "Some are still open", goals.all.length > GOALS_SHOWN && `${goals.all.length - GOALS_SHOWN} more in Grow`].filter(Boolean).join(" · "),
    body: (
      <ul className="grid grid-cols-3 gap-x-3 gap-y-5">
        {goals.all.slice(0, GOALS_SHOWN).map((goal, index) => {
          const locked = tradingLocked && goal.withResults;
          return (
          <li key={goal.id} className="min-w-0">
            <Link href={goalHref(goal.id)} className="flex flex-col items-center gap-2 rounded-field text-center">
              <Ring part={locked ? 0 : goal.progress.part} label={locked ? AFTER_WRAP_UP : goalStanding(goal.progress, goal.source)} index={index} className="size-18">
                {locked ? <EyeOff strokeWidth={1.8} className="size-5 text-ink-2" /> : goal.progress.state === "done" ? <Check strokeWidth={2.4} className="size-6" /> : <span className="mono text-xs font-medium">{goalShort(goal.progress, goal.source)}</span>}
              </Ring>
              <span className="w-full">
                <span className="line-clamp-2 text-small font-medium wrap-anywhere">{goal.name}</span>
                <span className="text-small text-ink-2">{periodName(goal.period, today)}</span>
              </span>
            </Link>
          </li>
          );
        })}
      </ul>
    ),
    };
  },
  trading: ({ trading, tradingLocked }) => {
    const main = trading.find((part) => !isWithheld(part, tradingLocked));
    return {
      title: "What trading came to",
      figure: main && netOf(main).replace(/\.00$/, ""),
      words: main ? `after fees, over ${counted(main.stats.overall.trades, "trade")}` : AFTER_WRAP_UP,
      note: main && trading.length > 1 ? main.name : undefined,
      body: (
        <ul className="divide-y divide-line">
          {trading.map((part) => {
            const { overall, bySetup } = part.stats;
            const setups = bySetup.filter(({ key }) => key !== "");
            const others = part.currencies.filter((one) => one !== part.currency);
            if (isWithheld(part, tradingLocked)) return <li key={part.side} className="flex flex-wrap items-center justify-between gap-x-3 py-2 first:pt-0 last:pb-0"><span className="font-medium">{part.name}</span><AfterWrapUp /></li>;
            return (
              <li key={part.side} className="flex flex-col gap-1.5 py-4 first:pt-0 last:pb-0">
                <span className="flex min-h-6 flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <span className="flex items-center gap-2 font-medium">{part.name}{part.kind !== "live" && <Badge tone="dashed">{KIND_LABELS[part.kind]}</Badge>}</span>
                  <span className="figure-sm">{netOf(part)}</span>
                </span>
                <span className="text-sm text-ink-2"><span className="mono">{overall.wins}</span> won, <span className="mono">{overall.losses}</span> lost</span>
                {part.bestSetup && (
                  <span className="text-sm">Best setup: <span className="font-medium">{part.bestSetup.label}</span><span className="text-ink-2">, <span className="mono">{formatPnl(part.bestSetup.net, part.currency)}</span> over <span className="mono">{part.bestSetup.trades}</span></span></span>
                )}
                {!part.bestSetup && setups.length > 0 && <span className="text-sm text-ink-2">{setups.some(({ enough }) => enough) ? "No setup came out ahead" : "Too few trades to name a best setup"}</span>}
                {others.length > 0 && <span className="text-small text-ink-2">Trades in {others.join(" and ")} aren’t in here</span>}
              </li>
            );
          })}
        </ul>
      ),
    };
  },
  money: ({ money }) => {
    const { currency, total, lists, others } = money!;
    const kept = total.income - total.expense;
    const most = Math.max(...lists.flatMap(({ expense, income }) => [expense, income]), 1);
    return {
      title: "What came in and went out",
      figure: whole(total.income === 0 ? total.expense : Math.abs(kept), currency),
      words: total.income === 0 ? "spent" : kept >= 0 ? "more came in than went out" : "more went out than came in",
      note: total.income === 0 ? undefined : `${whole(total.income, currency)} in, ${whole(total.expense, currency)} out`,
      body: (
        <ul className="flex flex-col gap-4">
          {lists.slice(0, LISTS_SHOWN).map(({ list, expense, income }) => (
            <li key={list.id} className="flex flex-col gap-1.5 text-sm">
              <span className="flex items-center gap-2.5">
                <span aria-hidden data-tone={list.colour} className="size-2.5 shrink-0 rounded-[3px] bg-tone" />
                <span className="min-w-0 flex-1 font-medium wrap-anywhere">{list.name}</span>
              </span>
              {expense > 0 && <ListBar part={expense / most} words="Out" figure={formatMoney(expense, currency)} />}
              {income > 0 && <ListBar part={income / most} words="In" figure={formatMoney(income, currency)} outlined />}
            </li>
          ))}
          {others.length > 0 && <li className="text-small text-ink-2">Without {others.map((sum) => sum.currency).join(" and ")}, which is counted apart</li>}
        </ul>
      ),
    };
  },
  media: ({ media }) => {
    const top = media.items.slice(0, TOP_TITLES);
    const rated = top.some(({ rating }) => rating !== null);
    return {
      title: rated ? "What you liked best" : "What you finished",
      figure: count(media.items.length),
      words: "finished",
      note: MEDIA_KINDS.filter((kind) => media.finished[kind] > 0).map((kind) => counted(media.finished[kind], MEDIA_WORDS[kind].one)).join(", "),
      body: (
        <ul className="grid grid-cols-3 gap-3 desk:gap-5">
          {top.map((item) => (
            <li key={item.id} className="min-w-0">
              <Link href={mediaHref(item)} className="block rounded-field">
                <Cover kind={item.kind} cover={item.cover} large className="w-full" />
                <span className="mt-1.5 line-clamp-2 text-small font-medium wrap-anywhere">{item.title}</span>
                {item.rating !== null && <Rating value={item.rating} />}
              </Link>
            </li>
          ))}
        </ul>
      ),
    };
  },
  lessons: ({ lessons }) => {
    const { held } = lessons!;
    return {
      title: "What you learned",
      figure: count(lessons!.count),
      words: lessons!.count === 1 ? "lesson written" : "lessons written",
      body: (
        <Link href={brainHref({ id: held.id, kind: "lesson" })} className="flex items-start gap-3 rounded-field">
          <Quote aria-hidden strokeWidth={1.8} className="mt-1 size-5 shrink-0 text-ink-2" />
          <span className="min-w-0">
            <span className="text-title block wrap-anywhere">{held.text}</span>
            <span className="mt-1.5 block text-sm text-ink-2">{held.stillTrueCount > 0 ? <>Still true, <span className="mono">{held.stillTrueCount}</span> {held.stillTrueCount === 1 ? "time" : "times"} over</> : "The latest one"}</span>
          </span>
        </Link>
      ),
    };
  },
  rings: (found) => {
    const { habits, sleep, rules, period, today } = found;
    const goals = reached(found);
    const rings = [
      habits?.percent != null && { name: "Habits", part: habits.percent / 100, figure: `${habits.percent}%`, note: "kept" },
      goals.of > 0 && { name: "Goals", part: goals.done / goals.of, figure: `${goals.done}/${goals.of}`, note: "reached" },
      sleep && { name: "Nights", part: sleep.good / sleep.nights, figure: `${Math.round((sleep.good / sleep.nights) * 100)}%`, note: [`of ${formatSleep(sleep.target)} or more`, estimateWords(sleep.estimated, sleep.nights)].filter(Boolean).join(", ") },
      rules && { name: "Trading rules", part: rules.kept / rules.marked, figure: `${Math.round((rules.kept / rules.marked) * 100)}%`, note: "of trades kept them" },
    ].filter((ring) => !!ring);
    return {
      title: `${periodName(period, today)}, all together`,
      body: (
        <ul className={`grid gap-x-4 gap-y-7 ${rings.length === 1 ? "" : "grid-cols-2"}`}>
          {rings.map(({ name, part, figure, note }, index) => (
            <li key={name} className="flex min-w-0 flex-col items-center gap-3 text-center">
              <Ring part={part} label={`${name}: ${figure} ${note}`} index={index} node className="size-28 desk:size-40 desk:short:size-32"><span className="figure-md">{figure}</span></Ring>
              <span aria-hidden>
                <span className="block font-medium">{name}</span>
                <span className="text-small text-ink-2">{note}</span>
              </span>
            </li>
          ))}
        </ul>
      ),
    };
  },
};

const MONTHS = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, "0"));

/** Twelve upright bars. Months that haven't come yet, or have nothing in them, keep their place. */
function YearBars({ year, values, label, figure = String, most, current }: { year: string; values: Map<string, number>; label: string; figure?: (value: number) => string; most?: number; current?: string }) {
  const months = MONTHS.map((month) => `${year}-${month}`);
  return (
    <Bars
      height={110}
      most={most}
      className="gap-1 desk:gap-2"
      label={`${label}: ${months.filter((month) => (values.get(month) ?? 0) > 0).map((month) => `${monthName(month, month)} ${figure(values.get(month)!)}`).join(", ")}`}
      bars={months.map((month) => {
        const value = values.get(month) ?? 0;
        return { key: month, value, figure: figure(value), labelled: current === undefined || month === current, tick: initial(month), current: month === current, title: `${monthName(month, month)}: ${figure(value)}` };
      })}
    />
  );
}

/** The year as twelve rows of days: the darker a day, the more of its habits were done. */
function YearHeat({ days, year }: { days: NonNullable<Wrapped["habits"]>["days"]; year: string }) {
  const byDate = new Map(days.map((day) => [day.date, day]));
  const known = days.filter(({ due }) => due > 0);
  const full = known.filter(({ done, due }) => done === due).length;
  return (
    <div>
      <div role="img" aria-label={`Habits by day: all of them on ${count(full)} of ${counted(known.length, "day")}`} className="flex flex-col gap-0.5 desk:gap-1">
        {MONTHS.map((month) => (
          <span key={month} aria-hidden className="grid grid-cols-[1rem_repeat(31,minmax(0,1fr))] items-center gap-0.5 desk:gap-1">
            <span className="text-tick text-ink-2">{initial(`${year}-${month}`)}</span>
            {Array.from({ length: new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate() }, (_, index) => {
              const date = `${year}-${month}-${String(index + 1).padStart(2, "0")}`;
              const day = byDate.get(date);
              return <span key={date} title={day && day.due > 0 ? `${shortDate(date)}: ${day.done} of ${day.due}` : undefined} className={`aspect-square rounded-[2px] desk:rounded-[3px] ${(day && shadeOf(day)) || "inset-ring inset-ring-line"}`} />;
            })}
          </span>
        ))}
      </div>
      <HeatKey />
    </div>
  );
}

/** Out is solid and in is outlined, as in Money. */
function ListBar({ part, words, figure, outlined }: { part: number; words: string; figure: string; outlined?: boolean }) {
  return (
    <span className="grid grid-cols-[1.75rem_minmax(0,1fr)_auto] items-center gap-2.5">
      <span className="text-small text-ink-2">{words}</span>
      <span aria-hidden className="h-2.5"><span style={{ width: `${part * 100}%` }} className={`bar-x block h-full min-w-1 origin-left rounded-r-[4px] ${outlined ? "border-[1.5px] border-l-0 border-ink-3" : "bg-ink"}`} /></span>
      <span className="mono text-right font-medium">{figure}</span>
    </span>
  );
}
