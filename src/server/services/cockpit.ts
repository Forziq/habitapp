// What the cockpit (Today) shows (§3), gathered from the other services.
import { addDays } from "@/lib/day";
import { newYorkOpen, sleepBy, type DayInput } from "@/lib/your-day";
import type { Settings } from "@/db/schema";
import { classesBetween, nextClass, type ClassOnDay } from "./classes";
import type { HabitCard } from "./habit-stats";
import { goalOfTheMonth } from "./goals";
import { healthOn } from "./health";
import { currentEnergy } from "./energy";
import { inboxCount } from "./inbox";
import { lessonOfTheDay } from "./brain";
import { comingBirthdays } from "./people";
import { spentToday } from "./money";
import { practiceToday } from "./practice";
import { cockpitCountdowns } from "./countdowns";
import { cockpitParcels } from "./parcels";
import { propToday } from "./prop-firms";
import { lastNightAlarm, sleepSettings, wakeTimeFor, wakeWeek, weekPrompt } from "./sleep";
import { tasksDueBy, tasksForDay, upcomingAssignments } from "./tasks";
import { topCandidates, topThree } from "./top-tasks";
import { tradingToday } from "./trading";
import { closedOn } from "./trading-shared";
import { eventsBetween, type EventOnDay } from "./calendars";
import { currentDayRange } from "./settings";

/** Everything on "Your day" but the clock, which the screen keeps itself. */
export type DayPlan = Omit<DayInput, "clock">;

const isTimed = (event: EventOnDay) => event.start !== null || event.end !== null;

function dayPlan(today: string, habits: HabitCard[], classes: ClassOnDay[], events: EventOnDay[], settings: Settings, wake: string | null, trading: boolean): DayPlan {
  const { start, end } = currentDayRange();
  const tonight = wakeTimeFor(addDays(today, 1));
  return {
    dayEndHour: settings.dayEndHour,
    wake,
    sleep: tonight ? sleepBy(tonight, sleepSettings().fallAsleepMin) : null,
    events: [
      ...classes.filter((one) => one.status !== "cancelled").map((one) => ({ key: `class-${one.classId}-${one.plannedDate}`, label: one.title, start: one.start, end: one.end })),
      ...events.filter(isTimed).map((event, index) => ({ key: `event-${index}`, label: event.title, start: event.start, end: event.end })),
    ],
    items: [
      ...tasksForDay(today, start, end)
        .filter((task) => task.dueDate === today && task.dueTime !== null)
        .map((task) => ({ key: `task-${task.id}`, label: task.title, time: task.dueTime!, done: task.completed })),
      ...habits
        .filter((habit) => habit.reminderTime !== null && (habit.dueToday || habit.doneToday))
        .map((habit) => ({ key: `habit-${habit.id}`, label: habit.name, time: habit.reminderTime!, done: habit.doneToday })),
    ],
    tradingOpen: trading ? newYorkOpen(today, settings.tradingOpenTime) : null,
  };
}

/** habits: today's list, already in order. */
export function getCockpit(today: string, habits: HabitCard[], settings: Settings) {
  const classes = classesBetween(today, today);
  const events = eventsBetween(today, today);
  const top = topThree(today);
  const inTop = new Set(top.tasks.map((task) => task.id));
  const trading = tradingToday();
  const alarm = lastNightAlarm();
  const wake = wakeWeek().next;
  const health = healthOn(today);
  return {
    day: dayPlan(today, habits, classes, events, settings, alarm?.alarmDate === today ? alarm.alarmTime : wakeTimeFor(today), trading.active && closedOn(today, "futures_forex") === null),
    top,
    candidates: topCandidates(),
    /** Open tasks due by today that aren't in the Top 3. */
    moreDue: tasksDueBy(today).filter((task) => !inTop.has(task.id)).length,
    energy: currentEnergy().level,
    assignments: upcomingAssignments(today),
    classes: classes.filter((one) => one.status !== "cancelled"),
    nextClass: nextClass(today),
    birthdays: comingBirthdays(today),
    countdowns: cockpitCountdowns(today),
    parcels: cockpitParcels(today),
    lesson: lessonOfTheDay(today),
    allDay: events.filter((event) => !isTimed(event)),
    toSort: inboxCount(),
    wake,
    /** The first class of the next morning to wake up on. */
    wakeClass: classesBetween(wake.date, wake.date).find((one) => one.status !== "cancelled")?.start ?? null,
    wakeDefault: sleepSettings().wakeDefault,
    weekPrompt: weekPrompt(),
    alarm,
    health: health && { steps: health.steps, sleepMinutes: health.sleepMinutes, workouts: health.workouts, mindfulMinutes: health.mindfulMinutes },
    trading,
    /** Accounts with a firm's rules, on the days they can be traded: practice in Paper mode, real ones in Live. */
    prop: settings.tradingMode === "paper" ? practiceToday() : propToday(),
    money: spentToday(today),
    /** The current month's goal. */
    goal: goalOfTheMonth(today),
    windDown: { done: settings.windDownDoneOn === today, time: settings.windDownTime },
  };
}

export type CockpitData = ReturnType<typeof getCockpit>;
