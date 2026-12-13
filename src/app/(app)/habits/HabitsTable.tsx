"use client";

import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, GripVertical } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type ReactNode } from "react";
import { Badge } from "@/components/Badge";
import { Card } from "@/components/Card";
import { DaySquare } from "@/components/DaySquare";
import { HabitName } from "@/components/HabitName";
import { shortDate } from "@/lib/dates";
import { scheduleLabel, type HabitDay } from "@/lib/habits";
import type { HabitCard } from "@/server/services/habit-stats";

type SortKey = "name" | "currentStreak" | "bestStreak";

const COMPARE: Record<SortKey, (a: HabitCard, b: HabitCard) => number> = {
  name: (a, b) => a.name.localeCompare(b.name, "en-GB"),
  currentStreak: (a, b) => b.currentStreak - a.currentStreak,
  bestStreak: (a, b) => b.bestStreak - a.bestStreak,
};

/** "Thu 10 Dec · 6 of 8 glasses" */
export function dayTooltip(habit: Pick<HabitCard, "type" | "target" | "unit">, day: HabitDay): string {
  const what =
    habit.type === "count" && (day.value > 0 || day.scheduled)
      ? `${day.value.toLocaleString("en-GB")} of ${habit.target.toLocaleString("en-GB")}${habit.unit ? ` ${habit.unit}` : ""}`
      : { done: "done", part: "part done", missed: "not done", off: "not due" }[day.state];
  return `${shortDate(day.date)} · ${what}`;
}

/** Desktop: every habit in a table that sorts by name, streak or best. The user's own order is the default and drags. */
export function HabitsTable({ habits, onReorder }: { habits: HabitCard[]; onReorder: (ids: number[]) => void }) {
  const [sort, setSort] = useState<SortKey | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const dndId = useId();
  const rows = sort ? [...habits].sort(COMPARE[sort]) : habits;
  const ids = rows.map((h) => h.id);

  function onDragEnd({ active, over }: DragEndEvent) {
    if (over && active.id !== over.id) onReorder(arrayMove(ids, ids.indexOf(Number(active.id)), ids.indexOf(Number(over.id))));
  }

  const sortable = (key: SortKey, label: string, className: string) => (
    <th scope="col" aria-sort={sort === key ? (key === "name" ? "ascending" : "descending") : undefined} className={`border-b border-line p-0 ${className}`}>
      <button
        type="button"
        onClick={() => setSort(sort === key ? null : key)}
        className={`text-label inline-flex min-h-10 w-full items-center gap-1 px-3 -outline-offset-2 hover:text-ink ${key === "name" ? "pl-11" : "justify-end"}`}
      >
        {label}
        {sort === key && (key === "name" ? <ArrowUp aria-hidden className="size-3.5" /> : <ArrowDown aria-hidden className="size-3.5" />)}
      </button>
    </th>
  );
  const plain = (label: string, className: string) => (
    <th scope="col" className={`text-label border-b border-line px-3 text-left ${className}`}>{label}</th>
  );

  return (
    <div className="space-y-5 max-desk:hidden">
      <Card index={3} className="overflow-clip">
        <DndContext id={dndId} sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={ids} strategy={verticalListSortingStrategy} disabled={sort !== null}>
            <table className="w-full table-fixed border-separate border-spacing-0 text-sm">
              <thead className="text-ink-3">
                <tr>
                  {sortable("name", "Habit", "text-left")}
                  {plain("Schedule", "w-48")}
                  {plain("Reminder", "w-25 max-wide:hidden")}
                  {sortable("currentStreak", "Streak", "w-21")}
                  {sortable("bestStreak", "Best", "w-18")}
                  {plain("Last 14 days", "w-[259px]")}
                </tr>
              </thead>
              <tbody>
                {rows.map((habit) => (
                  <HabitTableRow key={habit.id} habit={habit} draggable={sort === null && rows.length > 1} />
                ))}
              </tbody>
            </table>
          </SortableContext>
        </DndContext>
      </Card>
      <div className="text-small flex items-center gap-5 text-ink-2">
        <Legend state="done">Done</Legend>
        <Legend state="part">Part done</Legend>
        <Legend state="missed">Missed or not due</Legend>
        <span className="ml-auto">{sort ? "Sorted. Click the heading again for your own order." : "Drag a row's handle to reorder · click a row to open it"}</span>
      </div>
    </div>
  );
}

export function Legend({ state, children }: { state: HabitDay["state"]; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <DaySquare state={state} />
      {children}
    </span>
  );
}

function HabitTableRow({ habit, draggable }: { habit: HabitCard; draggable: boolean }) {
  const router = useRouter();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: habit.id });
  const done = habit.recent.filter((day) => day.state === "done").length;
  const cell = "border-b border-line px-3 py-2 group-last/row:border-b-0";
  return (
    <tr
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest("a, button")) router.push(`/habits/${habit.id}`);
      }}
      className={`group/row cursor-pointer transition-colors duration-fast hover:bg-raised ${isDragging ? "relative z-10 bg-surface shadow-dialog" : ""}`}
    >
      <th scope="row" className={`${cell} pl-1.5! text-left font-medium`}>
        <div className="flex min-w-0 items-center">
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={`Reorder ${habit.name}`}
            disabled={!draggable}
            className="flex h-8 w-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-control text-ink-3 opacity-0 focus-visible:opacity-100 disabled:invisible group-hover/row:opacity-100"
          >
            <GripVertical aria-hidden strokeWidth={1.75} className="size-4" />
          </button>
          <Badge figure className="mr-2.5">{habit.type === "count" ? "Count" : "Tick"}</Badge>
          <Link href={`/habits/${habit.id}`} title={habit.name} className="truncate"><HabitName habit={habit} /></Link>
        </div>
      </th>
      <td className={`${cell} truncate text-ink-2`}>
        {scheduleLabel(habit)}
        {habit.type === "count" && ` · ${habit.target.toLocaleString("en-GB")}${habit.unit ? ` ${habit.unit}` : ""}`}
      </td>
      <td className={`${cell} mono text-ink-2 max-wide:hidden`}>{habit.reminderTime ?? "—"}</td>
      <td className={`${cell} mono text-right font-semibold`}>{habit.currentStreak}</td>
      <td className={`${cell} mono text-right text-ink-2`}>{habit.bestStreak}</td>
      <td className={cell}>
        <div role="img" aria-label={`${done} of the last 14 days done`} className="flex gap-[3px]">
          {habit.recent.map((day, index) => (
            <DaySquare key={day.date} state={day.state} index={index / 2} title={dayTooltip(habit, day)} />
          ))}
        </div>
      </td>
    </tr>
  );
}
