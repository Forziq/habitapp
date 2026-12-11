"use client";

import Link from "next/link";
import { useOptimistic, useRef, startTransition } from "react";
import { EmptyState } from "@/components/EmptyState";
import { TaskRow } from "@/components/TaskRow";
import { useToast } from "@/components/Toast";
import { setHabitLog } from "@/server/actions/habits";
import { createTask, setTaskCompleted } from "@/server/actions/tasks";
import type { HabitSummary, TaskItem } from "@/server/queries";

type Props = {
  today: string;
  habits: HabitSummary[];
  overdue: TaskItem[];
  dueToday: TaskItem[];
  inboxId: number;
};

type TaskState = { overdue: TaskItem[]; dueToday: TaskItem[] };
type TaskChange = { type: "remove"; id: number } | { type: "add"; task: TaskItem };

function formatHeading(today: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${today}T00:00:00Z`));
}

export function TodayView({ today, habits, overdue, dueToday, inboxId }: Props) {
  const toast = useToast();
  const formRef = useRef<HTMLFormElement>(null);

  const [habitList, setHabitValue] = useOptimistic(
    habits,
    (state, change: { id: number; value: number }) =>
      state.map((h) => {
        if (h.id !== change.id) return h;
        const goal = h.type === "count" ? h.target : 1;
        return { ...h, todayValue: change.value, doneToday: change.value >= goal };
      }),
  );

  const [taskState, changeTasks] = useOptimistic<TaskState, TaskChange>(
    { overdue, dueToday },
    (state, change) =>
      change.type === "remove"
        ? {
            overdue: state.overdue.filter((t) => t.id !== change.id),
            dueToday: state.dueToday.filter((t) => t.id !== change.id),
          }
        : { ...state, dueToday: [...state.dueToday, change.task] },
  );

  function logHabit(habit: HabitSummary, value: number) {
    startTransition(async () => {
      setHabitValue({ id: habit.id, value });
      const result = await setHabitLog(habit.id, today, value);
      if (!result.ok) toast(result.error);
    });
  }

  function complete(task: TaskItem) {
    startTransition(async () => {
      changeTasks({ type: "remove", id: task.id });
      const result = await setTaskCompleted(task.id, true);
      if (!result.ok) toast(result.error);
    });
  }

  function addTask(formData: FormData) {
    const title = String(formData.get("title") ?? "").trim();
    if (!title) return;
    formRef.current?.reset();
    startTransition(async () => {
      changeTasks({
        type: "add",
        task: {
          id: -Date.now(),
          listId: inboxId,
          listName: "Inbox",
          title,
          notes: "",
          priority: 0,
          dueDate: today,
          dueTime: null,
          reminderOffsetMin: null,
          completed: false,
        },
      });
      const result = await createTask({ title, dueDate: today });
      if (!result.ok) toast(result.error);
    });
  }

  return (
    <div className="space-y-8">
      <h1 className="text-3xl font-bold">{formatHeading(today)}</h1>

      <section aria-labelledby="habits-heading" className="space-y-3">
        <h2 id="habits-heading" className="text-sm font-semibold uppercase tracking-wide text-muted">
          Habits
        </h2>
        {habitList.length === 0 ? (
          <EmptyState message="No habits for today">
            <Link href="/habits" className="font-medium text-accent">Manage habits</Link>
          </EmptyState>
        ) : (
          <ul className="space-y-3">
            {habitList.map((habit) => (
              <HabitCard key={habit.id} habit={habit} onLog={(value) => logHabit(habit, value)} />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="tasks-heading" className="space-y-3">
        <h2 id="tasks-heading" className="text-sm font-semibold uppercase tracking-wide text-muted">
          Tasks
        </h2>
        <form ref={formRef} action={addTask} className="flex gap-2">
          <label htmlFor="quick-add" className="sr-only">Add a task</label>
          <input
            id="quick-add"
            name="title"
            placeholder="Add a task"
            autoComplete="off"
            className="min-h-12 min-w-0 flex-1 rounded-xl border border-separator bg-surface px-4"
          />
          <button type="submit" className="min-h-12 rounded-xl bg-accent px-5 font-semibold text-white">
            Add
          </button>
        </form>

        {taskState.overdue.length === 0 && taskState.dueToday.length === 0 ? (
          <EmptyState message="Nothing due today" />
        ) : (
          <>
            {taskState.overdue.length > 0 && (
              <TaskGroup title="Overdue" tasks={taskState.overdue} today={today} onToggle={complete} />
            )}
            {taskState.dueToday.length > 0 && (
              <TaskGroup title="Today" tasks={taskState.dueToday} today={today} onToggle={complete} />
            )}
          </>
        )}
      </section>
    </div>
  );
}

function TaskGroup({
  title,
  tasks,
  today,
  onToggle,
}: {
  title: string;
  tasks: TaskItem[];
  today: string;
  onToggle: (task: TaskItem) => void;
}) {
  return (
    <div>
      <h3 className={`mb-1 px-1 text-sm font-medium ${title === "Overdue" ? "text-danger" : "text-muted"}`}>
        {title}
      </h3>
      <ul className="rounded-2xl bg-surface">
        {tasks.map((task) => (
          <TaskRow key={task.id} task={task} today={today} onToggle={() => onToggle(task)} />
        ))}
      </ul>
    </div>
  );
}

function HabitCard({ habit, onLog }: { habit: HabitSummary; onLog: (value: number) => void }) {
  const stepButton = "flex size-12 items-center justify-center rounded-full bg-background text-2xl";
  return (
    <li
      className={`flex items-center gap-3 rounded-2xl bg-surface p-3 ${habit.doneToday ? "ring-2 ring-accent" : ""}`}
    >
      {habit.type === "check" ? (
        <button
          type="button"
          aria-label={`Mark ${habit.name} ${habit.doneToday ? "not done" : "done"}`}
          aria-pressed={habit.doneToday}
          onClick={() => onLog(habit.doneToday ? 0 : 1)}
          className={`flex size-12 shrink-0 items-center justify-center rounded-full border-2 ${
            habit.doneToday ? "border-accent bg-accent text-white" : "border-muted text-transparent"
          }`}
        >
          <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden>
            <path d="M5 12l5 5 9-10" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      ) : (
        <span aria-hidden className="flex size-12 shrink-0 items-center justify-center text-2xl">
          {habit.emoji}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">
          {habit.type === "check" && habit.emoji ? `${habit.emoji} ` : ""}
          {habit.name}
        </p>
        {habit.currentStreak > 0 && (
          <p className="text-sm text-muted">
            <span aria-hidden>🔥 </span>
            <span className="sr-only">Streak </span>
            {habit.currentStreak}
          </p>
        )}
      </div>
      {habit.type === "count" && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={`Decrease ${habit.name}`}
            disabled={habit.todayValue <= 0}
            onClick={() => onLog(Math.max(0, habit.todayValue - 1))}
            className={`${stepButton} disabled:opacity-40`}
          >
            −
          </button>
          <span className="min-w-14 text-center text-sm tabular-nums">
            {habit.todayValue} / {habit.target}
            {habit.unit ? ` ${habit.unit}` : ""}
          </span>
          <button
            type="button"
            aria-label={`Increase ${habit.name}`}
            onClick={() => onLog(habit.todayValue + 1)}
            className={`${stepButton} bg-accent text-white`}
          >
            +
          </button>
        </div>
      )}
    </li>
  );
}
