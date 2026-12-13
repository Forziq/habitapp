"use client";

import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { addDays } from "@/lib/day";
import type { TaskItem } from "@/server/services/tasks";
import { Badge } from "./Badge";
import { ListRow } from "./ListGroup";

type TaskRowProps = {
  task: TaskItem;
  today: string;
  onToggle: () => void;
  onOpen?: () => void;
  showList?: boolean;
  /** Swipe sugar: each of these is also in the Edit task sheet or on the checkbox. */
  swipe?: { onDelete: () => void; onSnooze: () => void };
  /** Move up/down controls while reordering. */
  reorderControls?: ReactNode;
  as?: "li" | "div";
  index?: number;
};

/** "Tue 8 Dec" from a YYYY-MM-DD string, independent of the viewer's time zone. */
export function shortDate(date: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

function dueLabel(date: string, today: string): { text: string; overdue: boolean } {
  if (date < today) return { text: `Overdue · ${shortDate(date)}`, overdue: true };
  if (date === today) return { text: "Today", overdue: false };
  if (date === addDays(today, 1)) return { text: "Tomorrow", overdue: false };
  return { text: shortDate(date), overdue: false };
}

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

export function TaskRow({ task, today, onToggle, onOpen, showList, swipe, reorderControls, as, index }: TaskRowProps) {
  const due = task.dueDate ? dueLabel(task.dueDate, today) : null;
  const subtitle =
    due || showList ? (
      <>
        {due && (
          <span className={due.overdue ? "text-danger" : ""}>
            {due.text}
            {task.dueTime ? ` ${task.dueTime}` : ""}
          </span>
        )}
        {due && showList && " · "}
        {showList && task.listName}
      </>
    ) : null;

  return (
    <ListRow
      as={as}
      index={index}
      title={<span className={task.completed ? "strike text-ink-3" : ""}>{task.title}</span>}
      subtitle={subtitle}
      onClick={onOpen}
      leading={<TaskCheckbox task={task} onToggle={onToggle} />}
      trailing={reorderControls ?? <PriorityBadge priority={task.priority} />}
      swipeActions={
        swipe && {
          leading: [{ label: task.completed ? "Reopen" : "Complete", tone: "accent", onAction: onToggle }],
          trailing: [
            { label: "Delete", tone: "danger", onAction: swipe.onDelete },
            ...(task.completed ? [] : [{ label: "Tomorrow", tone: "neutral" as const, onAction: swipe.onSnooze }]),
          ],
        }
      }
    />
  );
}
