"use client";

import type { TaskItem } from "@/server/queries";
import { addDays } from "@/lib/day";

type TaskRowProps = {
  task: TaskItem;
  today: string;
  onToggle: () => void;
  onOpen?: () => void;
  showList?: boolean;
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

const PRIORITY_COLOURS = ["", "text-accent-text", "text-warning", "text-danger"];

export function TaskRow({ task, today, onToggle, onOpen, showList }: TaskRowProps) {
  const due = task.dueDate ? dueLabel(task.dueDate, today) : null;
  const hasMeta = due || task.dueTime || showList;

  const body = (
    <>
      <span className={`block text-base ${task.completed ? "text-label-2 line-through" : ""}`}>
        {task.title}
      </span>
      {hasMeta && (
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-label-2">
          {due && <span className={due.overdue ? "text-danger" : ""}>{due.text}</span>}
          {task.dueTime && <span>{task.dueTime}</span>}
          {showList && <span>{task.listName}</span>}
        </span>
      )}
    </>
  );

  return (
    <li className="flex items-center gap-1 border-b border-separator last:border-b-0">
      <button
        type="button"
        role="checkbox"
        aria-checked={task.completed}
        aria-label={`${task.completed ? "Reopen" : "Complete"} ${task.title}`}
        onClick={onToggle}
        className="flex size-12 shrink-0 items-center justify-center"
      >
        <span
          className={`flex size-6 items-center justify-center rounded-full border-2 ${
            task.completed ? "border-accent bg-accent text-white" : "border-label-3"
          }`}
        >
          {task.completed && (
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden>
              <path d="M5 12l5 5 9-10" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </span>
      </button>
      {onOpen ? (
        <button type="button" onClick={onOpen} className="min-h-12 flex-1 py-2 pr-2 text-left">
          {body}
        </button>
      ) : (
        <div className="min-h-12 flex-1 py-2 pr-2">{body}</div>
      )}
      {task.priority > 0 && (
        <span
          className={`pr-3 font-bold ${PRIORITY_COLOURS[task.priority]}`}
          aria-label={`Priority ${task.priority}`}
        >
          {"!".repeat(task.priority)}
        </span>
      )}
    </li>
  );
}
