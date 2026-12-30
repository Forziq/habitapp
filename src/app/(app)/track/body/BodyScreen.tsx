import { ChevronLeft, ChevronRight, HeartPulse } from "lucide-react";
import { Bars } from "@/components/Bars";
import { CountUp } from "@/components/CountUp";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { TickMark } from "@/components/Tick";
import type { BodyDay } from "@/lib/body";
import { dayMonth, weekdayName } from "@/lib/dates";
import { addDays } from "@/lib/day";
import { estimateWords, formatSleep } from "@/lib/sleep";
import type { BodyViewData } from "@/server/queries";

const PATH = "/track/body";
const thousands = (steps: number) => (steps < 1000 ? String(steps) : `${(steps / 1000).toFixed(1)}k`);
/** "7h12", to stand above a bar. */
const shortSleep = (minutes: number) => `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}`;
const initial = (date: string) => weekdayName(date).charAt(0);

/** What a figure is, and how it compares with the week before. */
function inWords(now: number | null, before: number | null, unit: string, write: (amount: number) => string, none: string): string {
  if (now === null) return none;
  if (before === null) return unit;
  if (now === before) return `${unit}, the same as the week before`;
  return `${unit}, ${write(Math.abs(now - before))} ${now > before ? "more" : "less"} than the week before`;
}

/** A week of Body: sleep big, then steps and workouts, each beside the week before. */
export function BodyScreen({ today, week, inUse, workoutHabits }: BodyViewData) {
  const { from, to, days, summary, before } = week;
  const current = from <= today && today <= to;
  const next = addDays(from, 7);
  const name = current ? "This week" : `${dayMonth(from)} to ${dayMonth(to)}`;
  const chevron = "size-5";

  if (!inUse) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Body" back={{ href: "/track", label: "Track" }} />
        <EmptyState icon={HeartPulse} title="Nothing from Apple Health yet" message="A shortcut on your iPhone sends steps and workouts. The Bedtime shortcut fills in sleep.">
          <Button href="/settings/integrations">Set it up</Button>
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Body" back={{ href: "/track", label: "Track" }} />
      <div className="flex flex-col gap-6 desk:grid desk:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] desk:items-start">
        <Card as="section" hero aria-label={`Sleep, ${name.toLowerCase()}`} className="flex flex-col gap-5 p-5 desk:p-8">
          <div className="-mx-2 -mt-2 flex items-center justify-between gap-2">
            <IconButton variant="plain" label="The week before" href={`${PATH}?week=${addDays(from, -7)}`} icon={<ChevronLeft aria-hidden strokeWidth={1.8} className={chevron} />} />
            <h2 className="eyebrow text-center text-ink-2!">{name}</h2>
            {current ? (
              <span className="size-11" />
            ) : (
              <IconButton variant="plain" label="The week after" href={next <= today && today <= addDays(next, 6) ? PATH : `${PATH}?week=${next}`} icon={<ChevronRight aria-hidden strokeWidth={1.8} className={chevron} />} />
            )}
          </div>
          <div>
            <p className="figure-xl tracking-[-0.03em]"><CountUp text={summary.sleep === null ? "–" : formatSleep(summary.sleep)} /></p>
            <p className="mt-1 text-sm text-ink-2">{inWords(summary.sleep, before.summary.sleep, ["of sleep a night", estimateWords(summary.estimated, summary.nights)].filter(Boolean).join(", "), formatSleep, "No sleep or alarm for these nights")}</p>
          </div>
          <DayChart days={days} before={before.days} today={today} height={120} what="Sleep" of={(day) => day.sleepMinutes} guessed={(day) => day.sleepEstimated} write={formatSleep} short={shortSleep} />
          <Key estimate={summary.estimated > 0} />
        </Card>

        <div className="flex min-w-0 flex-col gap-6">
          <Section label="Steps">
            <Card className="flex flex-col gap-4 p-5">
              <div>
                <p className="figure-md">{summary.steps === null ? "–" : summary.steps.toLocaleString("en-GB")}</p>
                <p className="text-small text-ink-2">{inWords(summary.steps, before.summary.steps, "a day", (steps) => steps.toLocaleString("en-GB"), current ? "No whole day yet" : "No steps sent for these days")}</p>
              </div>
              <DayChart days={days} before={before.days} today={today} height={80} what="Steps" of={(day) => day.steps} write={(steps) => steps.toLocaleString("en-GB")} short={thousands} />
            </Card>
          </Section>
          <Section label="Workouts">
            <Card className="flex flex-col gap-4 p-5">
              <div>
                <p className="figure-md">{summary.workouts}<span className="font-sans text-base font-medium text-ink-2"> {summary.workouts === 1 ? "day" : "days"}</span></p>
                <p className="text-small text-ink-2">{before.summary.workouts} the week before</p>
              </div>
              <WorkoutRow label={name} days={days} today={today} />
              <p aria-hidden className="-mb-2 text-xs text-ink-2">The week before</p>
              <WorkoutRow label="The week before" days={before.days} today={today} small />
              {workoutHabits.length === 0 && <Button variant="quiet" size="small" href="/habits" className="self-start">Link a habit to Workouts</Button>}
            </Card>
          </Section>
        </div>
      </div>
    </div>
  );
}

/** What the two kinds of bar are. */
function Key({ estimate }: { estimate: boolean }) {
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
      <span className="flex items-center gap-1.5"><span aria-hidden className="h-3 w-2.5 rounded-t-[3px] bg-ink" />That day</span>
      {estimate && <span className="flex items-center gap-1.5"><span aria-hidden className="h-3 w-2.5 rounded-t-[3px] border-[1.5px] border-b-0 border-dashed border-ink bg-row" />Estimate, from your alarm</span>}
      <span className="flex items-center gap-1.5"><span aria-hidden className="h-3 w-2.5 rounded-t-[3px] border-[1.5px] border-b-0 border-ink-3" />The week before</span>
    </p>
  );
}

/** Seven days as pairs of bars: the week before outlined, this one solid. */
function DayChart({ days, before, today, height, what, of, guessed = () => false, write, short }: {
  days: BodyDay[];
  before: BodyDay[];
  today: string;
  height: number;
  what: string;
  of: (day: BodyDay) => number | null;
  /** Its figure is an estimate. */
  guessed?: (day: BodyDay) => boolean;
  write: (value: number) => string;
  short: (value: number) => string;
}) {
  const said = (day: BodyDay) => (of(day) === null ? null : `${weekdayName(day.date)} ${write(of(day)!)}${guessed(day) ? ", estimate" : ""}`);
  const list = (all: BodyDay[]) => all.map(said).filter(Boolean).join(", ") || "nothing sent";
  return (
    <Bars
      height={height}
      className="gap-1.5"
      label={`${what} by day: ${list(days)}. The week before: ${list(before)}`}
      bars={days.map((day, index) => ({
        key: day.date,
        value: of(day) ?? 0,
        before: of(before[index]) ?? 0,
        figure: short(of(day) ?? 0),
        labelled: true,
        estimate: guessed(day),
        tick: initial(day.date),
        current: day.date === today,
        title: said(day) ?? undefined,
      }))}
    />
  );
}

/** One mark a day: a check where there was a workout. */
function WorkoutRow({ label, days, today, small }: { label: string; days: BodyDay[]; today: string; small?: boolean }) {
  const done = days.filter((day) => day.workout).map((day) => weekdayName(day.date));
  return (
    <div role="img" aria-label={`${label}: ${done.length > 0 ? done.join(", ") : "none"}`} className={`grid grid-cols-7 justify-items-center ${small ? "opacity-80" : ""}`}>
      {days.map((day) => (
        <span key={day.date} className="flex flex-col items-center gap-1.5">
          {!small && <span className={`text-tick ${day.date === today ? "font-medium text-accent" : "text-ink-2"}`}>{initial(day.date)}</span>}
          {day.date > today ? <span className={`rounded-full border-[1.5px] border-dashed border-ink-3 ${small ? "size-5" : "size-[30px]"}`} /> : <TickMark done={day.workout} className={small ? "size-5" : "size-[30px]"} />}
        </span>
      ))}
    </div>
  );
}
