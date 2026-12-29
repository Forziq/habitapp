"use client";

import { CalendarCheck, ChevronRight, Hourglass, Orbit, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/Button";
import { CountUp } from "@/components/CountUp";
import { Card } from "@/components/Card";
import { AFTER_WRAP_UP } from "@/lib/trading-calm";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { useOpenKey } from "@/components/useSheetDialog";
import { COUNTDOWNS_HREF } from "@/lib/countdowns";
import { dayMonth, monthName, relativeDay } from "@/lib/dates";
import { goalAmount, goalFigure, goalHref, goalStanding, goalTime, isMonthPeriod, longPeriod, periodKind, periodName, periodRange } from "@/lib/goals";
import { addMonths } from "@/lib/money";
import { quarterName } from "@/lib/reviews";
import { wrappedHref } from "@/lib/wrapped";
import type { GoalChoices, GoalView } from "@/server/services/goals";
import type { CountdownView } from "@/server/services/countdowns";
import type { ReviewsDue } from "@/server/services/reviews";
import type { Waiting } from "./reviews/QuarterWaiting";
import { GrowIcon } from "@/components/shell/icons";
import { GoalSheet, LONG_START } from "./GoalSheet";
import { GoalMeter, GoalRow, useGoalLocked } from "./parts";

const EARLIER_SHOWN = 5;

type Due = ReviewsDue & { quarter: Waiting | null };

/** Grow: this month's goal big, then the year's, then what is to come and what is over. */
export function GrowScreen({ today, goals, choices, due, aim, countdown, years, add }: { today: string; goals: GoalView[]; choices: GoalChoices; due: Due; /** The one thing to change this month, from the last review. */ aim: string; /** The nearest countdown. */ countdown: CountdownView | null; /** To look back on, the latest first. */ years: string[]; /** Opens with a new goal for this period. */ add: string | null }) {
  const router = useRouter();
  const [adding, setAdding] = useState<string | null>(add);
  const [allEarlier, setAllEarlier] = useState(false);
  const sheetKey = useOpenKey(adding !== null);
  const month = today.slice(0, 7);
  const year = today.slice(0, 4);
  const [first, ...others] = goals.filter((goal) => goal.period === month);
  const yearly = goals.filter((goal) => goal.period === year);
  /** Longer than a year: those running and those to come. */
  const long = goals.filter((goal) => periodKind(goal.period) === "long" && periodRange(goal.period).to >= today).sort((a, b) => periodRange(a.period).from.localeCompare(periodRange(b.period).from));
  const later = goals.filter((goal) => periodKind(goal.period) !== "long" && goal.period > (isMonthPeriod(goal.period) ? month : year)).sort((a, b) => a.period.localeCompare(b.period));
  // The last to end first. A year, or a long goal, comes before a month that ended with it.
  const earlier = goals
    .filter((goal) => periodRange(goal.period).to < today)
    .sort((a, b) => periodRange(b.period).to.localeCompare(periodRange(a.period).to) || periodRange(a.period).from.localeCompare(periodRange(b.period).from));
  const monthTitle = periodName(month, today);
  const plus = <Plus aria-hidden strokeWidth={2} className="size-4.5" />;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Goals"
        eyebrow="Grow"
        actions={goals.length > 0 && <IconButton label="Add a goal" variant={first ? "primary" : "outline"} onClick={() => setAdding(month)} icon={<Plus aria-hidden strokeWidth={2} className="size-5" />} />}
        desktopActions={goals.length > 0 && <Button variant={first ? "primary" : "quiet"} onClick={() => setAdding(month)}>{plus}Add a goal</Button>}
      />
      {goals.length === 0 ? (
        <>
          <EmptyState ring icon={GrowIcon} title="No goals yet" message="They fill themselves from your habits, tasks, trades, money and workouts.">
            <Button onClick={() => setAdding(month)}>{plus}Add a goal</Button>
          </EmptyState>
          <ReviewsDoor due={due} aim={aim} today={today} />
          <CountdownsDoor next={countdown} today={today} />
          <WrappedDoor years={years} today={today} />
        </>
      ) : (
        <div className="flex flex-col gap-6 desk:grid desk:grid-cols-2 desk:items-start">
          <div className="flex min-w-0 flex-col gap-6">
            {first ? (
              <MonthHero goal={first} today={today} title={monthTitle} />
            ) : (
              <Card as="section" hero aria-label={monthTitle} className="flex flex-col gap-4 p-5 desk:p-8">
                <h2 className="eyebrow">{monthTitle}</h2>
                <p className="text-title">No goal for this month</p>
                <Button onClick={() => setAdding(month)}>{plus}Set one</Button>
              </Card>
            )}
            {others.length > 0 && <Goals label={`Also in ${monthTitle}`} goals={others} today={today} />}
          </div>
          <div className="flex min-w-0 flex-col gap-6">
            <ReviewsDoor due={due} aim={aim} today={today} />
            {yearly.length > 0 && <Goals label={year} goals={yearly} today={today} />}
            {long.length > 0 ? (
              <Goals label="Long term" goals={long} today={today} />
            ) : (
              <Button variant="quiet" onClick={() => setAdding(longPeriod(month, addMonths(month, LONG_START - 1)))}>{plus}Add a long-term goal</Button>
            )}
            {later.length > 0 && <Goals label="Coming up" goals={later} today={today} named />}
            {earlier.length > 0 && (
              <Section label="Earlier">
                <ListGroup label="Earlier">{(allEarlier ? earlier : earlier.slice(0, EARLIER_SHOWN)).map((goal) => <GoalRow key={goal.id} goal={goal} today={today} named />)}</ListGroup>
                {!allEarlier && earlier.length > EARLIER_SHOWN && <Button variant="ghost" size="small" onClick={() => setAllEarlier(true)} className="self-start">Show all <span className="mono">{earlier.length}</span></Button>}
              </Section>
            )}
            <CountdownsDoor next={countdown} today={today} />
            <WrappedDoor years={years} today={today} />
          </div>
        </div>
      )}
      <GoalSheet key={sheetKey} open={adding !== null} onClose={() => setAdding(null)} today={today} choices={choices} yearGoals={goals.filter((goal) => !isMonthPeriod(goal.period))} draft={{ period: adding ?? month }} onAdded={(id, type) => type === "steps" && router.push(goalHref(id))} />
    </div>
  );
}

/** The way to the reviews: which one is waiting, and what the last one set out to change. */
function ReviewsDoor({ due: { week, month, quarter }, aim, today }: { due: Due; aim: string; today: string }) {
  const waiting = [!week.saved && `${dayMonth(week.from)} to ${dayMonth(week.to)}`, !month.saved && monthName(month.month, today), quarter !== null && quarterName(quarter.quarter)].filter((one) => one !== false);
  return (
    <Section label="Reviews">
      <ListGroup label="Reviews">
        <ListRow
          tall
          href="/grow/reviews"
          leading={<span className="grid size-10 place-items-center rounded-field bg-row text-ink-2"><CalendarCheck aria-hidden strokeWidth={1.8} className="size-5" /></span>}
          title="Week, month and quarter"
          subtitle={waiting.length === 0 ? "All done" : `Waiting: ${waiting.join(", ")}`}
        />
        {aim && <ListRow title={aim} subtitle={`One thing to change in ${monthName(today.slice(0, 7), today)}`} />}
      </ListGroup>
    </Section>
  );
}

/** The way to the countdowns, with the nearest one. */
function CountdownsDoor({ next, today }: { next: CountdownView | null; today: string }) {
  return (
    <Section label="Countdowns">
      <ListGroup label="Countdowns">
        <ListRow
          tall
          href={COUNTDOWNS_HREF}
          leading={<span className="grid size-10 place-items-center rounded-field bg-row text-ink-2"><Hourglass aria-hidden strokeWidth={1.8} className="size-5" /></span>}
          title={next ? next.name : "Count down to a day"}
          subtitle={next ? relativeDay(next.next, today) : "On Today and on your Home Screen"}
        />
      </ListGroup>
    </Section>
  );
}

/** The years to look back on. */
function WrappedDoor({ years, today }: { years: string[]; today: string }) {
  if (years.length === 0) return null;
  return (
    <Section label="Wrapped">
      <ListGroup label="Wrapped">
        {years.map((year) => (
          <ListRow
            key={year}
            tall
            href={wrappedHref(year)}
            leading={<span className="grid size-10 place-items-center rounded-field bg-row text-ink-2"><Orbit aria-hidden strokeWidth={1.8} className="size-5" /></span>}
            title={<>Your <span className="mono">{year}</span></>}
            subtitle={today.startsWith(year) ? "The year so far, a card at a time" : "The year, a card at a time"}
          />
        ))}
      </ListGroup>
    </Section>
  );
}

function Goals({ label, goals, today, named }: { label: string; goals: GoalView[]; today: string; named?: boolean }) {
  return (
    <Section label={label}>
      <ListGroup label={label}>{goals.map((goal) => <GoalRow key={goal.id} goal={goal} today={today} named={named} />)}</ListGroup>
    </Section>
  );
}

/** The month's goal, which is also the one on Today. */
function MonthHero({ goal, today, title }: { goal: GoalView; today: string; title: string }) {
  const { name, source, period, progress } = goal;
  const time = goalTime(progress, period, today);
  const locked = useGoalLocked(goal);
  return (
    <section aria-label={title}>
      <Link href={goalHref(goal.id)} className="glass glass-strong pressable flex flex-col gap-5 rounded-hero p-5 desk:p-8">
        <span className="flex items-start gap-3">
          <span className="min-w-0 flex-1">
            <span className="eyebrow block">{title}</span>
            <span className="text-title mt-1 block wrap-anywhere">{name}</span>
          </span>
          <ChevronRight aria-hidden strokeWidth={1.8} className="size-4.5 shrink-0 text-ink-3" />
        </span>
        {locked ? <span className="text-sm text-ink-2">{AFTER_WRAP_UP}</span> : <>
        <span className="block">
          <span className="figure-xl block tracking-[-0.03em]"><CountUp text={goalFigure(progress.value, source)} /></span>
          <span className="mt-1 block text-sm text-ink-2">of <span className="mono">{goalAmount(progress.target, source)}</span></span>
        </span>
        <GoalMeter goal={goal} />
        <span className="flex flex-wrap justify-between gap-x-4 text-sm text-ink-2">
          <span>{goalStanding(progress, source)}</span>
          {time && <span>{time}</span>}
        </span>
        </>}
      </Link>
    </section>
  );
}
