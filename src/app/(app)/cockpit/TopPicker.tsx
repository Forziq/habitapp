"use client";

import { Check } from "lucide-react";
import { ListGroup } from "@/components/ListGroup";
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

  const full = value.length === TOP_MAX;
  if (tasks.length === 0) return <p className="text-ink-2">No open tasks. Capture one with + and sort it, or add it under Track, Tasks.</p>;
  return (
    <ListGroup label="Tasks to pick from">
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
              // Still answers a press, by saying why it can't be picked.
              aria-disabled={(full && !picked) || undefined}
              onClick={() => toggle(task.id)}
              className={`flex min-h-16 w-full items-center gap-3 px-(--row-x) py-2.5 text-left -outline-offset-2 transition-[background-color,opacity] duration-fast hover:bg-row ${full && !picked ? "opacity-55" : ""}`}
            >
              <span aria-hidden className={`mono grid size-[34px] shrink-0 place-items-center rounded-full text-sm font-medium transition-colors duration-base ${picked ? "bg-accent text-on-accent" : "border-[1.5px] border-ink-3"}`}>
                {picked && (task.completed ? <Check strokeWidth={3} className="size-4" /> : place + 1)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium wrap-anywhere">{task.title}</span>
                <span className="text-small mt-0.5 block text-ink-2">{detail}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ListGroup>
  );
}
