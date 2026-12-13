"use client";

import { ChevronDown, ChevronRight, Flame, Plus } from "lucide-react";
import { startTransition, useOptimistic, useState } from "react";
import { Button } from "@/components/Button";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { EmptyState } from "@/components/EmptyState";
import { HabitForm, HABIT_FORM_ID } from "@/components/HabitForm";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Sheet } from "@/components/Sheet";
import { ReorderToggle, SortableGroup } from "@/components/SortableGroup";
import { PageHeader } from "@/components/PageHeader";
import { useToast } from "@/components/Toast";
import { createHabit, deleteHabit, reorderHabits, setHabitArchived } from "@/server/actions/habits";
import type { HabitSummary } from "@/server/services/habits";

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function scheduleSummary(habit: Pick<HabitSummary, "schedule" | "weekdays">): string {
  if (habit.schedule === "daily" || habit.weekdays === 127) return "Every day";
  return DAY_NAMES.filter((_, bit) => habit.weekdays & (1 << bit)).join(", ");
}

function EmojiBadge({ emoji }: { emoji: string }) {
  return (
    <span aria-hidden className="flex size-10 items-center justify-center rounded-full bg-raised text-xl">
      {emoji}
    </span>
  );
}

export function HabitsView({ active, archived }: { active: HabitSummary[]; archived: HabitSummary[] }) {
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<HabitSummary | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [ordered, setOrder] = useOptimistic(active, (state, ids: number[]) =>
    ids.map((id) => state.find((h) => h.id === id)!).filter(Boolean),
  );

  function reorder(ids: number[]) {
    startTransition(async () => {
      setOrder(ids);
      const result = await reorderHabits(ids);
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  function unarchive(habit: HabitSummary) {
    startTransition(async () => {
      const result = await setHabitArchived(habit.id, false);
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  async function confirmDelete() {
    if (!deleting) return;
    const habit = deleting;
    setDeleting(null);
    const result = await deleteHabit(habit.id);
    if (!result.ok) toast(result.error, { tone: "error" });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Habits"
        actions={
          <>
            {ordered.length > 1 && <ReorderToggle reordering={reordering} onChange={setReordering} />}
            <IconButton label="New habit" onClick={() => setCreating(true)} icon={<Plus aria-hidden strokeWidth={1.75} className="size-5" />} />
          </>
        }
      />

      {ordered.length === 0 ? (
        <EmptyState title="No habits yet">
          <Button variant="quiet" onClick={() => setCreating(true)}>Add a habit</Button>
        </EmptyState>
      ) : (
        <SortableGroup
          items={ordered}
          label="Habits"
          reordering={reordering}
          onReorder={reorder}
          nameOf={(habit) => habit.name}
          renderRow={(habit, reorderControls) => (
            <ListRow
              as="div"
              href={`/habits/${habit.id}`}
              chevron={!reordering}
              leading={<EmojiBadge emoji={habit.emoji} />}
              title={habit.name}
              subtitle={
                <>
                  {scheduleSummary(habit)}
                  {habit.currentStreak > 0 && (
                    <span className="ml-2 inline-flex items-center gap-1 tabular-nums">
                      <Flame aria-hidden strokeWidth={1.75} className="size-4" />
                      {habit.currentStreak}
                    </span>
                  )}
                </>
              }
              trailing={reorderControls}
            />
          )}
        />
      )}

      {archived.length > 0 && (
        <section aria-labelledby="archived-heading" className="space-y-2">
          <ListGroup>
            <li>
              <h2 id="archived-heading">
                <button
                  type="button"
                  aria-expanded={showArchived}
                  onClick={() => setShowArchived(!showArchived)}
                  className="text-body flex min-h-[52px] w-full items-center justify-between px-4"
                >
                  Archived ({archived.length})
                  {showArchived ? (
                    <ChevronDown aria-hidden strokeWidth={1.75} className="size-5 text-ink-3" />
                  ) : (
                    <ChevronRight aria-hidden strokeWidth={1.75} className="size-5 text-ink-3" />
                  )}
                </button>
              </h2>
            </li>
          </ListGroup>
          {showArchived && (
            <ListGroup label="Archived habits">
              {archived.map((habit) => (
                <ListRow
                  key={habit.id}
                  leading={<EmojiBadge emoji={habit.emoji} />}
                  title={habit.name}
                  trailing={
                    <>
                      <Button variant="ghost" onClick={() => unarchive(habit)} className="px-3">
                        Restore
                      </Button>
                      <Button
                        variant="ghost"
                        aria-label={`Delete ${habit.name}`}
                        onClick={() => setDeleting(habit)}
                        className="px-3 text-danger!"
                      >
                        Delete
                      </Button>
                    </>
                  }
                />
              ))}
            </ListGroup>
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
