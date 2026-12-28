"use client";

import { ArrowDownUp, Archive, Plus, Sprout } from "lucide-react";
import { startTransition, useOptimistic, useState, type ReactNode } from "react";
import { Badge } from "@/components/Badge";
import { CountUp } from "@/components/CountUp";
import { Bars } from "@/components/Bars";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { DeleteHabitSheet } from "@/components/DeleteHabitSheet";
import { EmptyState } from "@/components/EmptyState";
import { NewHabitSheet } from "@/components/HabitForm";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Menu } from "@/components/Menu";
import { PageHeader } from "@/components/PageHeader";
import { Ring } from "@/components/Ring";
import { Section } from "@/components/Section";
import { SegmentedControl } from "@/components/SegmentedControl";
import { pressField } from "@/components/shell/press";
import { SortableGroup } from "@/components/SortableGroup";
import { StreakCount } from "@/components/StreakCount";
import { useToast } from "@/components/Toast";
import { useHabitActions } from "@/components/useHabitActions";
import { shortDate, weekdayName } from "@/lib/dates";
import { linkChoices, notNeededToday, scheduleLabel, targetLabel } from "@/lib/habits";
import { reorderHabits, setHabitArchived } from "@/server/actions/habits";
import type { HabitCard, HabitOverview } from "@/server/services/habit-stats";
import { Tick } from "../cockpit/parts";
import { HabitsTable } from "./HabitsTable";

type Props = Pick<HabitOverview, "thisWeek" | "last30"> & { today: string; active: HabitCard[]; archived: HabitCard[] };

const plural = (n: number, thing: string) => `${n} ${n === 1 ? thing : `${thing}s`}`;

/** "Every day · 8 glasses · 6 days": the schedule and the streak. A paused habit has its pause for a schedule. */
function summary(habit: HabitCard, streakBefore?: number): ReactNode {
  if (habit.type === "quit") return habit.pausedUntil ? `Paused until ${shortDate(habit.pausedUntil)}` : `Quit · ${plural(habit.slips, "slip")}`;
  const rule = habit.pausedUntil ? `Paused until ${shortDate(habit.pausedUntil)}` : [scheduleLabel(habit), targetLabel(habit)].filter(Boolean).join(" · ");
  if (notNeededToday(habit) && !habit.pausedUntil) return `${rule} · Not needed today`;
  if (habit.currentStreak === 0) return rule;
  return <>{rule} · <StreakCount value={habit.currentStreak} from={streakBefore} /> {habit.currentStreak === 1 ? habit.streakUnit : `${habit.streakUnit}s`}{habit.streakGroup !== null && ", shared"}</>;
}

/** Today in words, or the tick while there is one to give, paused or not. A new tick stays until its reward has played. */
function TodayState({ habit, rewarded, onTick }: { habit: HabitCard; rewarded: boolean; onTick: () => void }) {
  const tick = <span className="-mr-2.5"><Tick done={habit.doneToday} pop={rewarded} label={`Mark ${habit.name} ${habit.doneToday ? "not done" : "done"}`} onPress={onTick} /></span>;
  if (habit.pausedUntil && !habit.doneToday && habit.todayValue === 0) {
    const tickable = habit.type === "check" && (habit.scheduledToday || habit.weekProgress !== null);
    return tickable ? tick : <Badge tone="dashed">Paused</Badge>;
  }
  if (habit.type === "quit") return <Badge tone="good">{plural(habit.currentStreak, "day")}</Badge>;
  if (habit.skippedToday) return <Badge tone="dashed">Skipped today</Badge>;
  if (habit.doneToday && !rewarded) return <Badge tone="good">Done</Badge>;
  if (habit.type !== "check") return habit.dueToday || habit.todayValue > 0 ? <Badge>{habit.todayValue.toLocaleString("en-GB")} of {habit.target.toLocaleString("en-GB")}</Badge> : null;
  if (!habit.doneToday && habit.weekProgress && habit.weekProgress.done >= habit.weekProgress.target) return <Badge>{habit.weekProgress.done} of {habit.weekProgress.target} this week</Badge>;
  if (!habit.doneToday && !habit.dueToday && !notNeededToday(habit)) return <Badge>Not today</Badge>;
  return tick;
}

/** Habits: this week big, then each with its last 30 days and how today stands. */
export function HabitsView({ today, active, archived, thisWeek, last30 }: Props) {
  const toast = useToast();
  const { list, rewards, toggle } = useHabitActions(active, today);
  const [show, setShow] = useState<"active" | "archived">("active");
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<HabitCard | null>(null);
  const [reordering, setReordering] = useState(false);
  const [order, setOrder] = useOptimistic<number[] | null, number[]>(null, (_, ids) => ids);
  const ordered = order ? order.map((id) => list.find((h) => h.id === id)!).filter(Boolean) : list;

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

  if (reordering) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Reorder" subtitle="This order is used on Today too" back={{ href: "/habits", label: "Habits" }} actions={<Button size="small" onClick={() => setReordering(false)}>Done</Button>} />
        <div className="desk:max-w-160">
          <SortableGroup
            items={ordered}
            label="Habits"
            reordering
            onReorder={reorder}
            nameOf={(habit) => habit.name}
            renderRow={(habit, controls) => <ListRow as="div" leading={<Emoji habit={habit} />} title={habit.name} trailing={controls} />}
          />
        </div>
      </div>
    );
  }

  const add = <Plus aria-hidden strokeWidth={1.8} className="size-5" />;
  const choices = (id: string, className: string) => (
    <SegmentedControl name={id} legend="Show" hideLegend options={[{ value: "active", label: "Active" }, { value: "archived", label: "Archived" }]} value={show} onChange={setShow} className={className} />
  );
  const any = active.length > 0 || archived.length > 0;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Habits"
        back={{ href: "/track", label: "Track" }}
        actions={
          any && (
            <>
              <IconButton label="New habit" onClick={() => setCreating(true)} icon={add} />
              {active.length > 1 && <Menu label="More" items={[{ label: "Reorder", icon: ArrowDownUp, onSelect: () => setReordering(true) }]} />}
            </>
          )
        }
        desktopActions={
          any && (
            <>
              {choices("habits-show-desktop", "w-52")}
              {active.length > 1 && (
                <Button variant="quiet" size="small" onClick={() => setReordering(true)}>
                  <ArrowDownUp aria-hidden strokeWidth={1.8} className="size-4.5" />
                  Reorder
                </Button>
              )}
              <Button size="small" onClick={() => setCreating(true)}>
                {add}
                New habit
              </Button>
            </>
          )
        }
      />

      {active.length > 0 && <Week thisWeek={thisWeek} last30={last30} today={today} />}
      {any && choices("habits-show", "desk:hidden")}

      {show === "archived" ? (
        archived.length === 0 ? (
          <EmptyState icon={Archive} title="Nothing archived" message="Archived habits keep their history and wait here." />
        ) : (
          <ListGroup label="Archived habits">
            {archived.map((habit) => (
              <li key={habit.id} className="flex flex-col gap-3 border-t border-line px-4 py-4 first:border-t-0 desk:flex-row desk:items-center desk:justify-between">
                <div>
                  <p className="font-medium">{habit.name}</p>
                  <p className="text-small mt-0.5 text-ink-2">{summary(habit)} · {plural(habit.loggedDays, "day")} kept</p>
                </div>
                <div className="flex gap-2.5">
                  <Button variant="quiet" size="small" aria-label={`Restore ${habit.name}`} onClick={() => setArchived(habit, false)}>Restore</Button>
                  <Button variant="danger" size="small" aria-label={`Delete ${habit.name}`} onClick={() => setDeleting(habit)}>Delete</Button>
                </div>
              </li>
            ))}
          </ListGroup>
        )
      ) : ordered.length === 0 ? (
        <EmptyState icon={Sprout} ring title="Start with one small thing">
          <Button onClick={() => setCreating(true)}>{add}Add a habit</Button>
        </EmptyState>
      ) : (
        <>
          <Section label="Habits" title="Last 30 days" aside="Ring = share kept" className="desk:hidden">
            <ListGroup label="Habits">
              {ordered.map((habit, index) => (
                <ListRow
                  key={habit.id}
                  tall
                  href={`/habits/${habit.id}`}
                  chevron={false}
                  className={habit.pausedUntil || notNeededToday(habit) ? "[&_a]:text-ink-2" : ""}
                  leading={
                    <Ring
                      part={habit.type === "quit" ? 1 : (habit.last30.percent ?? 0) / 100}
                      index={index / 2}
                      label={habit.type === "quit" ? "Quit habit, no ticks" : habit.last30.percent === null ? "Nothing due yet" : `${habit.last30.percent}% over the last 30 days`}
                      className="size-12"
                      stroke={6}
                    >
                      <Emoji habit={habit} />
                    </Ring>
                  }
                  title={habit.name}
                  subtitle={summary(habit, rewards.get(habit.id))}
                  trailing={
                    <TodayState
                      habit={habit}
                      rewarded={rewards.has(habit.id)}
                      onTick={() => {
                        pressField();
                        toggle(habit);
                      }}
                    />
                  }
                />
              ))}
            </ListGroup>
          </Section>
          <HabitsTable habits={ordered} />
        </>
      )}

      <NewHabitSheet open={creating} linkable={linkChoices(active)} onClose={() => setCreating(false)} />
      <DeleteHabitSheet habit={deleting} onClose={() => setDeleting(null)} />
    </div>
  );
}

/** The habit's emoji, or the first letter of its name. */
export function Emoji({ habit }: { habit: Pick<HabitCard, "name" | "emoji"> }) {
  return habit.emoji ? <span aria-hidden className="text-lg leading-none">{habit.emoji}</span> : <span aria-hidden className="text-sm font-medium text-ink-2">{habit.name[0]}</span>;
}

function Week({ thisWeek, last30, today }: Pick<Props, "thisWeek" | "last30" | "today">) {
  const { percent, done, due, change, days } = thisWeek;
  const figure = percent === null ? "–" : `${percent}%`;
  const trend: ReactNode = change === null ? "First week" : change === 0 ? "Same as last week" : <><span className="mono">{change > 0 ? "+" : "−"}{Math.abs(change)}%</span> on last week</>;
  const bars = (height: number) => (
    <Bars
      height={height}
      className="gap-2 desk:gap-4"
      label={`Ticks a day this week: ${days.map((day) => `${weekdayName(day.date)} ${day.date > today ? "to come" : `${day.done} of ${day.due}`}`).join(", ")}`}
      bars={days.map((day) => ({ key: day.date, value: day.done, tick: weekdayName(day.date)[0], current: day.date === today, labelled: true, title: `${weekdayName(day.date)} · ${day.done} of ${day.due}` }))}
    />
  );
  return (
    <div className="flex gap-6">
      <Card as="section" hero aria-label="This week" className="flex-1 p-5 desk:flex desk:items-center desk:gap-10 desk:p-8">
        <div className="flex items-end justify-between gap-3 desk:block">
          <div>
            <h2 className="eyebrow">This week</h2>
            <p className="figure-xl"><CountUp text={figure} /></p>
          </div>
          <p className="pb-1.5 text-right text-sm desk:hidden">
            <span className="block font-medium">{trend}</span>
            <span className="text-small text-ink-2">{done} of {due} ticks</span>
          </p>
          <p className="text-small whitespace-nowrap text-ink-2 max-desk:hidden">{done} of {due} ticks · {trend}</p>
        </div>
        <div className="mt-3 desk:mt-0 desk:flex-1">
          <span className="block desk:hidden">{bars(72)}</span>
          <span className="hidden desk:block">{bars(96)}</span>
        </div>
      </Card>
      <Card as="section" aria-label="Last 30 days" className="hidden w-72 shrink-0 flex-col items-center justify-center gap-4 p-6 desk:flex">
        <h2 className="eyebrow">Last 30 days</h2>
        <Ring node part={(last30.percent ?? 0) / 100} label={`${last30.done} of ${last30.due} ticks over the last 30 days`} className="size-28">
          <span className="mono text-xl font-medium">{last30.percent === null ? "–" : `${last30.percent}%`}</span>
        </Ring>
      </Card>
    </div>
  );
}
