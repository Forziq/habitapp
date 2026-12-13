"use client";

import { ChevronDown, ChevronRight, ListTree, Plus } from "lucide-react";
import Link from "next/link";
import { startTransition, useEffect, useOptimistic, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { ListGroup } from "@/components/ListGroup";
import { Sheet } from "@/components/Sheet";
import { ReorderToggle, SortableGroup } from "@/components/SortableGroup";
import { TaskRow, shortDate } from "@/components/TaskRow";
import { PageHeader } from "@/components/PageHeader";
import { useToast } from "@/components/Toast";
import { addDays } from "@/lib/day";
import { deleteTask, reorderTasks, restoreTask, setTaskCompleted, snoozeTask, updateTask } from "@/server/actions/tasks";
import type { ListItem } from "@/server/services/lists";
import type { TaskItem } from "@/server/services/tasks";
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

type Change =
  | { type: "toggle" | "remove"; id: number }
  | { type: "snooze"; id: number; dueDate: string; leavesView: boolean }
  | { type: "order"; ids: number[] };
type State = { tasks: TaskItem[]; completed: TaskItem[] };

function reduce(state: State, change: Change): State {
  if (change.type === "order") {
    return { ...state, tasks: change.ids.map((id) => state.tasks.find((t) => t.id === id)!).filter(Boolean) };
  }
  const task = [...state.tasks, ...state.completed].find((t) => t.id === change.id);
  if (!task) return state;
  const rest = {
    tasks: state.tasks.filter((t) => t.id !== change.id),
    completed: state.completed.filter((t) => t.id !== change.id),
  };
  if (change.type === "remove") return rest;
  if (change.type === "snooze") {
    if (change.leavesView) return rest;
    return { ...state, tasks: state.tasks.map((t) => (t.id === change.id ? { ...t, dueDate: change.dueDate } : t)) };
  }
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
  const [reordering, setReordering] = useState(false);
  const chips = useRef<HTMLElement>(null);

  const isSmart = view === "today" || view === "upcoming";
  const editing = [...state.tasks, ...state.completed].find((t) => t.id === editingId) ?? null;
  const inboxId = lists.find((l) => l.isInbox)?.id ?? lists[0].id;
  const listId = /^\d+$/.test(view) ? Number(view) : inboxId;
  const tomorrow = addDays(today, 1);

  useEffect(() => {
    const nav = chips.current;
    const active = nav?.querySelector<HTMLElement>("[aria-current]");
    if (nav && active) nav.scrollLeft = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2;
  }, []);

  function toggle(task: TaskItem) {
    startTransition(async () => {
      apply({ type: "toggle", id: task.id });
      const result = await setTaskCompleted(task.id, !task.completed);
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  function remove(task: TaskItem) {
    setEditingId(null);
    startTransition(async () => {
      apply({ type: "remove", id: task.id });
      const result = await deleteTask(task.id);
      if (!result.ok) {
        toast(result.error, { tone: "error" });
        return;
      }
      toast("Task deleted", {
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

  function snooze(task: TaskItem) {
    setEditingId(null);
    startTransition(async () => {
      apply({ type: "snooze", id: task.id, dueDate: tomorrow, leavesView: view === "today" });
      const result = await snoozeTask(task.id);
      if (!result.ok) {
        toast(result.error, { tone: "error" });
        return;
      }
      toast("Moved to tomorrow", {
        action: {
          label: "Undo",
          onClick: () => {
            startTransition(async () => {
              const restored = await updateTask(task.id, { dueDate: task.dueDate });
              if (!restored.ok) toast(restored.error);
            });
          },
        },
      });
    });
  }

  function reorder(ids: number[]) {
    startTransition(async () => {
      apply({ type: "order", ids });
      const result = await reorderTasks(listId, ids);
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  const defaults = {
    listId,
    dueDate: view === "today" ? today : view === "upcoming" ? tomorrow : null,
  };

  const row = (task: TaskItem, reorderControls?: ReactNode, as?: "div") => (
    <TaskRow
      key={task.id}
      as={as}
      task={task}
      today={today}
      showList={isSmart}
      onToggle={() => toggle(task)}
      onOpen={() => setEditingId(task.id)}
      swipe={{ onDelete: () => remove(task), onSnooze: () => snooze(task) }}
      reorderControls={reorderControls}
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

  const chipItems = [
    { key: "inbox", name: "Inbox", count: lists.find((l) => l.isInbox)?.openCount },
    { key: "today", name: "Today", count: undefined },
    { key: "upcoming", name: "Upcoming", count: undefined },
    ...lists.filter((l) => !l.isInbox).map((l) => ({ key: String(l.id), name: l.name, count: l.openCount })),
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={title}
        actions={
          <>
            {!isSmart && state.tasks.length > 1 && <ReorderToggle reordering={reordering} onChange={setReordering} />}
            <IconButton label="Edit lists" onClick={() => setManagingLists(true)} icon={<ListTree aria-hidden strokeWidth={1.75} className="size-5" />} />
            <IconButton label="Add task" onClick={() => setAdding(true)} icon={<Plus aria-hidden strokeWidth={1.75} className="size-5" />} />
          </>
        }
      />

      <nav
        ref={chips}
        aria-label="Task views"
        className="relative -mx-4 flex gap-2 overflow-x-auto overscroll-x-contain px-4 [mask-image:linear-gradient(to_right,black_calc(100%-32px),transparent)] [scrollbar-width:none] min-[428px]:-mx-5 min-[428px]:px-5 desk:mx-0 desk:flex-wrap desk:px-0 desk:[mask-image:none]"
      >
        {chipItems.map((item) => {
          const active = item.key === view;
          return (
            <Link
              key={item.key}
              href={`/tasks/${item.key}`}
              aria-current={active ? "page" : undefined}
              className={`text-control flex min-h-11 shrink-0 items-center gap-2 rounded-full px-4 font-medium ${
                active ? "bg-accent text-on-accent" : "bg-surface"
              }`}
            >
              {item.name}
              {item.count ? <span className={`tabular-nums ${active ? "text-white" : "text-ink-2"}`}>{item.count}</span> : null}
            </Link>
          );
        })}
      </nav>

      {state.tasks.length === 0 ? (
        <EmptyState title={EMPTY_MESSAGES[view] ?? `No tasks in ${title}`}>
          <Button variant="quiet" onClick={() => setAdding(true)}>Add a task</Button>
        </EmptyState>
      ) : view === "upcoming" ? (
        upcomingGroups.map(([date, group]) => {
          const heading = date === tomorrow ? "Tomorrow" : shortDate(date);
          return (
            <section key={date} aria-labelledby={`day-${date}`} className="space-y-2">
              <h2 id={`day-${date}`} className="text-small px-4 font-semibold text-ink-2">{heading}</h2>
              <ListGroup label={heading}>{group.map((task) => row(task))}</ListGroup>
            </section>
          );
        })
      ) : isSmart ? (
        <ListGroup label={title}>{state.tasks.map((task) => row(task))}</ListGroup>
      ) : (
        <SortableGroup
          items={state.tasks}
          label={title}
          reordering={reordering}
          onReorder={reorder}
          nameOf={(task) => task.title}
          renderRow={(task, controls) => row(task, controls, "div")}
        />
      )}

      {!isSmart && state.completed.length > 0 && (
        <section aria-labelledby="completed-heading" className="space-y-2">
          <ListGroup>
            <li>
              <h2 id="completed-heading">
                <button
                  type="button"
                  aria-expanded={showCompleted}
                  onClick={() => setShowCompleted(!showCompleted)}
                  className="text-body flex min-h-[52px] w-full items-center justify-between px-4"
                >
                  Completed ({state.completed.length})
                  {showCompleted ? (
                    <ChevronDown aria-hidden strokeWidth={1.75} className="size-5 text-ink-3" />
                  ) : (
                    <ChevronRight aria-hidden strokeWidth={1.75} className="size-5 text-ink-3" />
                  )}
                </button>
              </h2>
            </li>
          </ListGroup>
          {showCompleted && <ListGroup label="Completed tasks">{state.completed.map((task) => row(task))}</ListGroup>}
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
            onSnooze={editing.completed ? undefined : () => snooze(editing)}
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
