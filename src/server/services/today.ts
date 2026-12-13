import { listHabits, type HabitSummary } from "./habits";
import { tasksDueBy, type TaskItem } from "./tasks";

export type Today = { today: string; habits: HabitSummary[]; overdue: TaskItem[]; dueToday: TaskItem[] };

/** What the Today screen shows: habits scheduled today, and open tasks due by today. */
export function getToday(today: string): Today {
  const due = tasksDueBy(today);
  return {
    today,
    habits: listHabits(today).filter((h) => !h.archived && h.scheduledToday),
    overdue: due.filter((t) => t.dueDate! < today),
    dueToday: due.filter((t) => t.dueDate === today),
  };
}
