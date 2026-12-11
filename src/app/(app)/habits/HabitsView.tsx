"use client";

import Link from "next/link";
import { startTransition, useOptimistic, useState } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { EmptyState } from "@/components/EmptyState";
import { HabitForm, HABIT_FORM_ID } from "@/components/HabitForm";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { createHabit, deleteHabit, reorderHabits, setHabitArchived } from "@/server/actions/habits";
import type { HabitSummary } from "@/server/queries";

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function scheduleSummary(habit: Pick<HabitSummary, "schedule" | "weekdays">): string {
  if (habit.schedule === "daily" || habit.weekdays === 127) return "Every day";
  return DAY_NAMES.filter((_, bit) => habit.weekdays & (1 << bit)).join(", ");
}

export function HabitsView({ active, archived }: { active: HabitSummary[]; archived: HabitSummary[] }) {
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<HabitSummary | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [ordered, setOrder] = useOptimistic(active, (state, ids: number[]) =>
    ids.map((id) => state.find((h) => h.id === id)!).filter(Boolean),
  );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function onDragEnd({ active: dragged, over }: DragEndEvent) {
    if (!over || dragged.id === over.id) return;
    const ids = ordered.map((h) => h.id);
    const next = arrayMove(ids, ids.indexOf(Number(dragged.id)), ids.indexOf(Number(over.id)));
    startTransition(async () => {
      setOrder(next);
      const result = await reorderHabits(next);
      if (!result.ok) toast(result.error);
    });
  }

  function unarchive(habit: HabitSummary) {
    startTransition(async () => {
      const result = await setHabitArchived(habit.id, false);
      if (!result.ok) toast(result.error);
    });
  }

  async function confirmDelete() {
    if (!deleting) return;
    const habit = deleting;
    setDeleting(null);
    const result = await deleteHabit(habit.id);
    if (!result.ok) toast(result.error);
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold">Habits</h1>
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="min-h-12 rounded-xl bg-accent-fill px-5 font-semibold text-white"
        >
          New habit
        </button>
      </div>

      {ordered.length === 0 ? (
        <EmptyState message="No habits yet. Create one to get started." />
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={ordered.map((h) => h.id)} strategy={verticalListSortingStrategy}>
            <ul className="rounded-2xl bg-surface">
              {ordered.map((habit) => (
                <SortableHabit key={habit.id} habit={habit} />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}

      {archived.length > 0 && (
        <section aria-labelledby="archived-heading">
          <h2 id="archived-heading">
            <button
              type="button"
              aria-expanded={showArchived}
              onClick={() => setShowArchived(!showArchived)}
              className="flex min-h-12 w-full items-center justify-between text-sm font-semibold uppercase tracking-wide text-label-2"
            >
              Archived ({archived.length})
              <span aria-hidden>{showArchived ? "▾" : "▸"}</span>
            </button>
          </h2>
          {showArchived && (
            <ul className="rounded-2xl bg-surface">
              {archived.map((habit) => (
                <li key={habit.id} className="flex items-center gap-2 border-b border-separator p-3 last:border-b-0">
                  <span aria-hidden className="text-2xl">{habit.emoji}</span>
                  <span className="min-w-0 flex-1 truncate">{habit.name}</span>
                  <button type="button" onClick={() => unarchive(habit)} className="min-h-11 rounded-lg px-3 text-accent-text">
                    Unarchive
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${habit.name}`}
                    onClick={() => setDeleting(habit)}
                    className="min-h-11 rounded-lg px-3 text-danger"
                  >
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <Sheet
        open={creating}
        onClose={() => setCreating(false)}
        title="New habit"
        primaryAction={{ label: "Save", form: HABIT_FORM_ID }}
      >
        <HabitForm
          onSubmit={async (input) => {
            const result = await createHabit(input);
            if (result.ok) setCreating(false);
            return result;
          }}
        />
      </Sheet>

      <ConfirmSheet
        open={deleting !== null}
        title="Delete habit"
        message={deleting ? `Delete ${deleting.name}? This removes all its history.` : ""}
        confirmLabel="Delete habit"
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}

function SortableHabit({ habit }: { habit: HabitSummary }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: habit.id });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`flex items-center border-b border-separator bg-surface first:rounded-t-2xl last:rounded-b-2xl last:border-b-0 ${
        isDragging ? "relative z-10 shadow-lg" : ""
      }`}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        aria-label={`Reorder ${habit.name}`}
        {...attributes}
        {...listeners}
        className="flex size-12 shrink-0 touch-none items-center justify-center text-label-2"
      >
        <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden>
          <circle cx="9" cy="6" r="1.5" /><circle cx="15" cy="6" r="1.5" />
          <circle cx="9" cy="12" r="1.5" /><circle cx="15" cy="12" r="1.5" />
          <circle cx="9" cy="18" r="1.5" /><circle cx="15" cy="18" r="1.5" />
        </svg>
      </button>
      <Link href={`/habits/${habit.id}`} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2 pr-4">
        <span aria-hidden className="text-2xl">{habit.emoji}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{habit.name}</span>
          <span className="block text-sm text-label-2">{scheduleSummary(habit)}</span>
        </span>
        {habit.currentStreak > 0 && (
          <span className="text-sm text-label-2">
            <span aria-hidden>🔥 </span>
            <span className="sr-only">Streak </span>
            {habit.currentStreak}
          </span>
        )}
      </Link>
    </li>
  );
}
