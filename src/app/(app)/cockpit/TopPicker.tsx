"use client";

import { Check } from "lucide-react";
import { useToast } from "@/components/Toast";
import { relativeDay } from "@/lib/dates";
import { ENERGY_LABELS } from "@/lib/energy";
import { TOP_MAX } from "@/lib/top-three";
import type { TaskItem } from "@/server/services/tasks";

type Props = {
  tasks: TaskItem[];
  today: string;
  /** Task ids, in the order they were picked. */
  value: number[];
  onChange: (value: number[]) => void;
};

/** Up to three tasks, numbered as they're picked. */
export function TopPicker({ tasks, today, value, onChange }: Props) {
  const toast = useToast();

  function toggle(id: number) {
    if (value.includes(id)) onChange(value.filter((one) => one !== id));
    else if (value.length < TOP_MAX) onChange([...value, id]);
    else toast("Three is the most. Take one off first.");
  }

  if (tasks.length === 0) return <p className="text-ink-2">No open tasks. Capture one with + and sort it, or add it under Track, Tasks.</p>;
  return (
    <ul aria-label="Tasks to pick from" className="overflow-hidden rounded-card border border-line bg-surface">
      {tasks.map((task) => {
        const place = value.indexOf(task.id);
        const picked = place !== -1;
        const detail = [task.completed ? "Done" : task.dueDate && (task.dueDate < today ? "Overdue" : relativeDay(task.dueDate, today)), task.energy && `${ENERGY_LABELS[task.energy]} energy`, task.listName].filter(Boolean).join(" · ");
        return (
          <li key={task.id} className="border-t border-line first:border-t-0">
            <button
              type="button"
              role="checkbox"
              aria-checked={picked}
              onClick={() => toggle(task.id)}
              className={`flex min-h-14 w-full items-center gap-3 px-3.5 py-2 text-left -outline-offset-2 transition-colors duration-fast ${picked ? "bg-accent-soft" : "hover:bg-raised"}`}
            >
              <span aria-hidden className={`mono grid size-6 shrink-0 place-items-center rounded-full border-[1.5px] text-xs font-semibold ${picked ? "border-accent bg-accent text-on-accent" : "border-ink-3"}`}>
                {picked && (task.completed ? <Check strokeWidth={3} className="size-3.5" /> : place + 1)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 break-words">{task.title}</span>
                <span className="text-small block truncate text-ink-2">{detail}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
