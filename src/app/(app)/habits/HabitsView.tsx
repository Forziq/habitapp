"use client";

import { Plus } from "lucide-react";
import { startTransition, useOptimistic, useState, type CSSProperties } from "react";
import { Button } from "@/components/Button";
import { Card, StatCard } from "@/components/Card";
import { DeleteHabitSheet } from "@/components/DeleteHabitSheet";
import { EmptyState } from "@/components/EmptyState";
import { Figure, FigureUnit } from "@/components/Figure";
import { NewHabitSheet } from "@/components/HabitForm";
import { HabitName } from "@/components/HabitName";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { Ring } from "@/components/Ring";
import { SegmentedControl } from "@/components/SegmentedControl";
import { SortableGroup } from "@/components/SortableGroup";
import { useToast } from "@/components/Toast";
import { shortDate, weekdayName } from "@/lib/dates";
import { scheduleLabel, targetLabel } from "@/lib/habits";
import { reorderHabits, setHabitArchived } from "@/server/actions/habits";
import type { HabitCard, HabitOverview } from "@/server/services/habit-stats";
import { HabitsTable } from "./HabitsTable";

type Props = Pick<HabitOverview, "thisWeek" | "last30"> & { today: string; active: HabitCard[]; archived: HabitCard[] };

/** "Every day · 8 glasses · 10:00", "Paused until Mon 28 Dec" or "Quit · 3 slips" */
function summary(habit: HabitCard): string {
  if (habit.pausedUntil) return `Paused until ${shortDate(habit.pausedUntil)}`;
  if (habit.type === "quit") return `Quit · ${habit.slips} ${habit.slips === 1 ? "slip" : "slips"}`;
  return [scheduleLabel(habit), targetLabel(habit), habit.reminderTime].filter(Boolean).join(" · ");
}

/** What the figure on the right counts. */
function streakCaption(habit: HabitCard): string {
  if (habit.type === "quit") return habit.currentStreak === 1 ? "day clean" : "days clean";
  return `${habit.streakUnit} streak`;
}

export function HabitsView({ today, active, archived, thisWeek, last30 }: Props) {
  const toast = useToast();
  const [show, setShow] = useState<"active" | "archived">("active");
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<HabitCard | null>(null);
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

  function setArchived(habit: HabitCard, value: boolean) {
    startTransition(async () => {
      const result = await setHabitArchived(habit.id, value);
      if (!result.ok) toast(result.error, { tone: "error" });
      else toast(`${habit.name} ${value ? "archived" : "restored"}`, { action: { label: "Undo", onClick: () => setArchived(habit, !value) } });
    });
  }

  const change = <WeekChange change={thisWeek.change} />;

  return (
    <div className="space-y-4.5 desk:space-y-5">
      <PageHeader
        title="Habits"
        eyebrow={`${active.length} active · ${archived.length} archived`}
        actions={<IconButton label="New habit" onClick={() => setCreating(true)} icon={<Plus aria-hidden strokeWidth={1.75} className="size-5" />} />}
        desktopActions={
          <>
            <SegmentedControl
              name="habits-show-desktop"
              legend="Show"
              hideLegend
              options={[{ value: "active", label: "Active" }, { value: "archived", label: "Archived" }]}
              value={show}
              onChange={setShow}
              className="w-60"
            />
            <Button onClick={() => setCreating(true)}>
              <Plus aria-hidden strokeWidth={1.75} className="size-5" />
              New habit
            </Button>
          </>
        }
      />

      {active.length > 0 && (
        <>
          <Card as="section" aria-label="This week" className="px-4 py-3.5 desk:hidden">
            <div className="flex items-end justify-between gap-3">
              <div>
                <h2 className="text-label text-ink-3">This week</h2>
                <p className="mono mt-1.5 text-[2rem] font-semibold leading-9"><Percent value={thisWeek.percent} /></p>
              </div>
              <p className="text-small text-right text-ink-2">
                {thisWeek.done} of {thisWeek.due} ticks
                <br />
                {change}
              </p>
            </div>
            <WeekBars days={thisWeek.days} today={today} />
          </Card>

          <div className="grid grid-cols-3 gap-3 max-desk:hidden">
            <StatCard label="This week" note={change}><Percent value={thisWeek.percent} /></StatCard>
            <StatCard label="Last 30 days" index={1} note={`${last30.done} of ${last30.due} ticks`}><Percent value={last30.percent} /></StatCard>
          </div>
        </>
      )}

      <SegmentedControl
        name="habits-show"
        legend="Show"
        hideLegend
        options={[{ value: "active", label: `Active · ${active.length}` }, { value: "archived", label: `Archived · ${archived.length}` }]}
        value={show}
        onChange={setShow}
        className="desk:hidden"
      />

      {show === "archived" ? (
        archived.length === 0 ? (
          <EmptyState title="Nothing archived" message="Archived habits keep their history and wait here." />
        ) : (
          <ListGroup label="Archived habits">
            {archived.map((habit) => (
              <ListRow
                key={habit.id}
                title={<span className="font-medium"><HabitName habit={habit} /></span>}
                subtitle={summary(habit)}
                trailing={
                  <>
                    <Button variant="ghost" aria-label={`Restore ${habit.name}`} onClick={() => setArchived(habit, false)}>Restore</Button>
                    <Button variant="ghost" aria-label={`Delete ${habit.name}`} onClick={() => setDeleting(habit)} className="text-danger!">Delete</Button>
                  </>
                }
              />
            ))}
          </ListGroup>
        )
      ) : ordered.length === 0 ? (
        <EmptyState title="No habits yet" message="Start with one small thing.">
          <Button variant="quiet" onClick={() => setCreating(true)}>Add a habit</Button>
        </EmptyState>
      ) : (
        <>
          <div className="desk:hidden">
            <SortableGroup
              items={ordered}
              label="Habits"
              reordering={reordering}
              onReorder={reorder}
              nameOf={(habit) => habit.name}
              renderRow={(habit, reorderControls) => {
                const index = ordered.indexOf(habit);
                return (
                  <ListRow
                    as="div"
                    href={`/habits/${habit.id}`}
                    index={index}
                    chevron={!reordering}
                    leading={
                      <Ring value={habit.last30 ?? 0} target={100} index={index} label={habit.type === "quit" ? "Quit habit, no ticks" : habit.last30 === null ? "Nothing due yet" : `${habit.last30}% over the last 30 days`}>
                        <span className="mono text-[0.6875rem] font-semibold">{habit.last30 ?? "—"}</span>
                      </Ring>
                    }
                    title={<span className="block truncate font-medium"><HabitName habit={habit} /></span>}
                    subtitle={<span className="block truncate">{summary(habit)}</span>}
                    after={
                      !reordering && (
                        <span className="text-right">
                          <span className="mono block text-[0.9375rem] font-semibold">{habit.currentStreak}</span>
                          <span className="text-small block text-ink-3">{streakCaption(habit)}</span>
                        </span>
                      )
                    }
                    trailing={reorderControls}
                  />
                );
              }}
            />
            <div className="flex items-center justify-between gap-3 px-1">
              <p className="text-small py-2 text-ink-3">Ring shows the last 30 days. Press and hold a row to reorder.</p>
              {ordered.length > 1 && (
                <Button variant="ghost" onClick={() => setReordering(!reordering)}>{reordering ? "Done" : "Reorder"}</Button>
              )}
            </div>
          </div>
          <HabitsTable habits={ordered} onReorder={reorder} />
        </>
      )}

      <NewHabitSheet open={creating} onClose={() => setCreating(false)} />
      <DeleteHabitSheet habit={deleting} onClose={() => setDeleting(null)} />
    </div>
  );
}

function Percent({ value }: { value: number | null }) {
  if (value === null) return "—";
  return (
    <>
      <Figure value={value} />
      <FigureUnit>%</FigureUnit>
    </>
  );
}

function WeekChange({ change }: { change: number | null }) {
  if (change === null) return "First week";
  if (change === 0) return "Same as last week";
  return (
    <>
      <span className={`font-semibold ${change > 0 ? "text-accent-text" : "text-ink"}`}>
        <span aria-hidden>{change > 0 ? "↑" : "↓"}</span>
        <span className="sr-only">{change > 0 ? "Up" : "Down"}</span> {Math.abs(change)} {Math.abs(change) === 1 ? "pt" : "pts"}
      </span>{" "}
      on last week
    </>
  );
}

const BAR_HEIGHT = 44;

function WeekBars({ days, today }: { days: HabitOverview["thisWeek"]["days"]; today: string }) {
  const most = Math.max(1, ...days.map((day) => day.due));
  return (
    <ol className="mt-3.5 grid grid-cols-7 items-end gap-2">
      {days.map(({ date, done, due }, index) => (
        <li key={date} className="flex flex-col items-center gap-1">
          <span className="sr-only">
            {weekdayName(date)}: {date > today ? "to come" : `${done} of ${due} done`}
          </span>
          <span
            aria-hidden
            style={{ height: Math.max(3, (done / most) * BAR_HEIGHT), "--i": index * 2 } as CSSProperties}
            className={`bar-y w-full max-w-[22px] origin-bottom rounded-t-[3px] transition-[height] duration-step ease-standard ${done > 0 ? "bg-accent-ring" : "bg-track"}`}
          />
          <span aria-hidden className="text-tick text-ink-3">{weekdayName(date)[0]}</span>
        </li>
      ))}
    </ol>
  );
}
