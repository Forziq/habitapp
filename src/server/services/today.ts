import { eventsBetween, type EventOnDay } from "./calendars";
import { classesBetween, type ClassOnDay } from "./classes";
import { listHabits, type HabitSummary } from "./habits";
import { moodOn } from "./mood";
import { sortByEnergy } from "@/lib/energy";
import { currentEnergy, type EnergyState } from "./energy";
import { focusState, type FocusState } from "./focus";
import { tasksDueBy, upcomingAssignments, type AssignmentItem, type TaskItem } from "./tasks";

export type Today = {
  today: string;
  habits: HabitSummary[];
  /** Today's mood, 1 to 5, or null. */
  mood: number | null;
  overdue: TaskItem[];
  dueToday: TaskItem[];
  classes: ClassOnDay[];
  events: EventOnDay[];
  /** The energy selector. Tasks that match it come first. */
  energy: EnergyState;
  focus: FocusState;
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
  const energy = currentEnergy();
  const due = sortByEnergy(tasksDueBy(today), energy.level);
  return {
    today,
    habits: todayHabits(listHabits(today)),
    mood: moodOn(today),
    overdue: due.filter((t) => t.dueDate! < today),
    dueToday: due.filter((t) => t.dueDate === today),
    classes: classesBetween(today, today),
    events: eventsBetween(today, today),
    energy,
    focus: focusState(),
    assignments: upcomingAssignments(today),
  };
}
