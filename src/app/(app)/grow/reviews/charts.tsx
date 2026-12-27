import { Check } from "lucide-react";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { Badge } from "@/components/Badge";
import { AfterWrapUp } from "@/components/Calm";
import { Bars } from "@/components/Bars";
import { buttonClass } from "@/components/Button";
import { LineChart } from "@/components/LineChart";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Meter } from "@/components/Meter";
import { dayMonth, shortDate, weekdayName } from "@/lib/dates";
import { addDays, startOfWeek, type WeekStart } from "@/lib/day";
import { ENERGY_LABELS, type Energy } from "@/lib/energy";
import { streakText } from "@/lib/habits";
import { DAY_PARTS, type EnergyPart, type Pattern, type StuckRow } from "@/lib/reviews";
import { formatSleep } from "@/lib/sleep";
import { STUCK_LABELS, STUCK_REASONS } from "@/lib/stuck";
import { formatPnl, KIND_LABELS, MIN_GROUP, MOOD_LABELS, SOL_CURRENCY, solFigure } from "@/lib/trading";
import type { HabitsPart, MonthReview, TradingPart } from "@/server/services/reviews";
import type { TaskRef } from "@/server/services/task-moves";
import { NetSteps } from "../../track/trading/charts/NetSteps";
import { NetThread } from "../../track/trading/charts/Threads";

const initial = (date: string) => weekdayName(date).charAt(0);
const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

/** The figures behind a chart, on tap. */
export function Why({ label = "Why?", children }: { label?: string; children: ReactNode }) {
  return (
    <details className="group">
      <summary className={`${buttonClass("quiet", "small")} w-fit cursor-pointer list-none group-open:mb-3 [&::-webkit-details-marker]:hidden`}>{label}</summary>
      {children}
    </details>
  );
}

/** A few words above a part of a panel. */
export function PartName({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <h3 className="text-small flex min-h-6 items-center justify-between gap-3 font-medium text-ink-2">
      {children}
      {aside}
    </h3>
  );
}

export function TaskRows({ label, tasks }: { label: string; tasks: TaskRef[] }) {
  return (
    <div>
      <PartName>{label}</PartName>
      <ul className="divide-y divide-line">
        {tasks.map((task) => (
          <li key={task.id} className="flex min-h-12 items-center justify-between gap-3 py-1.5">
            <span className="min-w-0 text-sm font-medium wrap-anywhere">{task.title}</span>
            {task.dueDate && <span className="mono shrink-0 text-xs text-ink-2">{dayMonth(task.dueDate)}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

// Habits -----------------------------------------------------------------------------------------

/** How much of each day's habits was done. */
export function WeekBars({ days, today }: { days: HabitsPart["days"]; today: string }) {
  const percent = ({ done, due }: { done: number; due: number }) => (due === 0 ? 0 : Math.round((done / due) * 100));
  const over = days.filter((day) => day.due > 0);
  return (
    <Bars
      height={96}
      most={100}
      label={`Habits done by day: ${over.map((day) => `${weekdayName(day.date)} ${day.done} of ${day.due}`).join(", ") || "nothing yet"}`}
      bars={days.map((day) => ({ key: day.date, value: percent(day), figure: `${day.done}/${day.due}`, labelled: true, tick: initial(day.date), current: day.date === today, title: `${weekdayName(day.date)}: ${day.done} of ${day.due}` }))}
    />
  );
}

const SHADES = ["", "bg-ink/18 text-ink", "bg-ink/38 text-ink", "bg-ink/64 text-ground", "bg-ink text-ground"];

/** How dark a day is: the more of its habits were done, the darker. */
export const shadeOf = ({ done, due }: { done: number; due: number }) => SHADES[done === 0 || due === 0 ? 0 : Math.max(1, Math.floor((done / due) * 4))];

export function HeatKey() {
  return (
    <p aria-hidden className="mt-3 flex items-center justify-center gap-1.5 text-xs text-ink-2">
      None
      <span className="size-3 rounded-[3px] inset-ring inset-ring-line" />
      {SHADES.slice(1).map((one) => <span key={one} className={`size-3 rounded-[3px] ${one}`} />)}
      All
    </p>
  );
}

/** The month as a calendar: the darker a day, the more of its habits were done. */
export function MonthHeat({ days, today, weekStart }: { days: HabitsPart["days"]; today: string; weekStart: WeekStart }) {
  const known = days.filter((day) => day.due > 0);
  const full = known.filter((day) => day.done === day.due).length;
  const first = days[0].date;
  const start = startOfWeek(first, weekStart);
  const week = Array.from({ length: 7 }, (_, index) => addDays(start, index));
  const lead = week.filter((date) => date < first).length;
  return (
    <div>
      <div role="img" aria-label={`Habits by day: all of them on ${full} of ${counted(known.length, "day")}`} className="mx-auto grid max-w-92 grid-cols-7 gap-1.5">
        {week.map((date) => <span key={date} aria-hidden className="text-tick text-center text-ink-2">{initial(date)}</span>)}
        {days.map((day, index) => (
          <span
            key={day.date}
            aria-hidden
            title={day.due > 0 ? `${shortDate(day.date)}: ${day.done} of ${day.due}` : undefined}
            style={index === 0 ? ({ gridColumnStart: lead + 1 } as CSSProperties) : undefined}
            className={`mono grid aspect-square place-items-center rounded-lg text-xs ${day.date > today ? "border border-dashed border-ink-3 text-ink-2" : shadeOf(day) || "text-ink-2 inset-ring inset-ring-line"} ${day.date === today ? "outline-2 outline-accent" : ""}`}
          >
            {Number(day.date.slice(8))}
          </span>
        ))}
      </div>
      <HeatKey />
    </div>
  );
}

function HabitRows({ habits }: { habits: HabitsPart["habits"] }) {
  return (
    <ul className="divide-y divide-line">
      {habits.map((habit) => {
        const change = habit.percent === null || habit.before === null ? 0 : habit.percent - habit.before;
        return (
          <li key={habit.id}>
            <Link href={`/habits/${habit.id}`} className="flex min-h-14 items-center gap-4 rounded-field py-2 -outline-offset-2">
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 text-sm font-medium wrap-anywhere">{habit.name}</span>
                <Meter part={(habit.percent ?? 0) / 100} mark={habit.before === null ? undefined : habit.before / 100} label={habit.percent === null ? "Not due" : `${habit.done} of ${habit.due}${habit.before === null ? "" : `, ${habit.before}% the time before`}`} className="mt-2" />
              </span>
              <span className="w-16 shrink-0 text-right">
                <span className="mono block font-medium">{habit.percent === null ? "–" : `${habit.percent}%`}</span>
                {change !== 0 && <span className="mono block text-xs text-ink-2"><span className="sr-only">{change > 0 ? "up" : "down"} </span><span aria-hidden>{change > 0 ? "+" : "−"}</span>{Math.abs(change)}</span>}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** The best and the slipping habits, how long without a slip, and the rest on tap. */
export function HabitLists({ habits: { habits, best, slipping, quit } }: { habits: HabitsPart }) {
  return (
    <div className="flex flex-col gap-4">
      {best.length > 0 && <div><PartName>Going well</PartName><HabitRows habits={best} /></div>}
      {slipping.length > 0 && <div><PartName>Slipping</PartName><HabitRows habits={slipping} /></div>}
      {quit.length > 0 && (
        <div>
          <PartName>Without a slip</PartName>
          <ul className="divide-y divide-line">
            {quit.map((one) => (
              <li key={one.id} className="flex min-h-14 items-center justify-between gap-4 py-2">
                <span className="min-w-0">
                  <span className="block text-sm font-medium wrap-anywhere">{one.name}</span>
                  <span className="text-small text-ink-2">{one.slips === 0 ? "No slips" : counted(one.slips, "slip")} · longest {streakText(one.best, "day")}</span>
                </span>
                <span className="mono shrink-0 font-medium">{streakText(one.current, "day")}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {habits.length > best.length + slipping.length && <Why label="Every habit"><HabitRows habits={habits} /></Why>}
    </div>
  );
}

// Trading ----------------------------------------------------------------------------------------

export const netOf = ({ stats, currency }: TradingPart) => (currency === SOL_CURRENCY ? `${solFigure(stats.overall.net)} SOL` : formatPnl(stats.overall.net, currency));

/** Futures and forex results wait for the wrap-up; Solana's never do. */
export const isWithheld = ({ side }: TradingPart, locked: boolean) => locked && side === "futures_forex";

/** Reviews have no side of their own, so the lines that take a side's tint are drawn in ink. */
const PLAIN = { "--side": "var(--ink-3)", "--side-2": "var(--ink-3)" } as CSSProperties;

/** Each side apart: its net trade by trade, what was won, and the rules broken by the mood before. */
export function TradingCharts({ parts, locked }: { parts: TradingPart[]; locked: boolean }) {
  return (
    <div style={PLAIN} className="flex flex-col gap-6">
      {parts.map((part) => {
        const { overall, curve, brokenRules, byRules, moodRules } = part.stats;
        const broken = byRules.find((group) => group.key === "broken")?.trades ?? 0;
        const marked = moodRules.reduce((sum, one) => sum + one.marked, 0);
        const withheld = isWithheld(part, locked);
        const others = part.currencies.filter((one) => one !== part.currency);
        return (
          <div key={part.side} className="flex flex-col gap-3">
            <PartName aside={part.kind === "live" ? undefined : <Badge tone="dashed">{KIND_LABELS[part.kind]}</Badge>}>{part.name}</PartName>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              {/* With one side, the finding above has it already. */}
              {withheld && <AfterWrapUp />}
              {!withheld && parts.length > 1 && <span className={`figure-md whitespace-nowrap ${overall.net > 0 ? "text-up-text" : overall.net < 0 ? "text-down" : ""}`}>{netOf(part)}</span>}
              <span className="text-small text-ink-2">{withheld ? counted(overall.trades, "trade") : <>{parts.length > 1 && `${counted(overall.trades, "trade")} · `}{overall.wins} won, {overall.losses} lost</>}</span>
            </div>
            {withheld ? null : part.currency === SOL_CURRENCY ? <NetThread curve={curve} open={0} /> : <NetSteps curve={curve} currency={part.currency} />}
            {broken > 0 && <p className="text-small text-ink-2">{counted(broken, "trade")} broke a rule, most often “{brokenRules[0].name}”</p>}
            {marked > 0 && (
              <div>
                <PartName>Rules broken, by the mood before</PartName>
                <ul>
                  {moodRules.map((one) => (
                    <li key={one.mood} className="grid min-h-11 grid-cols-[3.5rem_minmax(0,1fr)_4.5rem] items-center gap-3">
                      <span className="text-sm font-medium">{MOOD_LABELS[one.mood]}</span>
                      <Meter part={one.broken / one.marked} label={`${one.broken} of ${counted(one.marked, "trade")} broke a rule`} />
                      <span aria-hidden className="mono text-right text-sm">{one.broken} of {one.marked}</span>
                    </li>
                  ))}
                </ul>
                {marked < MIN_GROUP && <p className="text-small text-ink-2">Under <span className="mono">{MIN_GROUP}</span> trades: too few to judge</p>}
              </div>
            )}
            {others.length > 0 && <p className="text-small text-ink-2">Trades in {others.join(" and ")} aren’t in here</p>}
          </div>
        );
      })}
    </div>
  );
}

// Sleep, energy and I'm stuck ----------------------------------------------------------------------

export function SleepChart({ sleep, days }: { sleep: NonNullable<MonthReview["sleep"]>; days: number }) {
  const day = (date: string) => Number(date.slice(8));
  const chart = {
    lines: [
      { points: [[1, sleep.target / 60], [days, sleep.target / 60]] as [number, number][], dashed: true },
      { points: sleep.nights.map(({ date, minutes }): [number, number] => [day(date), minutes / 60]), tips: sleep.nights.slice(1).map(({ date, minutes }) => `${dayMonth(date)}: ${formatSleep(minutes)}`) },
    ],
    label: `Sleep by night: ${formatSleep(sleep.average)} on average, ${sleep.good} of ${counted(sleep.nights.length, "night")} of ${formatSleep(sleep.target)} or more`,
    from: "1",
    to: String(days),
    format: (hours: number) => `${hours}h`,
  };
  return (
    <div>
      <LineChart {...chart} width={330} height={170} className="desk:hidden" />
      <LineChart {...chart} width={520} height={210} className="max-desk:hidden" />
      <p className="text-small mt-1.5 text-ink-2"><span className="mono">{sleep.good}</span> of <span className="mono">{sleep.nights.length}</span> nights reached {formatSleep(sleep.target)}, the dashed line</p>
    </div>
  );
}

const levelName = (level: number) => ENERGY_LABELS[(["low", "okay", "high"] as Energy[])[Math.min(2, Math.max(0, Math.round(level) - 1))]];

export function EnergyBars({ energy }: { energy: EnergyPart[] }) {
  const said = energy.map((one, index) => `${DAY_PARTS[index].label} ${one.level === null ? "not set" : `${levelName(one.level)}, set ${counted(one.times, "time")}`}`);
  return (
    <div>
      <PartName>Energy by time of day</PartName>
      <Bars height={84} most={3} label={`Energy: ${said.join("; ")}`} bars={energy.map((one, index) => ({ key: one.part, value: one.level ?? 0, figure: one.level === null ? "" : levelName(one.level), labelled: true, tick: DAY_PARTS[index].label, title: said[index] }))} />
    </div>
  );
}

export function StuckBars({ rows }: { rows: StuckRow[] }) {
  const most = Math.max(...rows.map((row) => row.total));
  return (
    <div>
      <PartName>I’m stuck, by kind of task</PartName>
      <ul className="divide-y divide-line">
        {rows.map((row) => (
          <li key={row.type} className="py-2.5">
            <span className="flex items-baseline justify-between gap-3 text-sm font-medium"><span className="min-w-0 wrap-anywhere">{row.type}</span><span className="mono">{row.total}</span></span>
            <Meter part={row.total / most} label={counted(row.total, "time")} className="my-2" />
            <span className="text-small text-ink-2">{STUCK_REASONS.filter((reason) => row.reasons[reason] > 0).sort((a, b) => row.reasons[b] - row.reasons[a]).map((reason) => `${STUCK_LABELS[reason]} ${row.reasons[reason]}`).join(" · ")}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Patterns -----------------------------------------------------------------------------------------

export function PatternRows({ patterns }: { patterns: Pattern[] }) {
  if (patterns.length === 0) {
    return <p className="flex items-center gap-2.5 text-sm text-ink-2"><Check aria-hidden strokeWidth={2.4} className="size-4 text-ok" />Nothing keeps happening</p>;
  }
  return (
    <ListGroup label="What keeps happening">
      {patterns.map((pattern) => <ListRow key={`${pattern.kind} ${pattern.title} ${pattern.detail}`} href={pattern.href ?? undefined} title={pattern.title} subtitle={pattern.detail} />)}
    </ListGroup>
  );
}
