"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useOptimistic, useState } from "react";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { HabitForm, HABIT_FORM_ID } from "@/components/HabitForm";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import type { GridCell } from "@/lib/habits";
import { deleteHabit, setHabitArchived, setHabitLog, updateHabit } from "@/server/actions/habits";
import type { HabitSummary } from "@/server/queries";

const ROW_LABELS = ["M", "", "W", "", "F", "", ""];

function cellLabel(cell: GridCell): string {
  const date = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${cell.date}T00:00:00Z`));
  return `${date}, ${cell.done ? "done" : "not done"}`;
}

export function HabitDetailView({ today, habit, grid }: { today: string; habit: HabitSummary; grid: GridCell[][] }) {
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const goal = habit.type === "count" ? habit.target : 1;

  const [cells, setCellValue] = useOptimistic(grid, (state, change: { date: string; value: number }) =>
    state.map((week) =>
      week.map((c) => (c.date === change.date ? { ...c, value: change.value, done: change.value >= goal } : c)),
    ),
  );

  function toggle(cell: GridCell) {
    const value = cell.done ? 0 : goal;
    startTransition(async () => {
      setCellValue({ date: cell.date, value });
      const result = await setHabitLog(habit.id, cell.date, value);
      if (!result.ok) toast(result.error);
    });
  }

  function archive() {
    startTransition(async () => {
      const result = await setHabitArchived(habit.id, !habit.archived);
      if (!result.ok) toast(result.error);
    });
  }

  async function confirmDelete() {
    setDeleting(false);
    const result = await deleteHabit(habit.id);
    if (result.ok) router.push("/habits");
    else toast(result.error);
  }

  const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

  return (
    <div className="space-y-6">
      <Link href="/habits" className="inline-flex min-h-11 items-center text-accent-text">
        ‹ Habits
      </Link>

      <div className="flex items-center gap-3">
        <span aria-hidden className="text-4xl">{habit.emoji}</span>
        <h1 className="text-3xl font-bold">{habit.name}</h1>
      </div>

      <dl className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl bg-surface p-4">
          <dt className="text-sm text-label-2">Current streak</dt>
          <dd className="text-xl font-semibold">{days(habit.currentStreak)}</dd>
        </div>
        <div className="rounded-2xl bg-surface p-4">
          <dt className="text-sm text-label-2">Best streak</dt>
          <dd className="text-xl font-semibold">{days(habit.bestStreak)}</dd>
        </div>
      </dl>

      <section aria-labelledby="history-heading" className="rounded-2xl bg-surface p-4">
        <h2 id="history-heading" className="mb-3 text-sm font-semibold uppercase tracking-wide text-label-2">
          Last 12 weeks
        </h2>
        <div className="flex gap-1">
          <div className="flex flex-col gap-1 text-xs text-label-2" aria-hidden>
            {ROW_LABELS.map((label, i) => (
              <span key={i} className="flex aspect-square w-4 items-center">{label}</span>
            ))}
          </div>
          {cells.map((week) => (
            <div key={week[0].date} className="flex min-w-0 flex-1 flex-col gap-1">
              {week.map((cell) => (
                <button
                  key={cell.date}
                  type="button"
                  disabled={cell.isFuture}
                  aria-label={cellLabel(cell)}
                  aria-pressed={cell.done}
                  onClick={() => toggle(cell)}
                  className={`aspect-square w-full rounded-md ${
                    cell.done ? "bg-accent" : "bg-separator"
                  } ${cell.isFuture ? "opacity-20" : !cell.scheduled ? "opacity-50" : ""} ${
                    cell.date === today ? "outline-2 outline-offset-1 outline-label" : ""
                  }`}
                />
              ))}
            </div>
          ))}
        </div>
      </section>

      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={() => setEditing(true)} className="min-h-12 flex-1 rounded-xl bg-surface px-5 font-medium">
          Edit
        </button>
        <button type="button" onClick={archive} className="min-h-12 flex-1 rounded-xl bg-surface px-5 font-medium">
          {habit.archived ? "Unarchive" : "Archive"}
        </button>
        <button type="button" onClick={() => setDeleting(true)} className="min-h-12 flex-1 rounded-xl bg-surface px-5 font-medium text-danger">
          Delete
        </button>
      </div>

      <Sheet
        open={editing}
        onClose={() => setEditing(false)}
        title="Edit habit"
        primaryAction={{ label: "Save", form: HABIT_FORM_ID }}
      >
        <HabitForm
          initial={{
            name: habit.name,
            emoji: habit.emoji,
            type: habit.type,
            target: habit.target,
            unit: habit.unit,
            schedule: habit.schedule,
            weekdays: habit.weekdays,
            reminderTime: habit.reminderTime,
          }}
          onSubmit={async (input) => {
            const result = await updateHabit(habit.id, input);
            if (result.ok) setEditing(false);
            return result;
          }}
        />
      </Sheet>

      <ConfirmSheet
        open={deleting}
        title="Delete habit"
        message={`Delete ${habit.name}? This removes all its history.`}
        confirmLabel="Delete habit"
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(false)}
      />
    </div>
  );
}
