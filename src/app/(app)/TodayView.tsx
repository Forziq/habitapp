"use client";

import { Flame, Minus, Plus } from "lucide-react";
import { useOptimistic, useState, startTransition } from "react";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Ring } from "@/components/Ring";
import { Sheet } from "@/components/Sheet";
import { PageHeader } from "@/components/PageHeader";
import { TaskRow } from "@/components/TaskRow";
import { useToast } from "@/components/Toast";
import { setHabitLog } from "@/server/actions/habits";
import { setTaskCompleted } from "@/server/actions/tasks";
import { TaskForm, TASK_FORM_ID } from "./tasks/TaskForm";
import type { HabitSummary } from "@/server/services/habits";
import type { ListItem } from "@/server/services/lists";
import type { TaskItem } from "@/server/services/tasks";

type Props = {
  today: string;
  habits: HabitSummary[];
  overdue: TaskItem[];
  dueToday: TaskItem[];
  inboxId: number;
  lists: ListItem[];
};


type TaskState = { overdue: TaskItem[]; dueToday: TaskItem[] };

function formatHeading(today: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${today}T00:00:00Z`));
}

export function TodayView({ today, habits, overdue, dueToday, inboxId, lists }: Props) {
  const toast = useToast();
  const [adding, setAdding] = useState(false);

  const [habitList, setHabitValue] = useOptimistic(
    habits,
    (state, change: { id: number; value: number }) =>
      state.map((h) => {
        if (h.id !== change.id) return h;
        const goal = h.type === "count" ? h.target : 1;
        return { ...h, todayValue: change.value, doneToday: change.value >= goal };
      }),
  );

  const [taskState, changeTasks] = useOptimistic<TaskState, number>(
    { overdue, dueToday },
    (state, id) => ({
      overdue: state.overdue.filter((t) => t.id !== id),
      dueToday: state.dueToday.filter((t) => t.id !== id),
    }),
  );

  function logHabit(habit: HabitSummary, value: number) {
    startTransition(async () => {
      setHabitValue({ id: habit.id, value });
      const result = await setHabitLog(habit.id, today, value);
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  function complete(task: TaskItem) {
    startTransition(async () => {
      changeTasks(task.id);
      const result = await setTaskCompleted(task.id, true);
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  const nothingDue = taskState.overdue.length === 0 && taskState.dueToday.length === 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title={formatHeading(today)}
        actions={
          <IconButton label="Add task" onClick={() => setAdding(true)} icon={<Plus aria-hidden strokeWidth={1.75} className="size-5" />} />
        }
      />

      <section aria-labelledby="habits-heading" className="space-y-2">
        <h2 id="habits-heading" className="text-small px-4 font-semibold text-ink-2">
          Habits
        </h2>
        {habitList.length === 0 ? (
          <EmptyState title="No habits for today">
            <Button variant="quiet" href="/habits">Manage habits</Button>
          </EmptyState>
        ) : (
          <ListGroup label="Habits">
            {habitList.map((habit) => (
              <HabitRow key={habit.id} habit={habit} onLog={(value) => logHabit(habit, value)} />
            ))}
          </ListGroup>
        )}
      </section>

      {nothingDue ? (
        <section aria-labelledby="tasks-heading" className="space-y-2">
          <h2 id="tasks-heading" className="text-small px-4 font-semibold text-ink-2">Tasks</h2>
          <EmptyState title="Nothing due today">
            <Button variant="quiet" onClick={() => setAdding(true)}>Add a task</Button>
          </EmptyState>
        </section>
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

      <Sheet
        open={adding}
        onClose={() => setAdding(false)}
        title="New task"
        primaryAction={{ label: "Add task", form: TASK_FORM_ID }}
      >
        <TaskForm lists={lists} defaults={{ listId: inboxId, dueDate: today }} onDone={() => setAdding(false)} />
      </Sheet>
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
  const overdue = title === "Overdue";
  return (
    <section aria-labelledby={`group-${title}`} className="space-y-2">
      <h2 id={`group-${title}`} className={`text-small px-4 font-semibold ${overdue ? "text-danger" : "text-ink-2"}`}>
        {title}
      </h2>
      <ListGroup label={title}>
        {tasks.map((task) => (
          <TaskRow key={task.id} task={task} today={today} onToggle={() => onToggle(task)} />
        ))}
      </ListGroup>
    </section>
  );
}

function HabitRow({ habit, onLog }: { habit: HabitSummary; onLog: (value: number) => void }) {
  const isCount = habit.type === "count";
  const target = isCount ? habit.target : 1;
  const icon = "size-5";
  return (
    <ListRow
      href={`/habits/${habit.id}`}
      chevron={!isCount}
      title={`${habit.emoji ? `${habit.emoji} ` : ""}${habit.name}`}
      subtitle={
        <span className="flex flex-wrap items-center gap-x-3">
          {isCount && (
            <span className="tabular-nums">
              {habit.todayValue} / {habit.target}
              {habit.unit ? ` ${habit.unit}` : ""}
            </span>
          )}
          {habit.currentStreak > 0 && (
            <span className="inline-flex items-center gap-1 tabular-nums">
              <Flame aria-hidden strokeWidth={1.75} className="size-4" />
              {habit.currentStreak}-day streak
            </span>
          )}
        </span>
      }
      leading={
        isCount ? (
          <span className="flex size-11 items-center justify-center">
            <Ring value={habit.todayValue} target={target} label={`${habit.name}: ${habit.todayValue} of ${target}`} />
          </span>
        ) : (
          <button
            type="button"
            aria-label={`Mark ${habit.name} ${habit.doneToday ? "not done" : "done"}`}
            aria-pressed={habit.doneToday}
            onClick={() => onLog(habit.doneToday ? 0 : 1)}
            className="flex size-11 items-center justify-center"
          >
            <Ring value={habit.doneToday ? 1 : 0} target={1} label={habit.doneToday ? "Done" : "Not done"} />
          </button>
        )
      }
      trailing={
        isCount && (
          <>
            <IconButton
              variant="plain"
              label={`Decrease ${habit.name}`}
              disabled={habit.todayValue <= 0}
              onClick={() => onLog(Math.max(0, habit.todayValue - 1))}
              icon={<Minus aria-hidden strokeWidth={1.75} className={icon} />}
              className="bg-raised"
            />
            <IconButton
              variant="plain"
              label={`Increase ${habit.name}`}
              onClick={() => onLog(habit.todayValue + 1)}
              icon={<Plus aria-hidden strokeWidth={1.75} className={icon} />}
              className="ml-2 bg-raised"
            />
          </>
        )
      }
    />
  );
}
