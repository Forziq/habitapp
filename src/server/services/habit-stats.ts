// Read-only figures worked out from the habit logs, for the screens and the API.
import { addDays, dublinParts, startOfWeek, type WeekStart } from "@/lib/day";
import {
  completion,
  dailyAverage,
  firstDay,
  habitDays,
  historyWeeks,
  percent,
  sumCompletion,
  type Completion,
  type HabitDay,
} from "@/lib/habits";
import { habitsWithLogs, summarise, type HabitSummary, type HabitWithLogs } from "./habits";

const HISTORY_WEEKS = 12;
const RECENT_DAYS = 14;

/** A habit with the strips and percentages its rows show. */
export type HabitCard = HabitSummary & {
  week: HabitDay[];
  /** The last 14 days, today last. */
  recent: HabitDay[];
  last30: number | null;
  /** Days with something logged: what deleting it would lose. */
  loggedDays: number;
};

export type Rate = Completion & { percent: number | null };

export type HabitOverview = {
  /** Every habit, archived ones included. */
  habits: HabitCard[];
  /** Active habits only, from here down. */
  thisWeek: Rate & {
    /** Points up or down on the whole of last week. */
    change: number | null;
    /** Habits done a day so far this week. */
    perDay: number;
    days: (Completion & { date: string })[];
  };
  last30: Rate;
};

const rate = (value: Completion): Rate => ({ ...value, percent: percent(value) });

function sinceOf({ row, logs }: HabitWithLogs): string {
  return firstDay(dublinParts(row.createdAt).date, logs);
}

export function habitOverview(today: string, weekStart: WeekStart): HabitOverview {
  const weekFrom = startOfWeek(today, weekStart);
  const all = habitsWithLogs().map((entry) => {
    const { row, logs } = entry;
    const since = sinceOf(entry);
    const between = (from: string, to: string) => habitDays(row, logs, from, to, today, since);
    const month = between(addDays(today, -29), today);
    return {
      active: row.archivedAt === null,
      loggedDays: logs.size,
      week: between(weekFrom, addDays(weekFrom, 6)),
      lastWeek: between(addDays(weekFrom, -7), addDays(weekFrom, -1)),
      month,
      summary: summarise(entry, today),
      recent: month.slice(-RECENT_DAYS),
    };
  });

  const active = all.filter((h) => h.active);
  const total = (pick: (habit: (typeof all)[number]) => HabitDay[]) => rate(sumCompletion(active.map((h) => completion(pick(h), today))));
  const thisWeek = total((h) => h.week);
  const lastWeek = total((h) => h.lastWeek);
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(weekFrom, i);
    const due = active.map((h) => h.week[i]).filter((d) => d.scheduled);
    return { date, done: due.filter((d) => d.state === "done").length, due: due.length };
  });

  return {
    habits: all.map(({ summary, week, recent, month, loggedDays }) => ({ ...summary, week, recent, loggedDays, last30: percent(completion(month, today)) })),
    thisWeek: {
      ...thisWeek,
      change: thisWeek.percent === null || lastWeek.percent === null ? null : thisWeek.percent - lastWeek.percent,
      perDay: thisWeek.done / days.filter((d) => d.date <= today).length,
      days,
    },
    last30: total((h) => h.month),
  };
}

export type HabitHistory = {
  habit: HabitSummary;
  /** The first day that counts: when it was added, or its first log. */
  since: string;
  last30: Rate;
  /** Average value a day over the last 30 days. */
  average: number | null;
  timesDone: number;
  loggedDays: number;
  /** The last 30 days, today last. */
  days: HabitDay[];
  /** The last 12 weeks, the one with today last. */
  weeks: HabitDay[][];
};

export function habitHistory(habitId: number, today: string, weekStart: WeekStart): HabitHistory {
  const [entry] = habitsWithLogs(habitId);
  const { row, logs } = entry;
  const since = sinceOf(entry);
  const days = habitDays(row, logs, addDays(today, -29), today, today, since);
  return {
    habit: summarise(entry, today),
    since,
    last30: rate(completion(days, today)),
    average: dailyAverage(days, today),
    timesDone: habitDays(row, logs, since, today, today, since).filter((d) => d.state === "done").length,
    loggedDays: logs.size,
    days,
    weeks: historyWeeks(row, logs, today, since, weekStart, HISTORY_WEEKS),
  };
}
