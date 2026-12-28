"use client";

import { startTransition, useOptimistic, useRef, useState } from "react";
import { dayState, isDone, percent, relinkToday, tickAdds } from "@/lib/habits";
import { setHabitLog, startTimer, stopTimer } from "@/server/actions/habits";
import type { HabitCard } from "@/server/services/habit-stats";
import { useReading } from "./Reading";
import { useToast } from "./Toast";

/** By then the tick has popped and the streak has rolled up (.tick-pop and .count-up in lifeos.css). */
const REWARD_MS = 1600;

function withValue(habit: HabitCard, today: string, value: number): HabitCard {
  const doneToday = isDone(habit, value);
  const step = Number(doneToday) - Number(habit.doneToday);
  const adds = tickAdds(habit, step);
  const month = { done: habit.last30.done + adds.ticks, due: habit.last30.due + adds.ticks };
  return {
    ...habit,
    todayValue: value,
    doneToday,
    fromHealthToday: false,
    currentStreak: habit.currentStreak + adds.streak,
    last30: { ...month, percent: percent(month) },
    weekProgress: habit.weekProgress && { ...habit.weekProgress, done: habit.weekProgress.done + step },
    week: habit.week.map((day) => (day.date === today ? { ...day, value, state: dayState(habit, value, day.scheduled) } : day)),
  };
}

/**
 * Today's habits, each change shown at once. `onDone` runs when a press takes a habit from not done
 * to done, and `rewards` then has the streak it had before, for as long as the reward plays. Undo,
 * unticking and changes from elsewhere give none.
 */
export function useHabitActions(habits: HabitCard[], today: string) {
  const toast = useToast();
  const { ask } = useReading();
  const [list, setValue] = useOptimistic(habits, (state, change: { id: number; value: number }) => {
    const ticked = state.find((h) => h.id === change.id);
    if (!ticked) return state;
    const next = withValue(ticked, today, change.value);
    return relinkToday(state.map((h) => (h === ticked ? next : h)), next);
  });
  const [rewards, setRewards] = useState<ReadonlyMap<number, number>>(new Map());
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  function reward(habit: HabitCard, value: number, onDone?: () => void) {
    if (habit.doneToday || !isDone(habit, value)) return;
    setRewards((now) => new Map(now).set(habit.id, habit.currentStreak));
    clearTimeout(timers.current.get(habit.id));
    // Taken away again, or a row that is drawn anew would play it a second time.
    const end = () => setRewards((now) => new Map([...now].filter(([id]) => id !== habit.id)));
    timers.current.set(habit.id, setTimeout(end, REWARD_MS));
    onDone?.();
  }

  function save(habit: HabitCard, value: number) {
    startTransition(async () => {
      setValue({ id: habit.id, value });
      const result = await setHabitLog(habit.id, today, value);
      if (!result.ok) toast(result.error, { tone: "error" });
      else ask(result.data);
    });
  }

  function log(habit: HabitCard, value: number, onDone?: () => void) {
    reward(habit, value, onDone);
    save(habit, value);
  }

  /** Ticks a habit on or off. A count jumps to its target or to 0, which can be undone. A timed habit starts or stops its timer. */
  function toggle(habit: HabitCard, onDone?: () => void) {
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
          reward(habit, habit.todayValue + minutes, onDone);
          toast(minutes > 0 ? `Added ${minutes} min to ${habit.name}` : "Under a minute, so nothing was added");
          ask(reading);
        }
      });
      return;
    }
    const before = habit.todayValue;
    log(habit, habit.doneToday ? 0 : habit.type === "count" ? habit.target : 1, onDone);
    if (habit.type === "count" && before > 0) {
      toast(`${habit.name} ${habit.doneToday ? "cleared" : "done"}`, { action: { label: "Undo", onClick: () => save(habit, before) } });
    }
  }

  return { list, rewards, log, toggle };
}
