import { eventsBetween, type EventOnDay } from "./calendars";
import { classesBetween, type ClassOnDay } from "./classes";
import { listHabits, type HabitSummary } from "./habits";
import { tasksDueBy, upcomingAssignments, type AssignmentItem, type TaskItem } from "./tasks";

export type Today = {
  today: string;
  habits: HabitSummary[];
  overdue: TaskItem[];
  dueToday: TaskItem[];
  classes: ClassOnDay[];
  events: EventOnDay[];
  /** Open assignments due in the next 14 days. */
  assignments: AssignmentItem[];
};

/**
 * Today's habits in the user's order: due ones and weekly ones still short of their minimum,
 * then weekly ones whose minimum was met before today (a tick is a bonus).
 */
export function todayHabits<H extends HabitSummary>(all: H[]): H[] {
  const listed = all.filter((h) => h.onToday);
  const bonus = (h: H) => h.weekProgress?.state === "met";
  return [...listed.filter((h) => !bonus(h)), ...listed.filter(bonus)];
}

/**
 * What the Today screen shows: habits due today (or done today), open tasks due by today, classes
 * and calendar events. Paused and skipped habits, and quit habits, aren't on it.
 */
export function getToday(today: string): Today {
  const due = tasksDueBy(today);
  return {
    today,
    habits: todayHabits(listHabits(today)),
    overdue: due.filter((t) => t.dueDate! < today),
    dueToday: due.filter((t) => t.dueDate === today),
    classes: classesBetween(today, today),
    events: eventsBetween(today, today),
    assignments: upcomingAssignments(today),
  };
}
