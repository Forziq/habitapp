"use client";

import { Check, ListChecks, Repeat } from "lucide-react";
import type { ReactNode } from "react";
import { dayMonth, relativeDay, shortDate } from "@/lib/dates";
import { recurrenceLabel } from "@/lib/recurrence";
import type { TaskItem } from "@/server/services/tasks";
import { Badge } from "./Badge";
import { ListRow } from "./ListGroup";

type TaskRowProps = {
  task: TaskItem;
  today: string;
  /**
   * What the rows around it already say: "due" groups overdue and today's tasks, "day" groups
   * by date, "list" is one list, so each row says when it's due.
   */
  layout: "due" | "day" | "list";
  onToggle: () => void;
  onOpen?: () => void;
  /** Swipe sugar: each of these is also in the Edit task sheet or on the checkbox. */
  swipe?: { onDelete: () => void; onSnooze: () => void };
  /** Move up/down controls while reordering. */
  reorderControls?: ReactNode;
  as?: "li" | "div";
  look?: "dense" | "flat";
  index?: number;
  selected?: boolean;
};

const PRIORITIES = [
  { mark: "—", name: "No priority" },
  { mark: "! Low", name: "Low priority" },
  { mark: "!! Med", name: "Medium priority" },
  { mark: "!!! High", name: "High priority" },
];

export function PriorityBadge({ priority, className }: { priority: number; className?: string }) {
  const { mark, name } = PRIORITIES[priority];
  return (
    <Badge figure className={className}>
      <span aria-hidden>{mark}</span>
      <span className="sr-only">{name}</span>
    </Badge>
  );
}

/** How far the checklist is and that the task repeats. Nothing for a plain task. */
function TaskMarks({ task }: { task: TaskItem }) {
  const { subtasks, recurrence } = task;
  const done = subtasks.filter((step) => step.done).length;
  return (
    <>
      {subtasks.length > 0 && (
        <span className="text-data inline-flex items-center gap-1 whitespace-nowrap align-middle text-ink-3">
          <ListChecks aria-hidden strokeWidth={1.75} className="size-3.5" />
          <span aria-hidden>{`${done}/${subtasks.length}`}</span>
          <span className="sr-only">{`, ${done} of ${subtasks.length} steps done`}</span>
        </span>
      )}
      {recurrence && (
        <span className="inline-flex align-middle text-ink-3" title={recurrenceLabel(recurrence)}>
          <Repeat aria-hidden strokeWidth={1.75} className="size-3.5" />
          <span className="sr-only">{`, repeats: ${recurrenceLabel(recurrence)}`}</span>
        </span>
      )}
    </>
  );
}

/** The 24 px box in a 44 px target that completes or reopens a task. */
export function TaskCheckbox({ task, onToggle }: { task: Pick<TaskItem, "title" | "completed">; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={task.completed}
      aria-label={`${task.completed ? "Reopen" : "Complete"} ${task.title}`}
      onClick={onToggle}
      className="flex size-11 shrink-0 items-center justify-center rounded-control"
    >
      <span
        className={`flex size-6 items-center justify-center rounded-[6px] border-[1.75px] transition-colors duration-fast ${
          task.completed ? "border-accent bg-accent text-on-accent" : "border-line-strong"
        }`}
      >
        {task.completed && <Check aria-hidden strokeWidth={2.5} className="size-4" />}
      </span>
    </button>
  );
}

export function TaskRow({ task, today, layout, onToggle, onOpen, swipe, reorderControls, as, look = "dense", index, selected }: TaskRowProps) {
  const { dueDate, dueTime, listName, completed } = task;
  const overdue = dueDate !== null && dueDate < today && !completed;
  const tone = overdue ? "text-danger" : "";

  // Phones: one line under the title.
  const when = dueDate && `${overdue ? `Overdue · ${shortDate(dueDate)}` : relativeDay(dueDate, today)}${dueTime ? ` ${dueTime}` : ""}`;
  const parts = layout === "day" ? [listName, dueTime] : layout === "due" ? (overdue ? [when] : [when, listName]) : [when];
  const line = parts.filter(Boolean).join(" · ");
  const marked = task.subtasks.length > 0 || task.recurrence !== null;
  const queued = task.splitQueued && !completed;
  const queuedNote = <span className="font-semibold text-accent-text">Queued for Claude</span>;

  // Desktop: columns. A date on its own always carries its wording for screen readers.
  const column = "shrink-0 max-desk:hidden";
  const before = layout === "due" && dueDate && (
    <span className={`mono text-small w-16 ${column} ${tone || "text-ink-2"}`}>
      {overdue ? dayMonth(dueDate) : (dueTime ?? relativeDay(dueDate, today))}
    </span>
  );
  const after =
    layout === "due" ? (
      <span className={`text-small max-w-24 truncate text-ink-3 ${column}`}>{listName}</span>
    ) : (
      <>
        {layout === "day" ? (
          <span className={`text-small w-20 truncate ${selected ? "text-ink-2" : "text-ink-3"} ${column}`}>{listName}</span>
        ) : (
          <span className={`mono text-small w-24 ${column} ${tone || "text-ink-2"}`}>{dueDate ? (overdue ? dayMonth(dueDate) : relativeDay(dueDate, today)) : "—"}</span>
        )}
        <span className={`mono text-small w-12 text-ink-2 ${column}`}>{dueTime ?? "—"}</span>
      </>
    );

  return (
    <ListRow
      as={as}
      look={look}
      index={index}
      selected={selected || queued}
      title={
        <>
          <span className={completed ? "strike text-ink-3" : selected ? "text-accent-text" : ""}>{task.title}</span>
          {marked && <span className="ml-2 hidden gap-2 align-middle desk:inline-flex"><TaskMarks task={task} /></span>}
          {queued && <span className="text-small ml-2 hidden align-middle desk:inline">{queuedNote}</span>}
        </>
      }
      subtitle={
        (line || marked || queued) && (
          <span className="flex flex-wrap items-center gap-x-2 desk:hidden">
            {line && <span className={tone}>{line}</span>}
            {marked && <TaskMarks task={task} />}
            {queued && queuedNote}
          </span>
        )
      }
      before={before}
      after={after}
      onClick={onOpen}
      leading={<TaskCheckbox task={task} onToggle={onToggle} />}
      trailing={reorderControls || <PriorityBadge priority={task.priority} className={layout === "due" ? "" : "desk:w-21 desk:justify-center"} />}
      swipeActions={
        swipe && {
          leading: [{ label: completed ? "Reopen" : "Complete", tone: "accent", onAction: onToggle }],
          trailing: [
            { label: "Delete", tone: "danger", onAction: swipe.onDelete },
            ...(completed ? [] : [{ label: "Tomorrow", tone: "neutral" as const, onAction: swipe.onSnooze }]),
          ],
        }
      }
    />
  );
}
