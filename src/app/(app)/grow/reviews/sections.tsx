import type { ReactNode } from "react";
import { Bars } from "@/components/Bars";
import { ListGroup } from "@/components/ListGroup";
import { StatTile } from "@/components/StatTile";
import { weekdayName } from "@/lib/dates";
import { streakText } from "@/lib/habits";
import { MEDIA_KINDS, MEDIA_WORDS, mediaHref } from "@/lib/media";
import { formatMoney } from "@/lib/money";
import { DAY_PARTS, topReason } from "@/lib/reviews";
import { formatSleep } from "@/lib/sleep";
import { STUCK_LABELS } from "@/lib/stuck";
import type { HabitsPart, MonthReview, TradingPart, Viewed, WeekReview } from "@/server/services/reviews";
import Link from "next/link";
import { Cover, Rating } from "../../brain/parts";
import { InOutBars, InOutKey, whole } from "../../track/money/MonthCharts";
import { AFTER_WRAP_UP } from "@/lib/trading-calm";
import { GoalRow } from "../parts";
import { EnergyBars, HabitLists, MonthHeat, isWithheld, netOf, PartName, PatternRows, SleepChart, StuckBars, TaskRows, TradingCharts, WeekBars, Why } from "./charts";

/** One part of a review: what it found in a sentence, and the chart that shows it. */
export type ReviewSection = {
  name: string;
  finding: string;
  note?: string;
  /** Above the body. A page with room puts it beside it. */
  chart?: ReactNode;
  body: ReactNode;
  /** The body is a list with a panel of its own. */
  bare?: boolean;
};

const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

export function changeInWords(change: number | null, before: string): string | undefined {
  if (change === null) return undefined;
  if (change === 0) return `The same as ${before}`;
  return `${counted(Math.abs(change), "point")} ${change > 0 ? "up" : "down"} on ${before}`;
}

const habitsFinding = ({ percent }: HabitsPart) => (percent === null ? "No habits were due" : `You kept ${percent}% of your habits`);

const tradingSection = (parts: TradingPart[], locked: boolean): ReviewSection => ({
  name: "Trading",
  finding: parts.filter((part) => !isWithheld(part, locked)).map(netOf).join(" and ") || AFTER_WRAP_UP,
  note: `After fees, over ${counted(parts.reduce((sum, { stats }) => sum + stats.overall.trades, 0), "trade")}`,
  body: <TradingCharts parts={parts} locked={locked} />,
});

/** What there is to say about a week. A part with nothing in it is left out. */
export function weekSections({ tasks, habits, trading, patterns, today, tradingLocked }: Viewed<WeekReview>): ReviewSection[] {
  const behind = tasks.overdue.length + tasks.carriedOver.length;
  return [
    {
      name: "Tasks",
      finding: tasks.done === 0 ? "No tasks ticked off" : `${counted(tasks.done, "task")} done`,
      note: tasks.planned ? `${tasks.planned.done} of the ${tasks.planned.total} you planned` : undefined,
      body: (
        <div className="flex flex-col gap-5">
          {tasks.done > 0 && <Bars
            height={96}
            label={`Tasks done by day: ${tasks.days.map((day) => `${weekdayName(day.date)} ${day.done}`).join(", ")}`}
            bars={tasks.days.map((day) => ({ key: day.date, value: day.done, labelled: true, tick: weekdayName(day.date).charAt(0), current: day.date === today }))}
          />}
          <div className="grid grid-cols-2 gap-3">
            <StatTile label="Overdue" note="still open">{tasks.overdue.length}</StatTile>
            <StatTile label="Carried over" note="moved on">{tasks.carriedOver.length}</StatTile>
          </div>
          {behind > 0 && (
            <Why label="Which ones?">
              <div className="flex flex-col gap-4">
                {tasks.overdue.length > 0 && <TaskRows label="Overdue" tasks={tasks.overdue} />}
                {tasks.carriedOver.length > 0 && <TaskRows label="Carried over" tasks={tasks.carriedOver} />}
              </div>
            </Why>
          )}
        </div>
      ),
    },
    ...(habits
      ? [{ name: "Habits", finding: habitsFinding(habits), note: changeInWords(habits.change, "the week before"), chart: <WeekBars days={habits.days} today={today} />, body: <HabitLists habits={habits} /> }]
      : []),
    ...(trading.length > 0 ? [tradingSection(trading, tradingLocked)] : []),
    ...(patterns.length > 0 ? [{ name: "Patterns", finding: patterns.length === 1 ? "One thing keeps happening" : `${patterns.length} things keep happening`, body: <PatternRows patterns={patterns} />, bare: true }] : []),
  ];
}

const LONG_STREAK = { day: 7, week: 3 };

/** Goals reached, without the ones that would give a hidden trading result away. */
const goalsReached = ({ goals, highlights, month, tradingLocked }: Viewed<MonthReview>) => highlights.goalsDone - (tradingLocked ? goals.filter((goal) => goal.period === month && goal.progress.state === "done" && goal.withResults).length : 0);

function highlightsSection(review: Viewed<MonthReview>): ReviewSection | null {
  const { streak, tasksDone, workouts, media } = review.highlights;
  const goalsDone = goalsReached(review);
  const tiles = [
    streak && { label: "Streak", figure: String(streak.length), note: streakText(streak.length, streak.unit).replace(/^\d+ /, "") + `, ${streak.name}` },
    tasksDone > 0 && { label: "Tasks", figure: String(tasksDone), note: "done" },
    workouts > 0 && { label: "Workouts", figure: String(workouts), note: workouts === 1 ? "day" : "days" },
    media.daysRead > 0 && { label: "Reading", figure: String(media.daysRead), note: media.daysRead === 1 ? "day" : "days" },
    media.items.length > 0 && { label: "Finished", figure: String(media.items.length), note: MEDIA_KINDS.filter((kind) => media.finished[kind] > 0).map((kind) => counted(media.finished[kind], MEDIA_WORDS[kind].one)).join(", ") },
    goalsDone > 0 && { label: "Goals", figure: String(goalsDone), note: "reached" },
  ].filter((tile) => !!tile);
  if (tiles.length === 0) return null;
  const finding = streak && streak.length >= LONG_STREAK[streak.unit] ? `${streakText(streak.length, streak.unit)} in a row` : tasksDone > 0 ? `${counted(tasksDone, "task")} done` : "What stood out";
  return {
    name: "Highlights",
    finding,
    note: streak && finding.endsWith("in a row") ? streak.name : undefined,
    body: (
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-2 gap-3 min-[400px]:grid-cols-3">
          {tiles.map(({ label, figure, note }) => <StatTile key={label} label={label} note={<span className="line-clamp-2 wrap-anywhere">{note}</span>}>{figure}</StatTile>)}
        </div>
        {media.items.length > 0 && (
          <div>
            <PartName>Finished</PartName>
            <ul className="mt-1.5 grid grid-cols-3 gap-3 min-[520px]:grid-cols-4">
              {media.items.map((item) => (
                <li key={item.id}>
                  <Link href={mediaHref(item)} className="block rounded-field">
                    <Cover kind={item.kind} cover={item.cover} className="w-full" />
                    <span className="mt-1.5 line-clamp-2 text-small font-medium wrap-anywhere">{item.title}</span>
                    {item.rating !== null && <Rating value={item.rating} />}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    ),
  };
}

function moneySection({ money }: Viewed<MonthReview>): ReviewSection | null {
  if (!money) return null;
  const { currency, total, weeks, lists, categories, others } = money;
  const kept = total.income - total.expense;
  const said = weeks.map((week) => `from the ${Number(week.from.slice(8))}: ${formatMoney(week.expense, currency)} out, ${formatMoney(week.income, currency)} in`).join("; ");
  const most = Math.max(...categories.map((one) => one.minor), 1);
  return {
    name: "Money",
    finding: total.income === 0 ? `${whole(total.expense, currency)} went out` : kept >= 0 ? `${whole(kept, currency)} more came in than went out` : `${whole(-kept, currency)} more went out than came in`,
    note: others.length > 0 ? `Without ${others.map((sum) => sum.currency).join(" and ")}, which is counted apart` : undefined,
    body: (
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-4">
          <InOutBars label={`By week, ${said}`} currency={currency} columns={weeks.map((week) => ({ ...week, key: week.from, name: String(Number(week.from.slice(8))) }))} />
          <InOutKey kept={kept} currency={currency} />
        </div>
        <div>
          <PartName>By list</PartName>
          <ul className="divide-y divide-line">
            {lists.map(({ list, expense, income }) => (
              <li key={list.id} className="flex min-h-12 items-center gap-2.5 py-1.5 text-sm">
                <span aria-hidden data-tone={list.colour} className="size-2.5 shrink-0 rounded-[3px] bg-tone" />
                <span className="min-w-0 flex-1 font-medium wrap-anywhere">{list.name}</span>
                <span className="mono shrink-0 text-right">
                  <span className="sr-only">out </span>{formatMoney(expense, currency)}
                  {income > 0 && <span className="block text-ok-text"><span className="sr-only">in </span>+{formatMoney(income, currency)}</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
        {categories.length > 0 && (
          <Why label="Where it went">
            <ul className="divide-y divide-line">
              {categories.slice(0, 3).map(({ category, minor }) => (
                <li key={category?.key ?? ""} className="grid min-h-12 grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto] items-center gap-2.5 text-sm">
                  <span className="font-medium wrap-anywhere">{category?.name ?? "Not sorted yet"}</span>
                  <span aria-hidden className="h-3"><span className="block h-full rounded-r-[4px] bg-ink" style={{ width: `${(minor / most) * 100}%` }} /></span>
                  <span className="mono text-right font-medium">{formatMoney(minor, currency)}</span>
                </li>
              ))}
            </ul>
          </Why>
        )}
      </div>
    ),
  };
}

function restSection({ sleep, energy, stuck, to }: Viewed<MonthReview>): ReviewSection | null {
  const top = topReason(stuck);
  if (!sleep && !energy && !top) return null;
  // One time of day has nothing to be better than.
  const compared = (energy ?? []).filter(({ level }) => level !== null);
  const best = compared.length > 1 && compared.reduce((a, b) => ((b.level ?? 0) > (a.level ?? 0) ? b : a));
  return {
    name: "Sleep and energy",
    finding: sleep
      ? `${formatSleep(sleep.average)} of sleep a night`
      : best
        ? `Most energy in the ${DAY_PARTS.find(({ key }) => key === best.part)!.label.toLowerCase()}`
        : top
          ? `Stuck ${counted(top.total, "time")}, mostly “${STUCK_LABELS[top.reason].toLowerCase()}”`
          : "Too little to compare yet",
    body: (
      <div className="flex flex-col gap-6">
        {sleep && <SleepChart sleep={sleep} days={Number(to.slice(8))} />}
        {energy && <EnergyBars energy={energy} />}
        {stuck.length > 0 && <StuckBars rows={stuck} />}
      </div>
    ),
  };
}

function goalsSection(review: Viewed<MonthReview>): ReviewSection | null {
  const { goals, month, today, tradingLocked } = review;
  if (goals.length === 0) return null;
  const own = goals.filter((goal) => goal.period === month && !(tradingLocked && goal.withResults)).length;
  return {
    name: "Goals",
    finding: own === 0 ? (goals.some((goal) => goal.period === month.slice(0, 4)) ? "The year so far" : "Long term") : `${goalsReached(review)} of ${counted(own, "goal")} reached`,
    body: <ListGroup label="Goals">{goals.map((goal) => <GoalRow key={goal.id} goal={goal} today={today} named />)}</ListGroup>,
    bare: true,
  };
}

/** What there is to say about a month. A part with nothing in it is left out. Patterns come with what to change. */
export function monthSections(review: Viewed<MonthReview>): ReviewSection[] {
  const { habits, trading, today, weekStart, tradingLocked } = review;
  return [
    highlightsSection(review),
    habits && { name: "Habits", finding: habitsFinding(habits), note: changeInWords(habits.change, "the month before"), chart: <MonthHeat days={habits.days} today={today} weekStart={weekStart} />, body: <HabitLists habits={habits} /> },
    moneySection(review),
    trading.length > 0 ? tradingSection(trading, tradingLocked) : null,
    restSection(review),
    goalsSection(review),
  ].filter((section) => section !== null);
}
