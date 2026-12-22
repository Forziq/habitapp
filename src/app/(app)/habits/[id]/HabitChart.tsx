"use client";

import { useState } from "react";
import { Bars, type Bar } from "@/components/Bars";
import { Card } from "@/components/Card";
import { Section } from "@/components/Section";
import { SegmentedControl } from "@/components/SegmentedControl";
import { capitalise, dayMonth } from "@/lib/dates";
import { dailyAverage, type HabitDay } from "@/lib/habits";
import type { HabitSummary } from "@/server/services/habits";
import { dayTooltip } from "../HabitsTable";

const PHONE_DAYS = 14;

/** A count habit's value a day against its target: 14 days on the phone, 30 days or 12 weeks on desktop. The long range averages each week. */
export function HabitChart({ habit, days, weeks, today }: { habit: HabitSummary; days: HabitDay[]; weeks: HabitDay[][]; today: string }) {
  const [range, setRange] = useState<"days" | "weeks">("days");
  const unit = habit.type === "duration" ? "minutes" : (habit.unit ?? "");
  const title = unit ? `${capitalise(unit)} a day` : "A day";
  const target = habit.target.toLocaleString("en-GB");

  const recent = days.slice(-PHONE_DAYS);
  const lowest = Math.min(...recent.slice(0, -1).map((day) => day.value));
  const phone: Bar[] = recent.map((day) => ({
    key: day.date,
    value: day.value,
    tick: String(Number(day.date.slice(8))),
    title: dayTooltip(habit, day),
    current: day.date === today,
    // Only the bars that say something: the lowest and today.
    labelled: habit.target < 1000 && (day.date === today || day.value === lowest),
  }));

  const desktop: Bar[] =
    range === "days"
      ? days.map((day, index) => ({ key: String(days.length - index), value: day.value, title: dayTooltip(habit, day), current: day.date === today, tick: index % 5 === 0 ? String(Number(day.date.slice(8))) : "" }))
      : weeks.map((week, index) => {
          const value = dailyAverage(week, today) ?? 0;
          const rounded = value.toLocaleString("en-GB", { maximumFractionDigits: 1 });
          const current = index === weeks.length - 1;
          return { key: String(weeks.length - index), value, title: `Week of ${dayMonth(week[0].date)} · ${rounded} ${unit}`.trim() + " a day", current, tick: index % 3 === 0 ? dayMonth(week[0].date) : "" };
        });
  const label = (what: string, latest: Bar) => `${what}. Target ${target} ${unit}. Latest: ${latest.title}.`;

  return (
    <>
      <Section label={title} title={`Last ${PHONE_DAYS} days`} aside={<>Target <span className="mono">{target}</span></>} className="desk:hidden">
        <Card className="p-5">
          <Bars bars={phone} height={104} target={habit.target} className="gap-[3px]" label={label(`Last ${PHONE_DAYS} days`, phone[phone.length - 1])} />
        </Card>
      </Section>
      <Card as="section" aria-label={title} className="p-6 max-desk:hidden">
        <div className="mb-3 flex items-center justify-between gap-4">
          <h2 className="eyebrow">{title} · target {target}</h2>
          <SegmentedControl name="chart-range" legend="Range" hideLegend options={[{ value: "days", label: "30 days" }, { value: "weeks", label: "12 weeks" }]} value={range} onChange={setRange} className="w-56" />
        </div>
        <Bars bars={desktop} height={130} target={habit.target} className="gap-1" label={label(range === "days" ? "Last 30 days" : "Last 12 weeks, average a day", desktop[desktop.length - 1])} />
      </Card>
    </>
  );
}
