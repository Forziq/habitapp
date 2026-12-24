"use client";

import { startTransition, useOptimistic } from "react";
import { dayState, isDone } from "@/lib/habits";
import { setHabitLog, startTimer, stopTimer } from "@/server/actions/habits";
import type { HabitCard } from "@/server/services/habit-stats";
import { useReading } from "./Reading";
import { useToast } from "./Toast";

function withValue(habit: HabitCard, today: string, value: number): HabitCard {
  const doneToday = isDone(habit, value);
  return {
    ...habit,
    todayValue: value,
    doneToday,
    fromHealthToday: false,
    currentStreak: habit.currentStreak + Number(doneToday) - Number(habit.doneToday),
    weekProgress: habit.weekProgress && { ...habit.weekProgress, done: habit.weekProgress.done + Number(doneToday) - Number(habit.doneToday) },
    week: habit.week.map((day) => (day.date === today ? { ...day, value, state: dayState(habit, value, day.scheduled) } : day)),
  };
}

/** Today's habits, each change shown at once. */
export function useHabitActions(habits: HabitCard[], today: string) {
  const toast = useToast();
  const { ask } = useReading();
  const [list, setValue] = useOptimistic(habits, (state, change: { id: number; value: number }) =>
    state.map((h) => (h.id === change.id ? withValue(h, today, change.value) : h)),
  );

  function log(habit: HabitCard, value: number) {
    startTransition(async () => {
      setValue({ id: habit.id, value });
      const result = await setHabitLog(habit.id, today, value);
      if (!result.ok) toast(result.error, { tone: "error" });
      else ask(result.data);
    });
  }

  /** Ticks a habit on or off. A count jumps to its target or to 0, which can be undone. A timed habit starts or stops its timer. */
  function toggle(habit: HabitCard) {
    if (habit.type === "duration") {
      startTransition(async () => {
        if (!habit.timerStartedAt) {
          const started = await startTimer(habit.id);
          if (!started.ok) toast(started.error, { tone: "error" });
          return;
        }
        const stopped = await stopTimer(habit.id);
        if (!stopped.ok) toast(stopped.error, { tone: "error" });
        else {
          const { minutes, reading } = stopped.data;
          toast(minutes > 0 ? `Added ${minutes} min to ${habit.name}` : "Under a minute, so nothing was added");
          ask(reading);
        }
      });
      return;
    }
    const before = habit.todayValue;
    log(habit, habit.doneToday ? 0 : habit.type === "count" ? habit.target : 1);
    if (habit.type === "count" && before > 0) {
      toast(`${habit.name} ${habit.doneToday ? "cleared" : "done"}`, { action: { label: "Undo", onClick: () => log(habit, before) } });
    }
  }

  return { list, log, toggle };
}
