import { eventsBetween, type EventOnDay } from "./calendars";
import { classesBetween, type ClassOnDay } from "./classes";
import { listHabits, type HabitSummary } from "./habits";
import { tasksDueBy, type TaskItem } from "./tasks";

export type Today = { today: string; habits: HabitSummary[]; overdue: TaskItem[]; dueToday: TaskItem[]; classes: ClassOnDay[]; events: EventOnDay[] };

/** What the Today screen shows: habits scheduled today, open tasks due by today, classes and calendar events. */
export function getToday(today: string): Today {
  const due = tasksDueBy(today);
  return {
    today,
    habits: listHabits(today).filter((h) => !h.archived && h.scheduledToday),
    overdue: due.filter((t) => t.dueDate! < today),
    dueToday: due.filter((t) => t.dueDate === today),
    classes: classesBetween(today, today),
    events: eventsBetween(today, today),
  };
}
