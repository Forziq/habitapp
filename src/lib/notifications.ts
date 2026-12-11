import { addDays, appDayInstant, dayFor, dublinInstant } from "./day";
import { isDone, isScheduled, type HabitRule } from "./habits";

/** A reminder this late (server restart, slow tick) is still sent. */
export const CATCH_UP_MS = 15 * 60_000;

/** All-day tasks are reminded at this time on their due date. */
export const ALL_DAY_REMINDER_TIME = "09:00";

export type NotificationSettings = {
  dayEndHour: number;
  morningTime: string;
  morningOn: boolean;
  eveningTime: string;
  eveningOn: boolean;
};

export type ReminderHabit = HabitRule & {
  id: number;
  name: string;
  emoji: string;
  unit: string | null;
  reminderTime: string | null;
  /** Value logged for the app day that contains `now` (0 if none). */
  todayValue: number;
};

/** Open tasks only: not completed and not deleted. */
export type ReminderTask = {
  id: number;
  title: string;
  dueDate: string | null;
  dueTime: string | null;
  reminderOffsetMin: number | null;
};

export type DueNotification = {
  /** Dedupe key for notification_log. */
  key: string;
  title: string;
  body: string;
  url: string;
};

type Input = {
  now: Date;
  settings: NotificationSettings;
  /** Active (not archived) habits. */
  habits: ReminderHabit[];
  tasks: ReminderTask[];
};

function isDueNow(at: Date, now: Date): boolean {
  const late = now.getTime() - at.getTime();
  return late >= 0 && late < CATCH_UP_MS;
}

function habitLabel(h: ReminderHabit): string {
  return h.emoji ? `${h.emoji} ${h.name}` : h.name;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function listNames(names: string[], max = 4): string {
  if (names.length <= max) return names.join(", ");
  return `${names.slice(0, max).join(", ")} and ${names.length - max} more`;
}

/**
 * Everything that should be sent at `now`. The caller drops keys already in
 * notification_log, so a reminder fires once even though it stays "due" for
 * CATCH_UP_MS.
 */
export function dueNotifications({ now, settings, habits, tasks }: Input): DueNotification[] {
  const today = dayFor(now, settings.dayEndHour);
  const at = (time: string) => appDayInstant(today, time, settings.dayEndHour);
  const scheduled = habits.filter((h) => isScheduled(h, today));
  const undone = scheduled.filter((h) => !isDone(h, h.todayValue));
  const out: DueNotification[] = [];

  if (settings.morningOn && isDueNow(at(settings.morningTime), now)) {
    const dueTasks = tasks.filter((t) => t.dueDate !== null && t.dueDate <= today);
    const overdue = dueTasks.filter((t) => t.dueDate! < today).length;
    const parts = [plural(scheduled.length, "habit"), `${plural(dueTasks.length, "task")} due`];
    if (overdue > 0) parts[1] += ` (${overdue} overdue)`;
    const names = [...scheduled.map(habitLabel), ...dueTasks.map((t) => t.title)];
    out.push({
      key: `morning:${today}`,
      title: "Good morning",
      body:
        names.length === 0
          ? "Nothing planned for today."
          : `${parts.join(" · ")}\n${listNames(names)}`,
      url: "/",
    });
  }

  if (settings.eveningOn && undone.length > 0 && isDueNow(at(settings.eveningTime), now)) {
    out.push({
      key: `evening:${today}`,
      title: `${plural(undone.length, "habit")} still to do`,
      body: listNames(undone.map(habitLabel)),
      url: "/",
    });
  }

  for (const h of undone) {
    if (!h.reminderTime || !isDueNow(at(h.reminderTime), now)) continue;
    out.push({
      key: `habit:${h.id}:${today}`,
      title: habitLabel(h),
      body:
        h.type === "count"
          ? `${h.todayValue} of ${h.target}${h.unit ? ` ${h.unit}` : ""} so far today.`
          : "Time for this habit.",
      url: "/",
    });
  }

  for (const t of tasks) {
    if (t.dueDate === null || t.reminderOffsetMin === null) continue;
    const time = t.dueTime ?? ALL_DAY_REMINDER_TIME;
    const due = dublinInstant(t.dueDate, time);
    const remindAt = new Date(due.getTime() - t.reminderOffsetMin * 60_000);
    if (!isDueNow(remindAt, now)) continue;
    out.push({
      key: `task:${t.id}:${t.dueDate}T${time}:${t.reminderOffsetMin}`,
      title: t.title,
      body: taskWhen(t.dueDate, t.dueTime, today),
      url: "/tasks/today",
    });
  }

  return out;
}

function taskWhen(dueDate: string, dueTime: string | null, today: string): string {
  const day =
    dueDate === today
      ? "today"
      : dueDate === addDays(today, 1)
        ? "tomorrow"
        : new Intl.DateTimeFormat("en-GB", {
          weekday: "short",
          day: "numeric",
          month: "short",
          timeZone: "UTC",
        }).format(new Date(`${dueDate}T00:00:00Z`));
  return dueTime ? `Due ${day} at ${dueTime}` : `Due ${day}`;
}
