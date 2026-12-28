"use client";

import { ArrowDown, ArrowUp } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/Badge";
import { Card } from "@/components/Card";
import { DaySquare } from "@/components/DaySquare";
import { dayMonth, shortDate } from "@/lib/dates";
import { scheduleLabel, targetLabel, type HabitDay } from "@/lib/habits";
import type { HabitCard } from "@/server/services/habit-stats";
import { Emoji } from "./HabitsView";

type SortKey = "name" | "currentStreak" | "bestStreak";

const COMPARE: Record<SortKey, (a: HabitCard, b: HabitCard) => number> = {
  name: (a, b) => a.name.localeCompare(b.name, "en-GB"),
  currentStreak: (a, b) => b.currentStreak - a.currentStreak,
  bestStreak: (a, b) => b.bestStreak - a.bestStreak,
};

const STATE_WORDS: Record<HabitDay["state"], string> = { done: "done", part: "part done", skipped: "skipped", paused: "paused", missed: "not done", covered: "not needed", off: "not due" };

/** "Thu 10 Dec · 6 of 8 glasses · big gym day" */
export function dayTooltip(habit: Pick<HabitCard, "type" | "target" | "unit">, day: HabitDay): string {
  const amount = habit.type === "count" || habit.type === "duration";
  const unit = habit.type === "duration" ? "min" : habit.unit;
  const what =
    amount && (day.value > 0 || day.scheduled)
      ? `${day.value.toLocaleString("en-GB")} of ${habit.target.toLocaleString("en-GB")}${unit ? ` ${unit}` : ""}`
      : STATE_WORDS[day.state];
  return [shortDate(day.date), what, day.note].filter(Boolean).join(" · ");
}

/** Desktop: every habit in a table that sorts by name, streak or best. The user's own order is the default. */
export function HabitsTable({ habits }: { habits: HabitCard[] }) {
  const router = useRouter();
  const [sort, setSort] = useState<SortKey | null>(null);
  const rows = sort ? [...habits].sort(COMPARE[sort]) : habits;

  const head = "h-11 border-b border-line px-3.5 text-left";
  const cell = "h-15 border-b border-line px-3.5 group-last/row:border-b-0";
  const sortable = (key: SortKey, label: string, className: string) => (
    <th scope="col" aria-sort={sort === key ? (key === "name" ? "ascending" : "descending") : undefined} className={`${head} ${className}`}>
      <button type="button" onClick={() => setSort(sort === key ? null : key)} className={`eyebrow inline-flex h-11 items-center gap-1 rounded-field hover:text-ink! ${sort === key ? "text-ink!" : "text-ink-2!"}`}>
        {label}
        {sort === key && (key === "name" ? <ArrowUp aria-hidden className="size-3" /> : <ArrowDown aria-hidden className="size-3" />)}
      </button>
    </th>
  );
  const plain = (label: string, className: string) => <th scope="col" className={`eyebrow text-ink-2! ${head} ${className}`}>{label}</th>;

  return (
    <div className="flex flex-col gap-3 max-desk:hidden">
      <Card className="p-4">
        <table className="w-full table-fixed border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              {sortable("name", "Habit", "")}
              {plain("Schedule", "w-[21%]")}
              {plain("Reminder", "w-26 max-[1399px]:hidden")}
              {sortable("currentStreak", "Streak", "w-26")}
              {sortable("bestStreak", "Best", "w-24")}
              {plain("Last 14 days", "w-68")}
            </tr>
          </thead>
          <tbody>
            {rows.map((habit) => {
              const done = habit.recent.filter((day) => day.state === "done").length;
              const unit = (n: number) => `${habit.streakUnit}${n === 1 ? "" : "s"}`;
              return (
                <tr
                  key={habit.id}
                  onClick={(e) => {
                    if (!(e.target as HTMLElement).closest("a, button")) router.push(`/habits/${habit.id}`);
                  }}
                  className="group/row cursor-pointer transition-colors duration-fast hover:bg-row"
                >
                  <th scope="row" className={`${cell} text-left text-control font-medium`}>
                    <span className="flex items-center gap-3">
                      <span className="grid w-6 shrink-0 place-items-center"><Emoji habit={habit} /></span>
                      <Link href={`/habits/${habit.id}`} className="min-w-0 wrap-anywhere">{habit.name}</Link>
                    </span>
                  </th>
                  <td className={cell}>
                    <span className="flex flex-wrap items-center gap-2">
                      {habit.pausedUntil ? <Badge tone="dashed">Paused until {dayMonth(habit.pausedUntil)}</Badge> : habit.type === "quit" ? "Quit" : [scheduleLabel(habit), targetLabel(habit)].filter(Boolean).join(" · ")}
                      {habit.healthMetric && <Badge tone="good">Auto</Badge>}
                      {habit.streakGroup !== null && <Badge>Shared streak</Badge>}
                    </span>
                  </td>
                  <td className={`${cell} max-[1399px]:hidden ${habit.reminderTime ? "mono" : "text-ink-2"}`}>{habit.reminderTime ?? "None"}</td>
                  <td className={`${cell} mono`}>{habit.currentStreak} {unit(habit.currentStreak)}</td>
                  <td className={`${cell} mono text-ink-2`}>{habit.bestStreak}</td>
                  <td className={cell}>
                    {habit.type === "quit" ? (
                      <span className="text-ink-2">{habit.lastSlipDate ? `Last slip ${dayMonth(habit.lastSlipDate)}` : "No slips yet"}</span>
                    ) : (
                      <span role="img" aria-label={`${done} of the last 14 days done`} className="flex gap-[3px]">
                        {habit.recent.map((day) => <DaySquare key={day.date} state={day.state} title={dayTooltip(habit, day)} />)}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
      <p className="text-small px-1 text-ink-2">Full: done · half: part · dashed: skipped or paused · faint: missed{habits.some((habit) => habit.streakGroup !== null) && " · outlined: not needed"}</p>
    </div>
  );
}
