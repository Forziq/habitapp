"use client";

import { CalendarArrowDown, Check, Repeat, Trash2, Undo2 } from "lucide-react";
import type { ReactNode } from "react";
import { relativeDay, shortDate } from "@/lib/dates";
import { recurrenceLabel } from "@/lib/recurrence";
import type { TaskItem } from "@/server/services/tasks";
import { Badge } from "./Badge";
import { ListRow } from "./ListGroup";
import { TickMark } from "./Tick";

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
  selected?: boolean;
};

const PRIORITY_NAMES = ["No priority", "Low priority", "Medium priority", "High priority"];

/** One to three exclamation marks in the figure face. Nothing for a task without one. */
export function PriorityMark({ priority }: { priority: number }) {
  if (priority === 0) return null;
  return (
    <span className="mono shrink-0 font-medium">
      <span aria-hidden>{"!".repeat(priority)}</span>
      <span className="sr-only">{PRIORITY_NAMES[priority]}</span>
    </span>
  );
}

/** The round tick in a 44 px target that completes or reopens a task. */
export function TaskCheckbox({ task, onToggle }: { task: Pick<TaskItem, "title" | "completed">; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={task.completed}
      aria-label={`${task.completed ? "Reopen" : "Complete"} ${task.title}`}
      onClick={onToggle}
      className="grid size-11 shrink-0 place-items-center rounded-full"
    >
      <TickMark done={task.completed} />
    </button>
  );
}

export function TaskRow({ task, today, layout, onToggle, onOpen, swipe, reorderControls, as, selected }: TaskRowProps) {
  const { dueDate, dueTime, listName, completed, subtasks, recurrence } = task;
  const overdue = dueDate !== null && dueDate < today && !completed;
  const time = dueTime && <span className="mono text-[0.75rem]">{dueTime}</span>;
  const steps = subtasks.filter((step) => step.done).length;

  const parts: [key: string, part: ReactNode][] = [];
  if (overdue) parts.push(["due", <span key="due" className="font-medium text-danger">Overdue, {shortDate(dueDate)}</span>]);
  else if (layout === "due") parts.push(["due", time ?? "Any time"]);
  else if (layout === "day" && time) parts.push(["due", time]);
  else if (layout === "list" && dueDate) parts.push(["due", <>{relativeDay(dueDate, today)}{time && <> {time}</>}</>]);
  if (layout !== "list") parts.push(["list", listName]);
  if (recurrence) {
    parts.push([
      "repeat",
      <span key="repeat" className="whitespace-nowrap">
        <Repeat aria-hidden strokeWidth={1.8} className="mr-1 inline size-3.5 align-[-0.15em]" />
        <span className="sr-only">repeats: </span>
        {recurrenceLabel(recurrence)}
      </span>,
    ]);
  }
  if (subtasks.length > 0) {
    parts.push([
      "steps",
      <span key="steps" className="whitespace-nowrap">
        <span className="mono text-[0.75rem]">{steps}/{subtasks.length}</span> steps<span className="sr-only"> done</span>
      </span>,
    ]);
  }

  return (
    <ListRow
      as={as}
      selected={selected}
      title={<span className={completed ? "strike text-ink-3" : ""}>{task.title}</span>}
      subtitle={
        (parts.length > 0 || task.splitQueued) && (
          <>
            {parts.map(([key, part], index) => <span key={key}>{index > 0 && " · "}{part}</span>)}
            {task.splitQueued && !completed && <span className="mt-1 block"><Badge tone="queued">Queued for Claude</Badge></span>}
          </>
        )
      }
      onClick={onOpen}
      leading={<span className="-ml-2.5 -mr-1.5 block"><TaskCheckbox task={task} onToggle={onToggle} /></span>}
      trailing={reorderControls || <PriorityMark priority={task.priority} />}
      swipeActions={
        swipe && {
          leading: [{ label: completed ? "Reopen" : "Complete", icon: completed ? Undo2 : Check, tone: "done", onAction: onToggle }],
          trailing: [
            { label: "Delete", icon: Trash2, tone: "danger", onAction: swipe.onDelete },
            ...(completed ? [] : [{ label: "Tomorrow", icon: CalendarArrowDown, tone: "accent" as const, onAction: swipe.onSnooze }]),
          ],
        }
      }
    />
  );
}
