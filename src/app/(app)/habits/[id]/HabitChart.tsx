"use client";

import { useState, type CSSProperties } from "react";
import { Card } from "@/components/Card";
import { SegmentedControl } from "@/components/SegmentedControl";
import { dayMonth } from "@/lib/dates";
import { dailyAverage, type HabitDay } from "@/lib/habits";
import type { HabitSummary } from "@/server/services/habits";
import { dayTooltip } from "../HabitsTable";

type Bar = { key: string; value: number; title: string };

const HEIGHT = 150;

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Desktop: a count habit's value per day against its target. The long range averages each week. */
export function HabitChart({ habit, days, weeks, today }: { habit: HabitSummary; days: HabitDay[]; weeks: HabitDay[][]; today: string }) {
  const [range, setRange] = useState<"days" | "weeks">("days");
  const unit = habit.unit ?? "";

  const bars: Bar[] =
    range === "days"
      ? days.map((day) => ({ key: day.date, value: day.value, title: dayTooltip(habit, day) }))
      : weeks.map((week) => {
          const value = dailyAverage(week, today) ?? 0;
          const rounded = value.toLocaleString("en-GB", { maximumFractionDigits: 1 });
          return { key: week[0].date, value, title: `Week of ${dayMonth(week[0].date)} · ${rounded} ${unit}`.trim() + " a day" };
        });

  // The target sits at 80% of the height, unless a day went far over it.
  const top = Math.max(habit.target * 1.25, ...bars.map((bar) => bar.value));
  const heightOf = (value: number) => (value / top) * HEIGHT;
  const ticks = [bars[0], bars[Math.floor(bars.length / 2) - 1], bars[bars.length - 1]];

  return (
    <Card index={4} as="section" aria-labelledby="chart-heading" className="p-4 max-desk:hidden desk:col-start-1">
      <div className="flex items-center justify-between gap-4">
        <h2 id="chart-heading" className="text-head">{unit ? `${capitalise(unit)} per day` : "Per day"}</h2>
        <SegmentedControl
          name="chart-range"
          legend="Range"
          hideLegend
          options={[{ value: "days", label: "30 days" }, { value: "weeks", label: "12 weeks" }]}
          value={range}
          onChange={setRange}
          className="w-50"
        />
      </div>
      <div
        role="img"
        aria-label={`${range === "days" ? "Last 30 days" : "Last 12 weeks, average a day"}. Target ${habit.target.toLocaleString("en-GB")} ${unit}. Latest: ${bars[bars.length - 1].title}.`}
        className="relative mt-4 flex items-end gap-1.5 border-b border-line"
        style={{ height: HEIGHT }}
      >
        {bars.map((bar, index) => (
          <div
            // Counted from the newest bar, so a range switch morphs bars instead of replacing them.
            key={bars.length - index}
            title={bar.title}
            style={{ height: heightOf(bar.value), "--i": index } as CSSProperties}
            className="bar-y min-w-0 flex-1 origin-bottom rounded-t-[3px] bg-accent-ring transition-[height] duration-step ease-standard hover:bg-accent"
          />
        ))}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 border-t-[1.5px] border-dashed border-line-strong" style={{ bottom: heightOf(habit.target) }} />
        <span aria-hidden className="text-tick pointer-events-none absolute right-0 rounded-badge bg-surface px-1 py-0.5 text-ink-3" style={{ bottom: heightOf(habit.target) + 3 }}>
          target {habit.target.toLocaleString("en-GB")}
        </span>
      </div>
      <div aria-hidden className="text-tick mt-1.5 flex justify-between text-ink-3">
        {ticks.map((bar) => <span key={bar.key}>{dayMonth(bar.key)}</span>)}
      </div>
    </Card>
  );
}
