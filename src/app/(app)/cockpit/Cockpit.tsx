"use client";

import { ChevronRight, Inbox, Moon, Plus } from "lucide-react";
import Link from "next/link";
import { startTransition, useEffect, useOptimistic, useRef, useState, type CSSProperties } from "react";
import { useCapture } from "@/components/Capture";
import { playPress, pressField } from "@/components/shell/press";
import { NewHabitSheet, type HabitDraft } from "@/components/HabitForm";
import { Sheet } from "@/components/Sheet";
import { useReading } from "@/components/Reading";
import { useToast } from "@/components/Toast";
import { useClock, useNow } from "@/components/useClock";
import { useHabitActions } from "@/components/useHabitActions";
import { useOpenKey } from "@/components/useSheetDialog";
import { longDate, shortDate, weekdayName } from "@/lib/dates";
import type { Energy } from "@/lib/energy";
import { streaksAtRisk } from "@/lib/notifications";
import { TOP_MAX, orderTop } from "@/lib/top-three";
import { axisMinutes, yourDay } from "@/lib/your-day";
import { setTopThree } from "@/server/actions/cockpit";
import { setEnergy } from "@/server/actions/energy";
import { completeTask, deleteTask, reopenTask, restoreTask, snoozeTask } from "@/server/actions/tasks";
import type { TodayViewData } from "@/server/queries";
import type { TaskItem } from "@/server/services/tasks";
import type { TopTask } from "@/server/services/top-tasks";
import { EditTaskSheet } from "../tasks/TaskForm";
import { Countdowns } from "./Countdowns";
import { DayStrip } from "./DayStrip";
import { EnergyPicker } from "./EnergyPicker";
import { GoalLine } from "./GoalLine";
import { Habits } from "./Habits";
import { Morning } from "./Morning";
import { NextUp, Quiet } from "./NextUp";
import { SpentToday } from "./SpentToday";
import { Spine, useSpine } from "./Spine";
import { TopPicker } from "./TopPicker";
import { TopThree } from "./TopThree";
import { TradingStrip, useTradingSheets } from "./Trading";
import { WakeCard, WeekPromptCard } from "./Wake";

/** From then on the cockpit offers the wind-down, or earlier if its reminder is. */
const EVENING = "19:00";
const NOON = "12:00";

/** Desktop's rows of named areas with their heights, without those of parts that aren't on the page. */
function grid(rows: ([areas: string, height: "auto" | "1fr"] | false | null)[]): CSSProperties {
  const shown = rows.filter((row) => !!row);
  return { "--areas": shown.map(([areas]) => `"${areas}"`).join(" "), "--rows": shown.map(([, height]) => height).join(" ") } as CSSProperties;
}

/** Today: the Top 3 and the habits big, everything else small. The same page in another order before noon. */
export function Cockpit(props: TodayViewData) {
  const { today, now, dayEndHour, anyHabits, streakAlert, lists, modules, tradingLists, day, top, candidates, moreDue, energy, assignments, classes, nextClass, birthdays, countdowns, allDay, lesson, toSort, wake, wakeClass, wakeDefault, weekPrompt, alarm, health, trading, prop, money, goal, windDown } = props;
  const toast = useToast();
  const { ask } = useReading();
  const capture = useCapture();
  const clock = useClock(now, dayEndHour, today);
  const minute = useNow(now);
  const { spine, glide } = useSpine();
  const topHalo = useRef<HTMLSpanElement>(null);
  const habitsHalo = useRef<HTMLSpanElement>(null);
  const habits = useHabitActions(props.habits, today);
  const tradingSheets = useTradingSheets(trading, tradingLists);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [newHabit, setNewHabit] = useState<{ initial?: HabitDraft } | null>(null);
  const [choosing, setChoosing] = useState(false);
  const chooserKey = useOpenKey(choosing);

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
  function chooseEnergy(next: Energy) {
    pressField();
    startTransition(async () => {
      setLevel(next);
      const result = await setEnergy(next);
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  function toggleTask(task: TopTask, row: Element) {
    pressField();
    if (!task.completed) {
      glide(row, "top");
      playPress(topHalo.current);
    }
    startTransition(async () => {
      setDone({ id: task.id, done: !task.completed });
      if (task.completed) {
        const reopened = await reopenTask(task.id);
        if (!reopened.ok) toast(reopened.error, { tone: "error" });
        return;
      }
      const result = await completeTask(task.id);
      if (!result.ok) return toast(result.error, { tone: "error" });
      if (result.data.nextDate) toast(`Done · next ${shortDate(result.data.nextDate)}`);
      ask(result.data.reading);
    });
  }

  /** A tick that fills the ring: a streak runs up the spine and the ring gives one halo. The Top 3 do the same. */
  function celebrate(row: Element) {
    glide(row, "habits");
    playPress(habitsHalo.current);
  }

  const counted = habits.list.filter((h) => h.dueToday || h.doneToday);
  const done = counted.filter((h) => h.doneToday).length;

  const isLater = (time: string) => axisMinutes(clock.time, dayEndHour) >= axisMinutes(time, dayEndHour);
  const morning = !clock.pastMidnight && clock.time < NOON;
  const evening = !windDown.done && isLater(windDown.time < EVENING && windDown.time >= NOON ? windDown.time : EVENING);
  const hasMorning = morning && (alarm !== null || classes.length > 0 || health?.sleepMinutes != null);

  const doneKeys = new Map<string, boolean>([...habits.list.map((h) => [`habit-${h.id}`, h.doneToday] as const), ...tasks.map((t) => [`task-${t.id}`, t.completed] as const)]);
  const plan = yourDay({
    ...day,
    clock,
    items: day.items.map((item) => ({ ...item, done: doneKeys.get(item.key) ?? item.done })),
  });

  const everyTask: TaskItem[] = [...tasks, ...candidates, ...assignments.map((a) => a.task)];
  const editing = everyTask.find((task) => task.id === editingId) ?? null;

  const { near, others } = countdowns;
  const parts = {
    near: near.length > 0 && <Countdowns key="near" countdowns={near} today={today} now={minute} className="[grid-area:near]" />,
    count: others.length > 0 && <Countdowns key="count" countdowns={others} today={today} now={minute} className="[grid-area:count]" />,
    morning: hasMorning && <Morning key="morning" alarm={alarm} sleepMinutes={health?.sleepMinutes ?? null} classes={classes} />,
    day: (
      <div key="day" className="[grid-area:day]">
        <DayStrip day={plan} clock={clock} dayEndHour={dayEndHour} />
      </div>
    ),
    wind: evening && (
      <Link key="wind" href="/wind-down" className="row pressable flex min-h-16 items-center gap-3.5 rounded-[14px] px-4 [grid-area:wind] desk:rounded-2xl desk:px-5">
        <Moon aria-hidden strokeWidth={1.8} className="size-5 shrink-0 text-accent" />
        <span className="flex-1">
          <span className="block font-medium">Wind down</span>
          <span className="block text-small text-ink-2">Habits, three lines and tomorrow’s Top 3</span>
        </span>
        <ChevronRight aria-hidden strokeWidth={1.8} className="size-4.5 text-ink-3" />
      </Link>
    ),
    top: <TopThree key="top" tasks={ordered} chosen={top.chosen} level={level} today={today} moreDue={moreDue} halo={topHalo} onToggle={toggleTask} onOpen={(task) => setEditingId(task.id)} onEdit={() => setChoosing(true)} />,
    habits: (
      <Habits
        key="habits"
        habits={habits.list}
        rewards={habits.rewards}
        anyHabits={anyHabits}
        done={done}
        due={counted.length}
        health={health}
        atRisk={streakAlert && isLater(streakAlert) ? streaksAtRisk(habits.list) : []}
        dayEndHour={dayEndHour}
        onToggle={(habit, row) => {
          pressField();
          habits.toggle(habit, () => celebrate(row));
        }}
        onLog={(habit, value, row) => {
          pressField();
          habits.log(habit, value, () => celebrate(row));
        }}
        onNew={(initial) => setNewHabit({ initial })}
        halo={habitsHalo}
      />
    ),
    next: (
      <div key="next" className={`flex min-w-0 flex-col gap-5 [grid-area:next] desk:gap-6 ${hasMorning ? "desk:grid desk:grid-cols-2" : ""}`}>
        <NextUp
          today={today}
          clock={clock}
          classes={classes}
          nextClass={nextClass}
          assignments={assignments}
          onOpenTask={setEditingId}
          wake={<WakeCard wake={wake} wakeDefault={wakeDefault} wakeClass={wakeClass} today={today} />}
        />
        <div className="flex min-w-0 flex-col gap-5 empty:hidden desk:gap-6">
          {goal && <GoalLine goal={goal} today={today} />}
          {money.active && <SpentToday spent={money} today={today} />}
          {(trading.active || prop.length > 0 || trading.solana) && <TradingStrip trading={trading} main={trading.active || prop.length > 0} prop={prop} open={day.tradingOpen} onPlan={tradingSheets.onPlan} onOpenPlan={tradingSheets.onOpenPlan} />}
          <Quiet birthdays={birthdays} allDay={allDay} lesson={lesson} />
        </div>
      </div>
    ),
  };

  // Two columns on desktop: the habits run down the right, next to the Top 3 and what's around it.
  const first = near.length > 0 && (["near near", "auto"] as [string, "auto"]);
  const layout = hasMorning
    ? grid([first, weekPrompt && ["prompt prompt", "auto"], ["morning habits", "auto"], ["top habits", "1fr"], others.length > 0 && ["count count", "auto"], ["day day", "auto"], ["next next", "auto"]])
    : grid([first, weekPrompt && ["prompt prompt", "auto"], ["day day", "auto"], evening && ["wind wind", "auto"], ["top habits", "auto"], others.length > 0 && ["count habits", "auto"], ["next habits", "1fr"]]);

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
          <EnergyPicker level={level} onChoose={chooseEnergy} />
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
      <div style={layout} className="cockpit-grid relative flex flex-col gap-5">
        <Spine ref={spine} />
        {parts.near}
        {weekPrompt && <WeekPromptCard prompt={weekPrompt} today={today} />}
        {hasMorning
          ? [parts.morning, parts.top, parts.habits, parts.count, parts.day, parts.next]
          : [parts.day, parts.wind, parts.top, parts.habits, parts.count, parts.next]}
      </div>

      <TopSheet key={chooserKey} open={choosing} onClose={() => setChoosing(false)} today={today} top={top} candidates={candidates} />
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

type TopSheetProps = {
  open: boolean;
  onClose: () => void;
  today: string;
  top: TodayViewData["top"];
  candidates: TaskItem[];
};

/** Picks today's Top 3. */
function TopSheet({ open, onClose, today, top, candidates }: TopSheetProps) {
  const toast = useToast();
  const [value, setValue] = useState(() => top.tasks.map((task) => task.id));
  const [saving, setSaving] = useState(false);
  const doneAlready = top.tasks.filter((task) => task.completed);

  async function save() {
    if (saving) return;
    setSaving(true);
    const result = await setTopThree(today, value);
    setSaving(false);
    if (!result.ok) return toast(result.error, { tone: "error" });
    onClose();
    pressField();
  }

  return (
    <Sheet open={open} onClose={onClose} title="Today’s Top 3" intro={`${value.length} of ${TOP_MAX} picked`} detent="large" primaryAction={{ label: saving ? "Saving…" : "Save", working: saving, onClick: save }}>
      {open && <TopPicker tasks={[...doneAlready, ...candidates]} today={today} value={value} onChange={setValue} />}
    </Sheet>
  );
}
