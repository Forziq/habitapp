// The Top 3 of a day and the task on the Now card (§3).
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { settings, topTasks } from "@/db/schema";
import { instantParts } from "@/lib/dates";
import { TOP_MAX, pickTop } from "@/lib/top-three";
import { invalid, notFound, parseInput } from "./errors";
import { currentDay, currentDayRange } from "./settings";
import { completionTimes, isOpenTask, listTasks, tasksByIds, tasksForDay, type TaskItem } from "./tasks";
import { calendarDate, id } from "./validation";

export type TopTask = TaskItem & {
  /** When it was ticked, HH:MM in Dublin. */
  doneAt: string | null;
};

export type TopThree = {
  date: string;
  /** In the chosen order. */
  tasks: TopTask[];
  /** false: nothing was chosen, so today shows the first three that are due. */
  chosen: boolean;
};

export const topThreeInput = z.strictObject({
  date: calendarDate.optional().describe("Today if left out. Today or later."),
  taskIds: z.array(id).max(TOP_MAX, `Pick at most ${TOP_MAX}.`).describe("Open tasks, in order. This replaces the day's list; an empty list clears it."),
});

const CANDIDATES = 60;

function chosenIds(date: string): number[] {
  return getDb().select({ id: topTasks.taskId }).from(topTasks).where(eq(topTasks.date, date)).orderBy(asc(topTasks.position)).all().map((row) => row.id);
}

function withTimes(items: TaskItem[]): TopTask[] {
  const times = completionTimes(items.filter((t) => t.completed).map((t) => t.id));
  return items.map((task) => {
    const at = times.get(task.id);
    return { ...task, doneAt: at ? instantParts(at.toISOString()).time : null };
  });
}

export function topThree(date?: string, now = new Date()): TopThree {
  const { day, start, end } = currentDayRange(now);
  const wanted = date ?? day;
  const due = wanted === day ? tasksForDay(day, start, end) : [];
  const { tasks, chosen } = pickTop(tasksByIds(chosenIds(wanted)), due);
  return { date: wanted, tasks: withTimes(tasks), chosen };
}

/** Replaces a day's Top 3. */
export function setTopThree(input: z.input<typeof topThreeInput>, now = new Date()): TopThree {
  const { date = currentDay(now), taskIds } = parseInput(topThreeInput, input);
  if (date < currentDay(now)) throw invalid("That day is over.");
  if (new Set(taskIds).size !== taskIds.length) throw invalid("Each task can only be picked once.");
  const already = new Set(topThree(date, now).tasks.map((t) => t.id));
  for (const taskId of taskIds) {
    if (!already.has(taskId) && !isOpenTask(taskId)) throw notFound("Unknown task, or it's done.");
  }
  getDb().transaction((tx) => {
    tx.delete(topTasks).where(eq(topTasks.date, date)).run();
    taskIds.forEach((taskId, position) => tx.insert(topTasks).values({ date, taskId, position }).run());
  });
  return topThree(date, now);
}

/** Open tasks to pick from: what's left of today's Top 3 first, then by due date. */
export function topCandidates(now = new Date()): TaskItem[] {
  const left = topThree(undefined, now).tasks.filter((t) => !t.completed);
  const first = new Set(left.map((t) => t.id));
  return [...tasksByIds([...first]), ...listTasks({ limit: CANDIDATES }).filter((t) => !first.has(t.id))];
}

/** The task Egor put on the Now card today, while it's still open. */
export function pickedNowTask(now = new Date()): TaskItem | null {
  const row = getDb().select({ taskId: settings.nowTaskId, date: settings.nowTaskDate }).from(settings).get();
  if (!row?.taskId || row.date !== currentDay(now) || !isOpenTask(row.taskId)) return null;
  return tasksByIds([row.taskId])[0] ?? null;
}

/** Puts a task on the Now card for today, or with null goes back to the first of the Top 3. */
export function setNowTask(taskId: number | null, now = new Date()): TaskItem | null {
  const value = parseInput(id.nullable(), taskId);
  if (value !== null && !isOpenTask(value)) throw notFound("Unknown task, or it's done.");
  getDb().update(settings).set({ nowTaskId: value, nowTaskDate: value === null ? null : currentDay(now) }).run();
  return pickedNowTask(now);
}
