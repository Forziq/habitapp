"use client";

import Link from "next/link";
import { startTransition, useOptimistic, useState } from "react";
import { EmptyState } from "@/components/EmptyState";
import { Sheet } from "@/components/Sheet";
import { TaskRow, shortDate } from "@/components/TaskRow";
import { useToast } from "@/components/Toast";
import { addDays } from "@/lib/day";
import { deleteTask, restoreTask, setTaskCompleted } from "@/server/actions/tasks";
import type { ListItem, TaskItem } from "@/server/queries";
import { ListsManager } from "./ListsManager";
import { TaskForm, TASK_FORM_ID } from "./TaskForm";

type Props = {
  view: string;
  today: string;
  title: string;
  tasks: TaskItem[];
  completed: TaskItem[];
  lists: ListItem[];
};

type Change = { type: "toggle" | "remove"; id: number };
type State = { tasks: TaskItem[]; completed: TaskItem[] };

function reduce(state: State, change: Change): State {
  const task = [...state.tasks, ...state.completed].find((t) => t.id === change.id);
  if (!task) return state;
  const rest = {
    tasks: state.tasks.filter((t) => t.id !== change.id),
    completed: state.completed.filter((t) => t.id !== change.id),
  };
  if (change.type === "remove") return rest;
  const flipped = { ...task, completed: !task.completed };
  return task.completed
    ? { ...rest, tasks: [...rest.tasks, flipped] }
    : { ...rest, completed: [flipped, ...rest.completed] };
}

const EMPTY_MESSAGES: Record<string, string> = {
  today: "Nothing due today",
  upcoming: "Nothing upcoming",
};

export function TasksView({ view, today, title, tasks, completed, lists }: Props) {
  const toast = useToast();
  const [state, apply] = useOptimistic<State, Change>({ tasks, completed }, reduce);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [managingLists, setManagingLists] = useState(false);
  const [showCompleted, setShowCompleted] = useState(false);
  const [adding, setAdding] = useState(false);

  const isSmart = view === "today" || view === "upcoming";
  const editing = [...state.tasks, ...state.completed].find((t) => t.id === editingId) ?? null;

  function toggle(task: TaskItem) {
    startTransition(async () => {
      apply({ type: "toggle", id: task.id });
      const result = await setTaskCompleted(task.id, !task.completed);
      if (!result.ok) toast(result.error);
    });
  }

  function remove(task: TaskItem) {
    setEditingId(null);
    startTransition(async () => {
      apply({ type: "remove", id: task.id });
      const result = await deleteTask(task.id);
      if (!result.ok) {
        toast(result.error);
        return;
      }
      toast("Task deleted", {
        durationMs: 5000,
        action: {
          label: "Undo",
          onClick: () => {
            startTransition(async () => {
              const restored = await restoreTask(task.id);
              if (!restored.ok) toast(restored.error);
            });
          },
        },
      });
    });
  }

  const inboxId = lists.find((l) => l.isInbox)?.id ?? lists[0].id;
  const defaults = {
    listId: /^\d+$/.test(view) ? Number(view) : inboxId,
    dueDate: view === "today" ? today : view === "upcoming" ? addDays(today, 1) : null,
  };

  const row = (task: TaskItem) => (
    <TaskRow
      key={task.id}
      task={task}
      today={today}
      showList={isSmart}
      onToggle={() => toggle(task)}
      onOpen={() => setEditingId(task.id)}
    />
  );

  const upcomingGroups =
    view === "upcoming"
      ? state.tasks.reduce<[string, TaskItem[]][]>((groups, task) => {
          const last = groups[groups.length - 1];
          if (last && last[0] === task.dueDate) last[1].push(task);
          else groups.push([task.dueDate ?? "", [task]]);
          return groups;
        }, [])
      : [];

  return (
    <div className="space-y-5">
      <h1 className="text-3xl font-bold">{title}</h1>

      <nav aria-label="Task views" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 desk:mx-0 desk:flex-wrap desk:px-0">
        {[
          { key: "inbox", name: "Inbox", count: lists.find((l) => l.isInbox)?.openCount },
          { key: "today", name: "Today", count: undefined },
          { key: "upcoming", name: "Upcoming", count: undefined },
          ...lists
            .filter((l) => !l.isInbox)
            .map((l) => ({ key: String(l.id), name: l.name, count: l.openCount })),
        ].map((item) => {
          const active = item.key === view;
          return (
            <Link
              key={item.key}
              href={`/tasks/${item.key}`}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-11 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-medium ${
                active ? "bg-accent-fill text-white" : "bg-surface"
              }`}
            >
              {item.name}
              {item.count ? <span className={active ? "text-white/80" : "text-label-2"}>{item.count}</span> : null}
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setManagingLists(true)}
          className="min-h-11 shrink-0 rounded-full px-4 text-sm font-medium text-accent-text"
        >
          Edit lists
        </button>
      </nav>

      <button
          type="button"
          onClick={() => setAdding(true)}
          className="min-h-12 w-full rounded-xl bg-accent-fill px-5 font-semibold text-white"
        >
          + Add task
        </button>

      {state.tasks.length === 0 ? (
        <EmptyState message={EMPTY_MESSAGES[view] ?? `No tasks in ${title}`} />
      ) : view === "upcoming" ? (
        upcomingGroups.map(([date, group]) => (
          <section key={date} aria-labelledby={`day-${date}`}>
            <h2 id={`day-${date}`} className="mb-1 text-sm font-semibold uppercase tracking-wide text-label-2">
              {shortDate(date)}
            </h2>
            <ul className="rounded-2xl bg-surface">{group.map(row)}</ul>
          </section>
        ))
      ) : (
        <ul className="rounded-2xl bg-surface">{state.tasks.map(row)}</ul>
      )}

      {!isSmart && state.completed.length > 0 && (
        <section aria-labelledby="completed-heading">
          <h2 id="completed-heading">
            <button
              type="button"
              aria-expanded={showCompleted}
              onClick={() => setShowCompleted(!showCompleted)}
              className="flex min-h-12 w-full items-center justify-between text-sm font-semibold uppercase tracking-wide text-label-2"
            >
              Completed ({state.completed.length})
              <span aria-hidden>{showCompleted ? "▾" : "▸"}</span>
            </button>
          </h2>
          {showCompleted && <ul className="rounded-2xl bg-surface">{state.completed.map(row)}</ul>}
        </section>
      )}

      <Sheet
        open={editing !== null}
        onClose={() => setEditingId(null)}
        title="Edit task"
        primaryAction={{ label: "Save", form: TASK_FORM_ID }}
      >
        {editing && (
          <TaskForm
            key={editing.id}
            task={editing}
            lists={lists}
            onDone={() => setEditingId(null)}
            onDelete={() => remove(editing)}
          />
        )}
      </Sheet>

      <Sheet
        open={adding}
        onClose={() => setAdding(false)}
        title="New task"
        primaryAction={{ label: "Add task", form: TASK_FORM_ID }}
      >
        <TaskForm lists={lists} defaults={defaults} onDone={() => setAdding(false)} />
      </Sheet>

      <Sheet open={managingLists} onClose={() => setManagingLists(false)} title="Edit lists">
        <ListsManager lists={lists} currentView={view} />
      </Sheet>
    </div>
  );
}
