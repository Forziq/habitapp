import { eventsBetween, type EventOnDay } from "./calendars";
import { classesBetween, type ClassOnDay } from "./classes";
import { listHabits, type HabitSummary } from "./habits";
import { moodOn } from "./mood";
import { tasksDueBy, type TaskItem } from "./tasks";

export type Today = {
  today: string;
  habits: HabitSummary[];
  /** Today's mood, 1 to 5, or null. */
  mood: number | null;
  overdue: TaskItem[];
  dueToday: TaskItem[];
  classes: ClassOnDay[];
  events: EventOnDay[];
};

/**
 * What the Today screen shows: habits due today (or done today), open tasks due by today, classes
 * and calendar events. Paused and skipped habits, and quit habits, aren't on it.
 */
export function getToday(today: string): Today {
  const due = tasksDueBy(today);
  return {
    today,
    habits: listHabits(today).filter((h) => h.dueToday || (h.doneToday && !h.archived)),
    mood: moodOn(today),
    overdue: due.filter((t) => t.dueDate! < today),
    dueToday: due.filter((t) => t.dueDate === today),
    classes: classesBetween(today, today),
    events: eventsBetween(today, today),
  };
}
