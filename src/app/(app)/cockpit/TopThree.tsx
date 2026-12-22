"use client";

import Link from "next/link";
import { useRef, type RefObject } from "react";
import { relativeDay, shortDate } from "@/lib/dates";
import { ENERGY_LABELS, type Energy } from "@/lib/energy";
import { TOP_MAX, isBestNow } from "@/lib/top-three";
import type { TopTask } from "@/server/services/top-tasks";
import { Badge } from "@/components/Badge";
import { HEADING_ACTION, PANEL_NOTE, PANEL_OPEN, PANEL_ROW, PANEL_ROWS, Panel, PanelText, Tick } from "./parts";
import { Ring } from "./Ring";
import { useGlide } from "./useGlide";

type Props = {
  /** In the order to show: open ones first, done ones last. */
  tasks: TopTask[];
  chosen: boolean;
  level: Energy | null;
  today: string;
  moreDue: number;
  halo: RefObject<HTMLSpanElement | null>;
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

export function TopThree({ tasks, chosen, level, today, moreDue, halo, onToggle, onOpen, onEdit }: Props) {
  const list = useRef<HTMLUListElement>(null);
  useGlide(list);
  const done = tasks.filter((task) => task.completed).length;
  return (
    <Panel
      label="Top 3 today"
      status={tasks.length === 0 ? "Nothing picked yet" : done === tasks.length ? "All done, the rest is a bonus" : `${tasks.length - done} to go`}
      node="filled"
      className="[grid-area:top]"
      ring={<Ring spine="top" index={0} done={done} total={tasks.length} label={tasks.length === 0 ? "No tasks picked" : `Top 3: ${done} of ${tasks.length} done`} halo={halo} />}
      action={<button type="button" onClick={onEdit} className={HEADING_ACTION}>{chosen ? "Edit" : "Choose"}</button>}
    >
      {tasks.length === 0 ? (
        <p className={`${PANEL_NOTE} rounded-[14px] border border-dashed border-ink-3 p-4 text-ink-2`}>Nothing due today. Choose up to {TOP_MAX} things worth doing.</p>
      ) : (
        <ul ref={list} className={`relative ${PANEL_ROWS}`}>
          {tasks.map((task, index) => (
            <li key={task.id} data-glide={task.id} className={PANEL_ROW}>
              <Tick done={task.completed} label={`${task.completed ? "Reopen" : "Complete"} ${task.title}`} onPress={(event) => onToggle(task, event.currentTarget)} />
              <button type="button" onClick={() => onOpen(task)} className={PANEL_OPEN}>
                <PanelText title={task.title} detail={detailOf(task, today)} done={task.completed} />
              </button>
              {task.completed ? <Badge tone="good">Done</Badge> : isBestNow(task, index, level) && <Badge tone="accent">Best now</Badge>}
            </li>
          ))}
        </ul>
      )}
      {(moreDue > 0 || !chosen) && (
        <p className="flex min-h-11 items-center justify-between gap-3 border-t border-line px-4 pt-1 text-sm text-ink-2 desk:px-6">
          {!chosen && tasks.length > 0 ? "Not chosen yet: the first ones due." : <span />}
          {moreDue > 0 && (
            <Link href="/tasks/today" className="-mr-1 flex min-h-11 shrink-0 items-center rounded-lg px-1 font-medium text-accent hover:underline">
              {moreDue} more due
            </Link>
          )}
        </p>
      )}
    </Panel>
  );
}
