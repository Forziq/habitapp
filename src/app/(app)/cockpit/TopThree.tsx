"use client";

import Link from "next/link";
import { useRef } from "react";
import { relativeDay, shortDate } from "@/lib/dates";
import { ENERGY_LABELS, type Energy } from "@/lib/energy";
import { TOP_MAX, isBestNow } from "@/lib/top-three";
import type { TopTask } from "@/server/services/top-tasks";
import { Done, HEADING_ACTION, ROW, ROWS, RowText, Section, Tag, Tick } from "./parts";
import { useGlide } from "./useGlide";

type Props = {
  /** In the order to show: open ones first, done ones last. */
  tasks: TopTask[];
  chosen: boolean;
  level: Energy | null;
  today: string;
  moreDue: number;
  onToggle: (task: TopTask, row: Element) => void;
  onOpen: (task: TopTask) => void;
  onEdit: () => void;
};

/** "High energy · due 14:30" */
function detailOf(task: TopTask, today: string): string {
  if (task.completed) return task.doneAt ? `Done ${task.doneAt}` : "Done just now";
  const steps = task.subtasks.length > 0 && `${task.subtasks.filter((s) => s.done).length}/${task.subtasks.length} steps`;
  const due = task.dueDate && (task.dueDate < today ? `overdue, ${shortDate(task.dueDate)}` : task.dueDate === today ? task.dueTime && `due ${task.dueTime}` : `due ${relativeDay(task.dueDate, today)}`);
  return [task.energy ? `${ENERGY_LABELS[task.energy]} energy` : null, due, steps].filter(Boolean).join(" · ") || task.listName;
}

export function TopThree({ tasks, chosen, level, today, moreDue, onToggle, onOpen, onEdit }: Props) {
  const list = useRef<HTMLUListElement>(null);
  useGlide(list);
  const done = tasks.filter((task) => task.completed).length;
  return (
    <Section
      label="Top 3 today"
      className="[grid-area:top]"
      aside={
        <span className="flex items-center gap-2">
          {tasks.length > 0 && <span className="small-mono text-ink-3">{done} of {tasks.length} done</span>}
          <button type="button" onClick={onEdit} className={HEADING_ACTION}>{chosen ? "Edit" : "Choose"}</button>
        </span>
      }
    >
      {tasks.length === 0 ? (
        <div className="rounded-[14px] border border-dashed border-ink-3 p-4 text-sm text-ink-2">Nothing due today. Choose up to {TOP_MAX} things worth doing.</div>
      ) : (
        <ul ref={list} className={`relative ${ROWS}`}>
          {tasks.map((task, index) => (
            <li key={task.id} data-glide={task.id} className={ROW}>
              <Tick done={task.completed} label={`${task.completed ? "Reopen" : "Complete"} ${task.title}`} onPress={(event) => onToggle(task, event.currentTarget)} />
              <button type="button" onClick={() => onOpen(task)} className="flex h-full min-w-0 flex-1 items-center rounded-lg text-left -outline-offset-2">
                <RowText title={task.title} detail={detailOf(task, today)} done={task.completed} />
              </button>
              {task.completed ? <Done /> : isBestNow(task, index, level) && <Tag tone="now">Best now</Tag>}
            </li>
          ))}
        </ul>
      )}
      {(moreDue > 0 || !chosen) && (
        <p className="flex min-h-11 items-center justify-between gap-3 px-1 text-sm text-ink-2">
          {!chosen && tasks.length > 0 ? "Not chosen yet: the first ones due." : <span />}
          {moreDue > 0 && (
            <Link href="/tasks/today" className="-mr-1 flex min-h-11 shrink-0 items-center rounded-lg px-1 font-medium text-accent-text hover:underline">
              {moreDue} more due
            </Link>
          )}
        </p>
      )}
    </Section>
  );
}
