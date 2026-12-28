// What iPhone Shortcuts and Siri need: habits found by the name you say, and short sentences back.
import { relativeDay, shortDate } from "@/lib/dates";
import { countedToday, eitherOf } from "@/lib/habits";
import { momentOf } from "@/lib/schedule";
import { invalid, notFound, parseInput } from "./errors";
import { classesBetween } from "./classes";
import type { ReadingPrompt } from "@/lib/media";
import { listHabits, MAX_LOG_VALUE, logRow, type HabitSummary } from "./habits";
import { logHabit } from "./reading";
import { currentClock } from "./settings";
import type { TaskItem } from "./tasks";
import { getToday } from "./today";
import { calendarDate } from "./validation";

const listFormat = new Intl.ListFormat("en-GB", { type: "conjunction" });
const orFormat = new Intl.ListFormat("en-GB", { type: "disjunction" });

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/** Lower case, accents and emoji gone, words split by single spaces: "☕️ Café  time" → "cafe time". */
export function nameKey(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** "Water (3 of 8 glasses)" */
function habitProgress(h: HabitSummary): string {
  if (h.weekProgress) return `${h.name} (${h.weekProgress.done} of ${h.weekProgress.target} this week)`;
  if (h.type === "count") return `${h.name} (${h.todayValue} of ${[h.target, h.unit].filter(Boolean).join(" ")})`;
  if (h.type === "duration") return `${h.name} (${h.todayValue} of ${h.target} min)`;
  return h.name;
}

function taskPhrase(task: TaskItem, today: string): string {
  if (task.dueDate !== null && task.dueDate < today) return `${task.title} (overdue)`;
  return task.dueTime ? `${task.title} at ${task.dueTime}` : task.title;
}

export type WhatsLeft = { today: string; text: string; habits: string[]; tasks: string[] };

/** Habits still to do today, open tasks due by today and the next class, as names and as one short paragraph. */
export function whatsLeft(now = new Date()): WhatsLeft {
  const clock = currentClock(now);
  const today = clock.day;
  const { habits, overdue, dueToday } = getToday(today);
  // Weekly habits short of their minimum count as left, though they're only due on a must day.
  const open = habits.filter((h) => !h.doneToday && (h.dueToday || h.weekProgress?.state === "open"));
  // Of the habits that share a streak, one is enough.
  const left = countedToday(open.map((h) => ({ ...h, dueToday: true })));
  const tasks = [...overdue, ...dueToday];
  const next = classesBetween(today, today).find((c) => c.status !== "cancelled" && momentOf({ date: c.date, start: c.start, end: c.end }, today, clock) !== "past");

  const lines = [];
  if (left.length) lines.push(`${plural(left.length, "habit")} left: ${listFormat.format(left.map((group) => group.map(habitProgress).join(" or ")))}.`);
  else if (habits.length) lines.push("All habits done.");
  lines.push(tasks.length ? `${plural(tasks.length, "task")}: ${listFormat.format(tasks.map((t) => taskPhrase(t, today)))}.` : "No tasks left.");
  if (next) {
    const name = [next.moduleCode, next.title].filter(Boolean).join(" ");
    const room = next.room ? ` in ${next.room}` : "";
    lines.push(next.start <= clock.time ? `Now: ${name} until ${next.end}${room}.` : `Next class: ${name} at ${next.start}${room}.`);
  }
  return { today, text: lines.join(" "), habits: left.map(eitherOf), tasks: tasks.map((t) => t.title) };
}

/** The active habit a spoken name means: the same name, else the only one that starts with it, contains it, or is in it. */
export function findHabitByName(name: string, habits: HabitSummary[]): HabitSummary {
  const key = nameKey(name);
  if (!key) throw invalid("Say which habit.");
  const active = habits.filter((h) => !h.archived).map((h) => ({ habit: h, key: nameKey(h.name) }));
  const tests = [
    (k: string) => k === key,
    (k: string) => k.startsWith(key),
    (k: string) => k.includes(key),
    (k: string) => k !== "" && ` ${key} `.includes(` ${k} `),
  ];
  for (const test of tests) {
    const found = active.filter((a) => test(a.key));
    if (found.length === 1) return found[0].habit;
    if (found.length > 1) throw invalid(`“${name.trim()}” could be ${orFormat.format(found.map((a) => `“${a.habit.name}”`))}. Say which.`);
  }
  throw notFound(`No habit called “${name.trim()}”.`);
}

export type NamedLog = { habit: HabitSummary; date: string; value: number; text: string; reading: ReadingPrompt | null };

/**
 * Logs a habit found by name. A tick habit is done; a count habit goes up by amount (1 if left
 * out); a timed habit goes up by amount minutes, or to its target if left out.
 */
export function logHabitByName(name: string, amount: number | undefined, date: string, today: string): NamedLog {
  parseInput(calendarDate, date);
  const habit = findHabitByName(name, listHabits(today));
  if (habit.type === "quit") throw invalid(`“${habit.name}” is a quit habit: log a slip in the app instead.`);
  const before = logRow(habit.id, date)?.value ?? 0;
  let value = 1;
  if (habit.type === "count") value = before + (amount ?? 1);
  else if (habit.type === "duration") value = amount === undefined ? Math.max(before, habit.target) : before + amount;
  const { habit: updated, reading } = logHabit(habit.id, date, Math.min(value, MAX_LOG_VALUE));
  return { habit: updated, date, value: Math.min(value, MAX_LOG_VALUE), text: loggedSentence(updated, date, today, habit.type === "check" && before > 0), reading };
}

function loggedSentence(h: HabitSummary, date: string, today: string, alreadyDone: boolean): string {
  const when = date === today ? "" : ` for ${shortDate(date)}`;
  if (h.type === "check") {
    if (alreadyDone) return `${h.name} was already done${when}.`;
    const streak = date === today && h.currentStreak > 1 ? ` ${h.currentStreak} ${h.streakUnit}s in a row.` : "";
    return `${h.name} done${when}.${streak}`;
  }
  const value = date === today ? h.todayValue : (logRow(h.id, date)?.value ?? 0);
  const of = h.type === "count" ? [h.target, h.unit].filter(Boolean).join(" ") : `${h.target} min`;
  const done = value >= h.target ? (date === today ? " Done for today." : " Done.") : "";
  return `${h.name}: ${value} of ${of}${when}.${done}`;
}

/** "Added “Buy milk” for tomorrow at 15:00 in College." */
export function addedSentence(task: TaskItem, today: string): string {
  let text = `Added “${task.title}”`;
  if (task.dueDate) {
    const day = relativeDay(task.dueDate, today);
    text += ` for ${day === "Today" || day === "Tomorrow" ? day.toLowerCase() : day}`;
    if (task.dueTime) text += ` at ${task.dueTime}`;
  }
  if (task.listName && task.listName !== "Inbox") text += ` in ${task.listName}`;
  return `${text}.`;
}
