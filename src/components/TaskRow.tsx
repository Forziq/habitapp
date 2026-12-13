"use client";

import { CalendarClock, Check, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { addDays } from "@/lib/day";
import type { TaskItem } from "@/server/services/tasks";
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
  { mark: "", name: "", colour: "" },
  { mark: "!", name: "Low priority", colour: "text-accent-text" },
  { mark: "!!", name: "Medium priority", colour: "text-warning" },
  { mark: "!!!", name: "High priority", colour: "text-danger" },
];

export function TaskRow({ task, today, onToggle, onOpen, showList, swipe, reorderControls, as }: TaskRowProps) {
  const due = task.dueDate ? dueLabel(task.dueDate, today) : null;
  const priority = PRIORITIES[task.priority];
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
      title={<span className={task.completed ? "text-label-2 line-through" : ""}>{task.title}</span>}
      subtitle={subtitle}
      onClick={onOpen}
      leading={
        <button
          type="button"
          role="checkbox"
          aria-checked={task.completed}
          aria-label={`${task.completed ? "Reopen" : "Complete"} ${task.title}`}
          onClick={onToggle}
          className="flex size-11 items-center justify-center"
        >
          <span
            className={`flex size-6 items-center justify-center rounded-full border-2 ${
              task.completed ? "border-accent bg-accent text-white" : "border-label-3"
            }`}
          >
            {task.completed && <Check aria-hidden strokeWidth={3} className="size-4" />}
          </span>
        </button>
      }
      trailing={
        reorderControls ??
        (priority.mark && (
          <span className={`text-headline pr-2 ${priority.colour}`}>
            <span aria-hidden>{priority.mark}</span>
            <span className="sr-only">{priority.name}</span>
          </span>
        ))
      }
      swipeActions={
        swipe && {
          leading: [
            {
              label: task.completed ? "Reopen" : "Complete",
              icon: <Check aria-hidden strokeWidth={2} className="size-5" />,
              tone: "accent",
              onAction: onToggle,
            },
          ],
          trailing: [
            { label: "Delete", icon: <Trash2 aria-hidden strokeWidth={1.75} className="size-5" />, tone: "danger", onAction: swipe.onDelete },
            ...(task.completed
              ? []
              : [
                  {
                    label: "Tomorrow",
                    icon: <CalendarClock aria-hidden strokeWidth={1.75} className="size-5" />,
                    tone: "neutral" as const,
                    onAction: swipe.onSnooze,
                  },
                ]),
          ],
        }
      }
    />
  );
}
