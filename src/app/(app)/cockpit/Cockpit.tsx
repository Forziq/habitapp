"use client";

import { ChevronRight, Inbox, Moon, Plus } from "lucide-react";
import Link from "next/link";
import { startTransition, useEffect, useOptimistic, useRef, useState, type CSSProperties } from "react";
import { useCapture } from "@/components/Capture";
import { playPress, pressField } from "@/components/cockpit/press";
import { NewHabitSheet, type HabitDraft } from "@/components/HabitForm";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { useClock } from "@/components/useClock";
import { useHabitActions } from "@/components/useHabitActions";
import { instantParts, longDate, shortDate, weekdayName } from "@/lib/dates";
import type { Energy } from "@/lib/energy";
import { isDone } from "@/lib/habits";
import { streaksAtRisk } from "@/lib/notifications";
import { orderTop } from "@/lib/top-three";
import { axisMinutes, yourDay } from "@/lib/your-day";
import { setNowTask, setTopThree } from "@/server/actions/cockpit";
import { setEnergy } from "@/server/actions/focus";
import { completeTask, deleteTask, reopenTask, restoreTask, snoozeTask } from "@/server/actions/tasks";
import type { TodayViewData } from "@/server/queries";
import type { HabitCard } from "@/server/services/habit-stats";
import type { TaskItem } from "@/server/services/tasks";
import type { TopTask } from "@/server/services/top-tasks";
import { EditTaskSheet } from "../tasks/TaskForm";
import { DayStrip } from "./DayStrip";
import { EnergyPicker } from "./EnergyPicker";
import { Habits } from "./Habits";
import { Morning } from "./Morning";
import { NextUp, Quiet } from "./NextUp";
import { NowCard } from "./NowCard";
import { Section } from "./parts";
import { Rings } from "./Rings";
import { Spine, useSpine } from "./Spine";
import { TopPicker } from "./TopPicker";
import { TopThree } from "./TopThree";
import { TradingStrip, useTradingSheets } from "./Trading";
import { WakeCard, WeekPromptCard } from "./Wake";

/** From then on the cockpit offers the wind-down, or earlier if its reminder is. */
const EVENING = "19:00";
const NOON = "12:00";

/** Desktop's rows of named areas, without those of parts that aren't on the page. */
function areas(rows: (string | false | null)[]): string {
  return rows.filter(Boolean).map((row) => `"${row}"`).join(" ");
}

/** Today: one thing big, everything else small. The same page in another order before noon. */
export function Cockpit(props: TodayViewData) {
  const { today, now, dayEndHour, anyHabits, streakAlert, lists, modules, tradingLists, day, top, candidates, moreDue, picked, energy, focus, assignments, classes, nextClass, allDay, toSort, wake, wakeClass, wakeDefault, weekPrompt, alarm, health, trading, windDown } = props;
  const toast = useToast();
  const capture = useCapture();
  const clock = useClock(now, dayEndHour, today);
  const { spine, glide } = useSpine();
  const habitsHalo = useRef<HTMLSpanElement>(null);
  const habits = useHabitActions(props.habits, today);
  const tradingSheets = useTradingSheets(trading, tradingLists);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [newHabit, setNewHabit] = useState<{ initial?: HabitDraft } | null>(null);
  const [choosing, setChoosing] = useState<"top" | "now" | null>(null);

  const [level, setLevel] = useOptimistic(energy);
  const [tasks, setDone] = useOptimistic(top.tasks, (state, change: { id: number; done: boolean }) =>
    state.map((task) => (task.id === change.id ? { ...task, completed: change.done, doneAt: null } : task)),
  );
  const ordered = orderTop(tasks, level);

  // N captures from anywhere on the page, unless something is being typed or a sheet is open.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "n" || event.metaKey || event.ctrlKey || event.altKey) return;
      if ((event.target as HTMLElement).closest("input, textarea, select, [contenteditable]") || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      pressField();
      capture();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [capture]);

  /** Shows a change at once and says so if the server disagrees. */
  async function chooseEnergy(next: Energy) {
    pressField();
    return new Promise<{ ok: boolean; error?: string }>((resolve) => {
      startTransition(async () => {
        setLevel(next);
        const result = await setEnergy(next);
        resolve(result);
      });
    });
  }

  function toggleTask(task: TopTask, row: Element) {
    pressField();
    if (!task.completed) glide(row, "now");
    startTransition(async () => {
      setDone({ id: task.id, done: !task.completed });
      if (task.completed) {
        const reopened = await reopenTask(task.id);
        if (!reopened.ok) toast(reopened.error, { tone: "error" });
        return;
      }
      const result = await completeTask(task.id);
      if (!result.ok) toast(result.error, { tone: "error" });
      else if (result.data.nextDate) toast(`Done · next ${shortDate(result.data.nextDate)}`);
    });
  }

  /** A tick that fills the ring: the field answers, a streak runs up the spine and the ring gives one halo. */
  function celebrate(habit: HabitCard, value: number, row: Element) {
    pressField();
    if (habit.doneToday || !isDone(habit, value)) return;
    glide(row, "rings");
    playPress(habitsHalo.current);
  }

  const counted = habits.list.filter((h) => h.dueToday || h.doneToday);
  const done = counted.filter((h) => h.doneToday).length;

  // The running session's task, else the one Egor picked, else the first open one of the Top 3.
  const everyTask: TaskItem[] = [...tasks, ...candidates, ...assignments.map((a) => a.task), ...(picked ? [picked] : [])];
  const byId = (id: number | null | undefined) => everyTask.find((task) => task.id === id) ?? null;
  const stillOpen = (task: TaskItem | null) => (task && !byId(task.id)?.completed ? byId(task.id) : null);
  const nowTask = focus.running ? byId(focus.running.taskId) : (stillOpen(picked) ?? ordered.find((task) => !task.completed) ?? null);

  const isLater = (time: string) => axisMinutes(clock.time, dayEndHour) >= axisMinutes(time, dayEndHour);
  const morning = !clock.pastMidnight && clock.time < NOON;
  const evening = !windDown.done && isLater(windDown.time < EVENING && windDown.time >= NOON ? windDown.time : EVENING);
  const hasMorning = morning && (alarm !== null || classes.length > 0 || health?.sleepMinutes != null);

  const doneKeys = new Map<string, boolean>([...habits.list.map((h) => [`habit-${h.id}`, h.doneToday] as const), ...tasks.map((t) => [`task-${t.id}`, t.completed] as const)]);
  const running = focus.running;
  const plan = yourDay({
    ...day,
    clock,
    items: day.items.map((item) => ({ ...item, done: doneKeys.get(item.key) ?? item.done, now: item.key === `task-${nowTask?.id}` })),
    focus: running && !running.paused ? { label: running.taskTitle ?? "Focus", start: instantParts(running.startedAt).time, end: instantParts(running.endsAt).time } : null,
  });

  const editing = byId(editingId);
  const strip = (className: string) =>
    trading.active && <TradingStrip trading={trading} open={day.tradingOpen} onPlan={tradingSheets.onPlan} onOpenPlan={tradingSheets.onOpenPlan} className={className} />;

  const parts = {
    morning: hasMorning && <Morning key="morning" alarm={alarm} sleepMinutes={health?.sleepMinutes ?? null} classes={classes} />,
    day: (
      <div key="day" className="[grid-area:day]">
        <DayStrip day={plan} clock={clock} dayEndHour={dayEndHour} />
      </div>
    ),
    wind: evening && (
      <Link key="wind" href="/wind-down" className="row pressable flex min-h-16 items-center gap-3.5 rounded-[14px] px-4 [grid-area:wind] desk:rounded-2xl desk:px-5">
        <Moon aria-hidden strokeWidth={1.8} className="size-5 shrink-0 text-accent-text" />
        <span className="flex-1">
          <span className="block font-medium">Wind down</span>
          <span className="block text-small text-ink-2">Habits, three lines and tomorrow’s Top 3</span>
        </span>
        <ChevronRight aria-hidden strokeWidth={1.8} className="size-4.5 text-ink-3" />
      </Link>
    ),
    now: (
      <NowCard
        key="now"
        task={nowTask}
        allDone={tasks.length > 0 && tasks.every((task) => task.completed)}
        focus={focus}
        onSwitch={() => setChoosing("now")}
        onPickTop={() => setChoosing("top")}
        onLowEnergy={() => chooseEnergy("low")}
      />
    ),
    rings: (
      <div key="rings" data-spine="rings" className="flex min-w-0 flex-col gap-6 [grid-area:rings]">
        <Section label="Today so far">
          <Rings done={done} due={counted.length} focus={focus} habitsHalo={habitsHalo} />
        </Section>
        {strip("max-desk:hidden")}
      </div>
    ),
    top: <TopThree key="top" tasks={ordered} chosen={top.chosen} level={level} today={today} moreDue={moreDue} onToggle={toggleTask} onOpen={(task) => setEditingId(task.id)} onEdit={() => setChoosing("top")} />,
    habits: (
      <Habits
        key="habits"
        habits={habits.list}
        anyHabits={anyHabits}
        done={done}
        due={counted.length}
        health={health}
        atRisk={streakAlert && isLater(streakAlert) ? streaksAtRisk(habits.list) : []}
        dayEndHour={dayEndHour}
        onToggle={(habit, row) => {
          celebrate(habit, habit.type === "duration" ? 0 : habit.target, row);
          habits.toggle(habit);
        }}
        onLog={(habit, value, row) => {
          celebrate(habit, value, row);
          habits.log(habit, value);
        }}
        onNew={(initial) => setNewHabit({ initial })}
        wide={hasMorning}
      />
    ),
    next: (
      <div key="next" className="flex min-w-0 flex-col gap-5 [grid-area:next] desk:gap-6">
        <NextUp
          today={today}
          clock={clock}
          classes={classes}
          nextClass={nextClass}
          assignments={assignments}
          onOpenTask={setEditingId}
          wake={<WakeCard wake={wake} wakeDefault={wakeDefault} wakeClass={wakeClass} today={today} />}
          trading={strip("desk:hidden")}
        />
        <Quiet allDay={allDay} />
      </div>
    ),
  };

  const layout = hasMorning
    ? {
        "--areas": areas([weekPrompt && "prompt prompt", "morning top", "day day", "now now", "rings next", "habits habits"]),
        "--areas-wide": areas([weekPrompt && "prompt prompt prompt", "morning morning top", "day day day", "now now rings", "habits habits next"]),
      }
    : {
        "--areas": areas([weekPrompt && "prompt prompt", "day day", evening && "wind wind", "now now", "rings next", "top habits"]),
        "--areas-wide": areas([weekPrompt && "prompt prompt prompt", "day day day", evening && "wind wind wind", "now now rings", "top habits next"]),
      };

  return (
    <div className="flex flex-col gap-5 desk:max-w-280 desk:gap-6">
      <header className="flex flex-col gap-3 desk:flex-row desk:flex-wrap desk:items-center desk:justify-between desk:gap-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-0.5 desk:gap-1">
            <p className="eyebrow">{clock.pastMidnight ? `Still ${weekdayName(today)}` : "Today"}</p>
            <h1 className="text-[1.375rem] font-semibold leading-7 tracking-[-0.02em] desk:text-[2rem] desk:leading-9.5">{longDate(today)}</h1>
          </div>
          <InboxLink count={toSort} className="h-11 rounded-[22px] px-3.5 desk:hidden" />
        </div>
        <div className="flex flex-col gap-3 desk:flex-row desk:items-center">
          <EnergyPicker
            level={level}
            onChoose={async (next) => {
              const result = await chooseEnergy(next);
              if (!result.ok) toast(result.error ?? "That didn’t work.", { tone: "error" });
            }}
          />
          <InboxLink count={toSort} className="h-13 rounded-2xl px-4 max-desk:hidden" />
          <button
            type="button"
            onClick={() => {
              pressField();
              capture();
            }}
            className="hidden h-13 items-center gap-2 rounded-2xl bg-accent pl-4 pr-5 text-[0.9375rem] font-semibold text-on-accent shadow-[0_12px_28px_-14px_var(--accent)] transition-[background-color,scale] duration-fast hover:bg-accent-hover active:scale-[0.97] desk:flex"
          >
            <Plus aria-hidden strokeWidth={2.4} className="size-5" />
            Capture
            <kbd aria-hidden className="small-mono">N</kbd>
          </button>
        </div>
        {clock.pastMidnight && (
          <p className="text-sm text-ink-2 desk:w-full">
            Your day ends at {String(dayEndHour).padStart(2, "0")}:00, so ticks still count for {weekdayName(today)}.
          </p>
        )}
      </header>

      {/* One column with the spine on the phone, a grid of areas on desktop (lifeos.css). */}
      <div style={layout as CSSProperties} className="cockpit-grid relative flex flex-col gap-5">
        <Spine ref={spine} />
        {weekPrompt && <WeekPromptCard prompt={weekPrompt} today={today} />}
        {hasMorning
          ? [parts.morning, parts.top, parts.day, parts.now, parts.rings, parts.habits, parts.next]
          : [parts.day, parts.wind, parts.now, parts.rings, parts.top, parts.habits, parts.next]}
      </div>

      <ChooseSheet key={choosing ?? "closed"} choosing={choosing} onClose={() => setChoosing(null)} today={today} top={top} candidates={candidates} current={nowTask?.id ?? null} />
      <EditTaskSheet
        task={editing}
        onClose={() => setEditingId(null)}
        lists={lists}
        today={today}
        modules={modules}
        onDelete={() => {
          setEditingId(null);
          if (editing) void remove(editing);
        }}
        onSnooze={
          editing?.completed
            ? undefined
            : () => {
                setEditingId(null);
                if (editing) startTransition(async () => report(await snoozeTask(editing.id), "Moved to tomorrow"));
              }
        }
      />
      {tradingSheets.sheets}
      <NewHabitSheet open={newHabit !== null} initial={newHabit?.initial} onClose={() => setNewHabit(null)} />
    </div>
  );

  function report(result: { ok: boolean; error?: string }, message: string) {
    if (result.ok) toast(message);
    else toast(result.error ?? "That didn’t work.", { tone: "error" });
  }

  async function remove(task: TaskItem) {
    const result = await deleteTask(task.id);
    if (!result.ok) return report(result, "");
    toast("Task deleted", { action: { label: "Undo", onClick: async () => report(await restoreTask(task.id), "Task restored") } });
  }
}

function InboxLink({ count, className }: { count: number; className: string }) {
  return (
    <Link href="/inbox" className={`glass pressable flex shrink-0 items-center gap-2 ${className}`}>
      <Inbox aria-hidden strokeWidth={1.8} className="size-4.5" />
      <span className="text-sm text-ink-2">
        <span className="sr-only">Inbox, </span>
        <span className="mono font-medium text-ink">{count}</span>
        {/* On the narrowest phones the date needs the room. */}
        <span className="max-[399px]:sr-only"> to sort</span>
      </span>
    </Link>
  );
}

type ChooseProps = {
  choosing: "top" | "now" | null;
  onClose: () => void;
  today: string;
  top: TodayViewData["top"];
  candidates: TaskItem[];
  current: number | null;
};

/** Picks today's Top 3, or the one task for the Now card. */
function ChooseSheet({ choosing, onClose, today, top, candidates, current }: ChooseProps) {
  const toast = useToast();
  const [value, setValue] = useState(() => top.tasks.map((task) => task.id));
  const [saving, setSaving] = useState(false);
  const doneAlready = top.tasks.filter((task) => task.completed);

  async function save(action: () => ReturnType<typeof setNowTask>) {
    if (saving) return;
    setSaving(true);
    const result = await action();
    setSaving(false);
    if (!result.ok) return toast(result.error, { tone: "error" });
    onClose();
    pressField();
  }

  return (
    <Sheet
      open={choosing !== null}
      onClose={onClose}
      title={choosing === "now" ? "What now?" : "Today’s Top 3"}
      detent="large"
      primaryAction={choosing === "top" ? { label: "Save", disabled: saving, onClick: () => save(() => setTopThree(today, value)) } : undefined}
    >
      {choosing === "top" && <TopPicker tasks={[...doneAlready, ...candidates]} today={today} value={value} onChange={setValue} />}
      {choosing === "now" && (
        <ul aria-label="Tasks to pick from" className="overflow-hidden rounded-card border border-line">
          {candidates.length === 0 && <li className="p-4 text-ink-2">No open tasks left.</li>}
          {candidates.map((task) => (
            <li key={task.id} className="border-t border-line first:border-t-0">
              <button
                type="button"
                aria-current={task.id === current ? "true" : undefined}
                disabled={saving}
                onClick={() => save(() => setNowTask(task.id))}
                className={`flex min-h-14 w-full items-center gap-3 px-3.5 py-2 text-left -outline-offset-2 ${task.id === current ? "bg-accent-soft" : "hover:bg-raised"}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 break-words">{task.title}</span>
                  <span className="text-small block text-ink-2">{task.listName}</span>
                </span>
                {task.id === current && <span className="text-small shrink-0 font-medium text-accent-text">On the card</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}
