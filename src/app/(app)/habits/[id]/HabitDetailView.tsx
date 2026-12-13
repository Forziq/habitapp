"use client";

import { Pencil } from "lucide-react";
import { useRouter } from "next/navigation";
import { startTransition, useOptimistic, useState } from "react";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { HabitForm, HABIT_FORM_ID } from "@/components/HabitForm";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Sheet } from "@/components/Sheet";
import { PageHeader } from "@/components/PageHeader";
import { useToast } from "@/components/Toast";
import type { GridCell } from "@/lib/habits";
import { deleteHabit, setHabitArchived, setHabitLog, updateHabit } from "@/server/actions/habits";
import type { HabitSummary } from "@/server/services/habits";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function longDate(date: string): string {
  return new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

function monthName(date: string): string {
  return new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
}

/** The month to label above a week: the first week, and any week containing the 1st. */
function monthLabel(week: GridCell[], index: number): string | null {
  const first = week.find((cell) => cell.date.endsWith("-01"));
  if (first) return monthName(first.date);
  return index === 0 ? monthName(week[0].date) : null;
}

export function HabitDetailView({ today, habit, grid }: { today: string; habit: HabitSummary; grid: GridCell[][] }) {
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const isCount = habit.type === "count";
  const goal = isCount ? habit.target : 1;

  const [cells, setCellValue] = useOptimistic(grid, (state, change: { date: string; value: number }) =>
    state.map((week) =>
      week.map((c) => (c.date === change.date ? { ...c, value: change.value, done: change.value >= goal } : c)),
    ),
  );

  function cellLabel(cell: GridCell): string {
    if (!cell.scheduled) return `${longDate(cell.date)}, not scheduled`;
    const state = cell.done
      ? "done"
      : isCount && cell.value > 0
        ? `${cell.value} of ${goal}${habit.unit ? ` ${habit.unit}` : ""}`
        : "not done";
    return `${longDate(cell.date)}, ${state}`;
  }

  function toggle(cell: GridCell) {
    const value = cell.done ? 0 : goal;
    startTransition(async () => {
      setCellValue({ date: cell.date, value });
      const result = await setHabitLog(habit.id, cell.date, value);
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  function archive() {
    startTransition(async () => {
      const result = await setHabitArchived(habit.id, !habit.archived);
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  async function confirmDelete() {
    setDeleting(false);
    const result = await deleteHabit(habit.id);
    if (result.ok) router.push("/habits");
    else toast(result.error, { tone: "error" });
  }

  const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${habit.emoji ? `${habit.emoji} ` : ""}${habit.name}`}
        back={{ href: "/habits", label: "Habits" }}
        actions={
          <IconButton label="Edit" onClick={() => setEditing(true)} icon={<Pencil aria-hidden strokeWidth={1.75} className="size-5" />} />
        }
      />

      <dl className="grid grid-cols-2 gap-3">
        <div className="rounded-card border border-line bg-surface p-4">
          <dt className="text-small text-ink-2">Current streak</dt>
          <dd className="text-title tabular-nums">{days(habit.currentStreak)}</dd>
        </div>
        <div className="rounded-card border border-line bg-surface p-4">
          <dt className="text-small text-ink-2">Best streak</dt>
          <dd className="text-title tabular-nums">{days(habit.bestStreak)}</dd>
        </div>
      </dl>

      <section aria-labelledby="history-heading" className="space-y-2">
        <h2 id="history-heading" className="text-small px-4 font-semibold text-ink-2">
          Last 12 weeks
        </h2>
        <div className="rounded-card border border-line bg-surface px-2 py-3">
          <div aria-hidden className="text-small grid grid-cols-7 text-center text-ink-2">
            {WEEKDAYS.map((day) => (
              <span key={day}>{day}</span>
            ))}
          </div>
          {cells.map((week, index) => {
            const month = monthLabel(week, index);
            return (
              <div key={week[0].date}>
                {month && <p className="text-small mt-3 px-2 font-semibold text-ink-2">{month}</p>}
                <div className="mt-1 grid grid-cols-7">
                  {week.map((cell) => (
                    <DayCell
                      key={cell.date}
                      cell={cell}
                      today={today}
                      isCount={isCount}
                      goal={goal}
                      label={cellLabel(cell)}
                      onToggle={() => toggle(cell)}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <ListGroup>
        <ListRow onClick={archive} title={<span className="text-accent-text">{habit.archived ? "Restore habit" : "Archive habit"}</span>} />
        <ListRow onClick={() => setDeleting(true)} title={<span className="text-danger">Delete habit</span>} />
      </ListGroup>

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

function DayCell({
  cell,
  today,
  isCount,
  goal,
  label,
  onToggle,
}: {
  cell: GridCell;
  today: string;
  isCount: boolean;
  goal: number;
  label: string;
  onToggle: () => void;
}) {
  const number = Number(cell.date.slice(8));
  const slot = "mx-auto flex size-11 items-center justify-center rounded-full tabular-nums";
  if (cell.isFuture) return <span aria-hidden className={slot} />;
  if (!cell.scheduled) {
    return (
      <span role="img" aria-label={label} className={`${slot} text-ink-3`}>
        {number}
      </span>
    );
  }
  const partial = isCount && !cell.done && cell.value > 0;
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={cell.done}
      onClick={onToggle}
      className={`${slot} text-body relative text-ink ${cell.done ? "bg-accent text-on-accent" : ""} ${
        cell.date === today ? "outline-2 outline-accent" : ""
      }`}
    >
      {partial && (
        <span aria-hidden className="absolute inset-0">
          <PartialRing value={cell.value} target={goal} />
        </span>
      )}
      <span className="relative">{number}</span>
    </button>
  );
}

/** Thin accent ring showing progress towards a count goal. */
function PartialRing({ value, target }: { value: number; target: number }) {
  const size = 44;
  const stroke = 2.5;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const fraction = target > 0 ? Math.min(value / target, 1) : 0;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="var(--accent)"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - fraction)}
      />
    </svg>
  );
}
