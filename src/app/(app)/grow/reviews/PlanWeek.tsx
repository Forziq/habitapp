"use client";

import { DndContext, MouseSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { useId, useState } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { PickMark } from "@/components/Tick";
import { dayMonth, weekdayName } from "@/lib/dates";
import type { PlanDay, WeekReview } from "@/server/services/reviews";
import type { TaskRef } from "@/server/services/task-moves";
import { PartName } from "./charts";

const SHOWN = 8;
const counted = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const shortDay = (date: string) => weekdayName(date).slice(0, 3);

/** Where each task goes. "leave": it stays as it is. */
export type Placed = Record<number, string | "leave">;

/** The review of a week can be done late: by then the week to plan has begun. */
export const planName = ({ from }: Pick<WeekReview["next"], "from">, today: string) => (from <= today ? "This week" : "Next week");

type Props = { next: WeekReview["next"]; today: string; placed: Placed; onPlace: (placed: Placed) => void };

/** Tasks without a day beside the week they can go in: tap one and then a day, or drag it there with a mouse. */
export function PlanWeek({ next, today, placed, onPlace }: Props) {
  const { toPlace, days } = next;
  const planned = planName(next, today);
  const [open, setOpen] = useState<number | null>(toPlace[0]?.id ?? null);
  const [all, setAll] = useState(false);
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }));
  const dndId = useId();
  const shown = all ? toPlace : toPlace.slice(0, SHOWN);
  const added = (date: string) => toPlace.filter((task) => placed[task.id] === date);
  const load = (day: PlanDay) => day.classes.length + day.tasks.length + added(day.date).length;

  function place(taskId: number, to: string | "leave") {
    const after = { ...placed, [taskId]: to };
    onPlace(after);
    // On to the next one that has no answer yet.
    const at = shown.findIndex((task) => task.id === taskId);
    setOpen([...shown.slice(at + 1), ...shown.slice(0, at)].find((task) => after[task.id] === undefined)?.id ?? null);
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    if (over) place(Number(active.id), String(over.id));
  }

  return (
    <DndContext id={dndId} sensors={sensors} onDragEnd={onDragEnd}>
      <div className="flex flex-col gap-5 desk:grid desk:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] desk:items-start">
        {toPlace.length > 0 && (
          <div className="flex min-w-0 flex-col gap-3">
            <ul aria-label="To place" className="glass relative rounded-panel py-1 has-data-dragging:z-10">
              {shown.map((task) => (
                <TaskToPlace key={task.id} task={task} today={today} days={days} load={load} to={placed[task.id]} open={open === task.id} onOpen={() => setOpen(open === task.id ? null : task.id)} onPlace={(to) => place(task.id, to)} />
              ))}
            </ul>
            {shown.length < toPlace.length && <Button variant="ghost" size="small" onClick={() => setAll(true)} className="self-start">Show all <span className="mono">{toPlace.length}</span></Button>}
          </div>
        )}
        <section aria-label={planned} className={`glass flex min-w-0 flex-col rounded-panel px-4 py-3 desk:p-5 ${toPlace.length === 0 ? "desk:col-span-2" : ""}`}>
          <PartName>{planned}</PartName>
          <ul className="divide-y divide-line">
            {days.map((day) => <DayRow key={day.date} day={day} over={day.date < today} added={added(day.date)} />)}
          </ul>
        </section>
      </div>
    </DndContext>
  );
}

function TaskToPlace({ task, today, days, load, to, open, onOpen, onPlace }: {
  task: TaskRef;
  today: string;
  days: PlanDay[];
  load: (day: PlanDay) => number;
  to: string | undefined;
  open: boolean;
  onOpen: () => void;
  onPlace: (to: string) => void;
}) {
  const { setNodeRef, listeners, transform, isDragging } = useDraggable({ id: task.id });
  const chosen = to !== undefined && to !== "leave";
  const chip = (selected: boolean) => `flex min-h-12 flex-col items-center justify-center rounded-field text-sm font-medium transition-colors duration-fast disabled:opacity-55 ${selected ? "border border-accent bg-accent-soft text-ink" : "row text-ink-2 hover:border-accent"}`;
  return (
    <li ref={setNodeRef} data-dragging={isDragging ? "" : undefined} style={{ transform: CSS.Translate.toString(transform) }} className={`border-t border-line first:border-t-0 ${isDragging ? "relative z-10 rounded-field bg-surface shadow-menu" : ""}`}>
      <button type="button" aria-expanded={open} onClick={onOpen} {...listeners} className="flex min-h-16 w-full items-center gap-3 px-(--row-x) py-2.5 text-left -outline-offset-2 hover:bg-row desk:cursor-grab">
        <PickMark picked={chosen} />
        <span className="min-w-0 flex-1">
          <span className="block font-medium wrap-anywhere">{task.title}</span>
          <span className="text-small mt-0.5 block text-ink-2">{task.dueDate ? <>Was due <span className="mono">{dayMonth(task.dueDate)}</span></> : task.listName}</span>
        </span>
        {chosen ? <Badge tone="accent">{shortDay(to)}</Badge> : to === "leave" ? <Badge tone="dashed">Left</Badge> : task.dueDate && <Badge tone="warn">Overdue</Badge>}
      </button>
      {open && (
        <div role="group" aria-label={`A day for ${task.title}`} className="grid grid-cols-4 gap-2 px-(--row-x) pb-4 pt-1">
          {days.map((day) => (
            <button key={day.date} type="button" disabled={day.date < today} aria-pressed={to === day.date} onClick={() => onPlace(day.date)} className={chip(to === day.date)}>
              {shortDay(day.date)}
              <span className="mono text-xs text-ink-2">{load(day) > 0 ? <>{load(day)}<span className="sr-only"> already</span></> : <><span aria-hidden>–</span><span className="sr-only">free</span></>}</span>
            </button>
          ))}
          <button type="button" aria-pressed={to === "leave"} onClick={() => onPlace("leave")} className={chip(to === "leave")}>Leave it</button>
        </div>
      )}
    </li>
  );
}

function DayRow({ day, over, added }: { day: PlanDay; over: boolean; added: TaskRef[] }) {
  const { setNodeRef, isOver } = useDroppable({ id: day.date, disabled: over });
  const names = [...day.tasks, ...added].map((task) => task.title);
  return (
    <li ref={setNodeRef} className={`flex min-h-14 gap-3 py-2.5 transition-colors duration-fast ${isOver ? "-mx-2 rounded-field bg-accent-soft px-2" : ""} ${over ? "text-ink-2" : ""}`}>
      <span className="w-14 shrink-0">
        <span className="block text-sm font-medium">{shortDay(day.date)}</span>
        <span className="mono block text-xs text-ink-2">{dayMonth(day.date)}</span>
      </span>
      <span className="text-small min-w-0 flex-1 self-center">
        {names.length > 0 && <span className="line-clamp-3 block wrap-anywhere">{names.join(", ")}</span>}
        <span className="block text-ink-2">{day.classes.length > 0 ? <>{counted(day.classes.length, "class", "classes")} from <span className="mono">{day.classes[0].start}</span></> : names.length === 0 && "Free"}</span>
      </span>
    </li>
  );
}
