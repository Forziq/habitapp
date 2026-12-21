"use client";

import { Check, Flame, Minus, Plus, Search } from "lucide-react";
import Link from "next/link";
import { startTransition, useOptimistic, useState, type ReactNode } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card, SectionLabel, StatCard } from "@/components/Card";
import { DayBar } from "@/components/DayBar";
import { WeekLetters, WeekStrip } from "@/components/DaySquare";
import { EmptyState } from "@/components/EmptyState";
import { Figure, FigureUnit } from "@/components/Figure";
import { NewHabitSheet, type HabitDraft } from "@/components/HabitForm";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { QuickAdd } from "@/components/QuickAdd";
import { Ring } from "@/components/Ring";
import { ClassRow, EventRow } from "@/components/ScheduleRow";
import { useSearch } from "@/components/Search";
import { TaskRow } from "@/components/TaskRow";
import { useToast } from "@/components/Toast";
import { useClock } from "@/components/useClock";
import { elapsed, useElapsed } from "@/components/useElapsed";
import { useTaskActions } from "@/components/useTaskActions";
import { dayMonthLong, hoursAndMinutes, longDate, relativeDay, weekdayName } from "@/lib/dates";
import type { DayClock } from "@/lib/day";
import { countStep, dayState, isDone, weekText } from "@/lib/habits";
import { streakRiskSentence, streaksAtRisk } from "@/lib/notifications";
import { ENERGY_LABELS, ENERGY_LEVELS, sortByEnergy, type Energy } from "@/lib/energy";
import { momentOf } from "@/lib/schedule";
import { setEnergy } from "@/server/actions/focus";
import { setHabitLog, startTimer, stopTimer } from "@/server/actions/habits";
import type { EventOnDay } from "@/server/services/calendars";
import type { ClassItem, ClassOnDay } from "@/server/services/classes";
import type { HabitCard } from "@/server/services/habit-stats";
import type { ListItem } from "@/server/services/lists";
import type { FocusState } from "@/server/services/focus";
import type { AssignmentItem, TaskItem } from "@/server/services/tasks";
import type { AlarmItem, WakeDay, WeekPrompt } from "@/server/services/sleep";
import { SegmentedControl } from "@/components/SegmentedControl";
import { FocusCard } from "./FocusCard";
import { MorningCard, WakeCard, WeekPromptCard } from "./SleepCards";
import { TradingStrip } from "./TradingStrip";
import type { TradingLists, TradingToday } from "@/server/services/trading";
import type { ModuleOption } from "./tasks/TaskFields";
import { EditClassSheet } from "./classes/ClassSheet";
import { EditTaskSheet, NewTaskSheet } from "./tasks/TaskForm";

type Props = {
  today: string;
  /** The server's clock, so the first render matches. */
  now: number;
  dayEndHour: number;
  anyHabits: boolean;
  habits: HabitCard[];
  /** Habits done a day so far this week. */
  perDay: number;
  /** When the streak-at-risk banner may show (HH:MM), or null when it's off. */
  streakAlert: string | null;
  overdue: TaskItem[];
  dueToday: TaskItem[];
  classes: ClassOnDay[];
  events: EventOnDay[];
  series: ClassItem[];
  /** There is a timetable or a connected calendar, so an empty day is worth saying. */
  hasSchedule: boolean;
  nextClass: ClassOnDay | null;
  upcoming: number;
  inboxId: number;
  lists: ListItem[];
  /** The energy selector, or null when it hasn't been set today. */
  energy: Energy | null;
  focus: FocusState;
  assignments: AssignmentItem[];
  modules: ModuleOption[];
  /** The next wake-up, for the "Tomorrow 07:00" card. */
  wake: WakeDay;
  wakeDefault: string | null;
  /** This week's wake-up times, asked on the week's first open. */
  weekPrompt: WeekPrompt | null;
  /** The alarm set last night, for the morning view. */
  alarm: AlarmItem | null;
  trading: TradingToday;
  tradingLists: TradingLists;
};

const STARTERS: HabitDraft[] = [
  { name: "Drink water", type: "count", target: 8, unit: "glasses" },
  { name: "Read 20 pages" },
  { name: "Walk 8,000 steps", type: "count", target: 8000, unit: "steps" },
];

const linkClass = "text-small -my-3 flex min-h-11 items-center rounded-control px-1 font-semibold text-accent-text hover:underline";

function withValue(habit: HabitCard, today: string, value: number): HabitCard {
  const doneToday = isDone(habit, value);
  return {
    ...habit,
    todayValue: value,
    doneToday,
    currentStreak: habit.currentStreak + Number(doneToday) - Number(habit.doneToday),
    weekProgress: habit.weekProgress && { ...habit.weekProgress, done: habit.weekProgress.done + Number(doneToday) - Number(habit.doneToday) },
    week: habit.week.map((day) => (day.date === today ? { ...day, value, state: dayState(habit, value, day.scheduled) } : day)),
  };
}

export function TodayView({ today, now, dayEndHour, anyHabits, habits, perDay, streakAlert, overdue, dueToday, classes, events, series, hasSchedule, nextClass, upcoming, inboxId, lists, energy, focus, assignments, modules, wake, wakeDefault, weekPrompt, alarm, trading, tradingLists }: Props) {
  const toast = useToast();
  const openSearch = useSearch();
  const clock = useClock(now, dayEndHour, today);
  const [addingTask, setAddingTask] = useState(false);
  const [newHabit, setNewHabit] = useState<{ initial?: HabitDraft } | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [openClass, setOpenClass] = useState<number | null>(null);
  const actions = useTaskActions();

  const [habitList, setHabitValue] = useOptimistic(habits, (state, change: { id: number; value: number }) =>
    state.map((h) => (h.id === change.id ? withValue(h, today, change.value) : h)),
  );

  function logHabit(habit: HabitCard, value: number) {
    startTransition(async () => {
      setHabitValue({ id: habit.id, value });
      const result = await setHabitLog(habit.id, today, value);
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  /** The ring ticks a habit on or off. For a count that jumps to the target or to 0, so it can be undone. A timed habit's ring starts or stops its timer. */
  function toggleHabit(habit: HabitCard) {
    if (habit.type === "duration") {
      startTransition(async () => {
        if (!habit.timerStartedAt) {
          const started = await startTimer(habit.id);
          if (!started.ok) toast(started.error, { tone: "error" });
          return;
        }
        const stopped = await stopTimer(habit.id);
        if (!stopped.ok) toast(stopped.error, { tone: "error" });
        else toast(stopped.data > 0 ? `Added ${stopped.data} min to ${habit.name}` : "Under a minute, so nothing was added");
      });
      return;
    }
    const before = habit.todayValue;
    logHabit(habit, habit.doneToday ? 0 : habit.type === "count" ? habit.target : 1);
    if (habit.type === "count" && before > 0) {
      toast(`${habit.name} ${habit.doneToday ? "cleared" : "done"}`, { action: { label: "Undo", onClick: () => logHabit(habit, before) } });
    }
  }

  const [level, setLevel] = useOptimistic(energy);
  function chooseEnergy(next: Energy) {
    startTransition(async () => {
      setLevel(next);
      const result = await setEnergy(next);
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  // Tasks that match the energy come first.
  const late = actions.visible(sortByEnergy(overdue, level), (task) => task.dueDate! < today);
  const due = actions.visible(sortByEnergy(dueToday, level), (task) => task.dueDate === today);
  const open = (tasks: TaskItem[]) => tasks.filter((t) => !t.completed).length;
  const tasksLeft = open(late) + open(due);
  const assignmentTasks = assignments.map((a) => a.task);
  const editing = [...overdue, ...dueToday, ...assignmentTasks].find((t) => t.id === editingId) ?? null;

  // Weekly habits that aren't a must today only count once ticked.
  const counted = habitList.filter((h) => h.dueToday || h.doneToday);
  const done = counted.filter((h) => h.doneToday).length;
  const closed = counted.length > 0 && done === counted.length;
  const best = habitList.reduce<HabitCard | null>((top, h) => (h.streakUnit === "day" && h.currentStreak > (top?.currentStreak ?? 0) ? h : top), null);

  // After midnight what's still open comes first.
  const split = clock.pastMidnight && done > 0 && !closed;
  const habitGroups = split
    ? [
        { title: "Still open", habits: habitList.filter((h) => !h.doneToday) },
        { title: "Done", habits: habitList.filter((h) => h.doneToday) },
      ]
    : [{ title: "Habits", habits: habitList }];

  // Before noon the page leads with the night and the day's classes (§3).
  const morning = !clock.pastMidnight && clock.time < "12:00";

  // All-day things first, then by time.
  const schedule = [
    ...classes.map((item) => ({ kind: "class" as const, item, key: `class ${item.classId} ${item.plannedDate}` })),
    ...events.map((item, index) => ({ kind: "event" as const, item, key: `event ${index}` })),
  ].sort((a, b) => (a.item.start ?? "").localeCompare(b.item.start ?? ""));
  // Habits keep the whole left side; the schedule sits above the tasks on the right.
  const leftColumn = hasSchedule ? "desk:col-start-1 desk:row-span-2 desk:row-start-1 desk:self-start" : "";

  const taskRow = (task: TaskItem, index: number) => (
    <TaskRow
      key={task.id}
      task={task}
      today={today}
      layout="due"
      index={index}
      onToggle={() => (task.completed ? actions.reopen(task) : actions.complete(task, index))}
      onOpen={() => setEditingId(task.id)}
      swipe={{ onDelete: () => actions.remove(task), onSnooze: () => actions.snooze(task) }}
    />
  );

  return (
    <div className="space-y-5">
      <PageHeader
        small
        title={longDate(today)}
        eyebrow={weekdayName(today)}
        desktopTitle={dayMonthLong(today)}
        actions={
          <>
            <IconButton label="Search" onClick={openSearch} icon={<Search aria-hidden strokeWidth={1.75} className="size-5" />} />
            <IconButton label="Add task" onClick={() => setAddingTask(true)} icon={<Plus aria-hidden strokeWidth={1.75} className="size-5" />} />
          </>
        }
        desktopActions={
          <>
            <Button variant="quiet" onClick={() => setNewHabit({})}>New habit</Button>
            <Button onClick={() => setAddingTask(true)}>
              <Plus aria-hidden strokeWidth={1.75} className="size-5" />
              Add task
            </Button>
          </>
        }
      />

      {weekPrompt && <WeekPromptCard prompt={weekPrompt} today={today} index={1} />}
      {morning && (alarm || classes.length > 0) && <MorningCard alarm={alarm} classes={classes} index={1} />}

      <SegmentedControl
        name="energy"
        legend="Energy right now"
        options={ENERGY_LEVELS.map((value) => ({ value, label: ENERGY_LABELS[value] }))}
        value={level}
        onChange={chooseEnergy}
        className="desk:max-w-sm"
      />

      {counted.length > 0 && <Hero done={done} total={counted.length} closed={closed} clock={clock} dayEndHour={dayEndHour} />}
      {streakAlert && isLaterThan(clock.time, streakAlert, dayEndHour) && <StreakBanner habits={streaksAtRisk(habitList)} dayEndHour={dayEndHour} />}

      <div className="grid grid-cols-4 gap-3 max-desk:hidden">
        <StatCard label="Habits done" index={0} note={closed ? <DayClosed /> : `${perDay.toFixed(1)} a day this week`}>
          <Figure value={done} />
          <FigureUnit>{`/${counted.length}`}</FigureUnit>
        </StatCard>
        <StatCard label="Longest streak" index={1} note={best ? best.name : "Tick a habit to start one"}>
          <Figure value={best?.currentStreak ?? 0} />
          <FigureUnit className="text-base">{best?.currentStreak === 1 ? " day" : " days"}</FigureUnit>
        </StatCard>
        <StatCard
          label="Tasks left"
          index={2}
          note={open(late) > 0 ? <span className="text-danger">{open(late)} overdue</span> : tasksLeft > 0 ? "Nothing overdue" : "All done for today"}
        >
          <Figure value={tasksLeft} />
        </StatCard>
        <StatCard label="Day ends in" index={3} footer={<DayProgress clock={clock} closed={closed} dayEndHour={dayEndHour} />}>
          {`${Math.floor(clock.minutesLeft / 60)}:${String(clock.minutesLeft % 60).padStart(2, "0")}`}
        </StatCard>
      </div>

      <div className="space-y-5 desk:grid desk:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] desk:grid-rows-[auto_1fr] desk:gap-4 desk:space-y-0">
        {hasSchedule && (
          <Panel title="Schedule" index={4} aside={<Link href="/classes" className={linkClass}>Timetable</Link>} className="desk:col-start-2">
            <div className="space-y-2 desk:-mt-px desk:space-y-0">
              <div className="flex items-center justify-between desk:hidden">
                <SectionLabel>Schedule</SectionLabel>
                <Link href="/classes" className={linkClass}>Timetable</Link>
              </div>
              {classes.length + events.length > 0 ? (
                <ListGroup label="Schedule" look="inset">
                  {schedule.map((entry, index) =>
                    entry.kind === "class" ? (
                      <ClassRow key={entry.key} item={entry.item} index={index} moment={momentOf(entry.item, today, clock)} onClick={() => setOpenClass(entry.item.classId)} />
                    ) : (
                      <EventRow key={entry.key} event={entry.item} index={index} moment={momentOf(entry.item, today, clock)} />
                    ),
                  )}
                </ListGroup>
              ) : (
                <EmptyState inset title="Nothing on today" message={nextClass ? `Next class: ${nextClass.title}, ${relativeDay(nextClass.date, today)} at ${nextClass.start}.` : undefined} />
              )}
            </div>
          </Panel>
        )}
        {anyHabits ? (
          <Panel title="Habits" index={4} aside={habits[0] && <WeekLetters days={habits[0].week} />} className={leftColumn}>
            {habitList.length === 0 ? (
              <EmptyState inset title="No habits for today" message="Nothing is scheduled. Enjoy the day off.">
                <Button variant="quiet" href="/habits">Manage</Button>
              </EmptyState>
            ) : (
              habitGroups.map(({ title, habits: group }) => (
                <section key={title} aria-label={title} className={`space-y-2 desk:space-y-0 ${split ? "" : "desk:-mt-px"}`}>
                  <div className={`flex items-center justify-between desk:px-4 desk:pb-1 desk:pt-3.5 ${split ? "" : "desk:hidden"}`}>
                    <SectionLabel>{title}</SectionLabel>
                    {!split && <Link href="/habits" className={linkClass}>Manage</Link>}
                  </div>
                  <ListGroup label={title} look="inset">
                    {group.map((habit, index) => (
                      <HabitRow key={habit.id} habit={habit} index={index} onToggle={() => toggleHabit(habit)} onLog={(value) => logHabit(habit, value)} />
                    ))}
                  </ListGroup>
                </section>
              ))
            )}
          </Panel>
        ) : (
          <FirstHabit onAdd={(initial) => setNewHabit({ initial })} className={leftColumn} />
        )}

        <Panel title="Tasks" index={5} aside={<Link href="/tasks/upcoming" className={linkClass}>Open Upcoming</Link>} className={hasSchedule ? "desk:col-start-2" : ""}>
          {late.length > 0 && (
            <section aria-label="Overdue" className="space-y-2 desk:space-y-0">
              <div className="desk:px-3 desk:pb-1 desk:pt-2.5">
                <SectionLabel tone="danger" trailing={open(late) > 0 && <Badge tone="danger" figure>{open(late)}</Badge>}>Overdue</SectionLabel>
              </div>
              <ListGroup label="Overdue" look="dense">{late.map(taskRow)}</ListGroup>
            </section>
          )}
          {(due.length > 0 || late.length === 0) && (
            <section aria-label="Due today" className="space-y-2 desk:space-y-0">
              <div className="desk:px-3 desk:pb-1 desk:pt-3.5">
                <SectionLabel>Due today</SectionLabel>
              </div>
              {due.length > 0 ? (
                <ListGroup label="Due today" look="dense">{due.map(taskRow)}</ListGroup>
              ) : (
                <EmptyState inset title="Nothing due today" message={upcoming > 0 ? `Upcoming has ${upcoming} ${upcoming === 1 ? "task" : "tasks"}.` : undefined}>
                  <Button variant="quiet" onClick={() => setAddingTask(true)}>Add a task</Button>
                </EmptyState>
              )}
            </section>
          )}
          <QuickAdd
            look="field"
            today={today}
            lists={lists}
            defaults={{ listId: inboxId, dueDate: today }}
            placeholder="Add a task… “Ring Sam 6pm !high”"
            className="mt-auto border-t border-line px-4 py-3"
          />
        </Panel>
      </div>

      <div className="space-y-5 desk:grid desk:grid-cols-2 desk:items-start desk:gap-4 desk:space-y-0">
        <FocusCard focus={focus} tasks={[...overdue, ...dueToday]} index={6} />
        <WakeCard wake={wake} today={today} wakeDefault={wakeDefault} index={7} />
        {trading.active && <TradingStrip trading={trading} lists={tradingLists} index={7} />}
        {assignments.length > 0 && (
          <Panel title="Assignments" index={7}>
            <div className="space-y-2 desk:space-y-0">
              <div className="desk:hidden">
                <SectionLabel>Assignments</SectionLabel>
              </div>
              <ListGroup label="Assignments" look="inset">
                {assignments.map(({ task, daysLeft }, index) => (
                  <ListRow
                    key={task.id}
                    index={index}
                    onClick={() => setEditingId(task.id)}
                    title={<span className="font-medium">{task.title}</span>}
                    subtitle={assignmentLine(task, daysLeft, today)}
                  />
                ))}
              </ListGroup>
            </div>
          </Panel>
        )}
      </div>

      <NewTaskSheet open={addingTask} onClose={() => setAddingTask(false)} lists={lists} today={today} defaults={{ listId: inboxId, dueDate: today }} modules={modules} />
      <EditTaskSheet
        task={editing}
        onClose={() => setEditingId(null)}
        lists={lists}
        today={today}
        modules={modules}
        onDelete={() => {
          setEditingId(null);
          if (editing) actions.remove(editing);
        }}
        onSnooze={() => {
          setEditingId(null);
          if (editing) actions.snooze(editing);
        }}
      />
      <EditClassSheet one={classes.find((one) => one.classId === openClass) ?? null} series={series} onClose={() => setOpenClass(null)} />
      <NewHabitSheet open={newHabit !== null} initial={newHabit?.initial} onClose={() => setNewHabit(null)} />
    </div>
  );
}

/** "CMPU2007 · due Fri · 4 days" */
function assignmentLine(task: TaskItem, daysLeft: number, today: string): string {
  const day = relativeDay(task.dueDate!, today);
  const when = daysLeft === 0 ? "due today" : `due ${day === "Tomorrow" ? "tomorrow" : day}`;
  const left = daysLeft === 0 ? null : daysLeft === 1 ? "1 day" : `${daysLeft} days`;
  return [task.classModule, when, left].filter(Boolean).join(" · ");
}

/** Groups on the page on phones, one card with a heading on desktop. */
function Panel({ title, aside, index, className = "", children }: { title: string; aside?: ReactNode; index: number; className?: string; children: ReactNode }) {
  return (
    <Card as="section" index={index} aria-label={title} className={`space-y-5 max-desk:animate-none! max-desk:border-0 max-desk:bg-transparent desk:flex desk:flex-col desk:space-y-0 desk:overflow-hidden ${className}`}>
      <div className="flex items-center justify-between border-b border-line px-4 py-3.5 max-desk:hidden">
        <h2 className="text-head">{title}</h2>
        {aside}
      </div>
      {children}
    </Card>
  );
}

function DayClosed() {
  return (
    <Badge tone="accent" className="fade-in">
      <Check aria-hidden strokeWidth={2.5} className="size-3.5" />
      Day closed
    </Badge>
  );
}

function hour(dayEndHour: number): string {
  return `${String(dayEndHour).padStart(2, "0")}:00`;
}

function DayProgress({ clock, closed, dayEndHour }: { clock: DayClock; closed: boolean; dayEndHour: number }) {
  return (
    <DayBar
      fraction={closed ? 1 : clock.fraction}
      tone={closed ? "accent" : "ink"}
      label={closed ? "All habits done" : `Day is ${Math.round(clock.fraction * 100)}% through, ends at ${hour(dayEndHour)}`}
    />
  );
}

/** Phone: the figure that says where the day stands. */
function Hero({ done, total, closed, clock, dayEndHour }: { done: number; total: number; closed: boolean; clock: DayClock; dayEndHour: number }) {
  const ends = hour(dayEndHour);
  const day = weekdayName(clock.day);
  return (
    <Card as="section" index={1} aria-label="Today so far" className={`space-y-3.5 p-4 transition-colors duration-base desk:hidden ${closed ? "border-accent-soft!" : ""}`}>
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-label text-ink-3">Habits done</h2>
          <p className="figure-xl mt-1.5">
            <Figure value={done} />
            <FigureUnit>{`/${total}`}</FigureUnit>
          </p>
        </div>
        <div className="flex flex-col items-end gap-1.5 text-right">
          {closed ? <DayClosed /> : clock.pastMidnight ? <Badge>Still {day}</Badge> : <p className="text-label text-ink-3">Day ends {ends}</p>}
          <p className="mono text-small text-ink-2">{hoursAndMinutes(clock.minutesLeft)} left</p>
        </div>
      </div>
      <DayProgress clock={clock} closed={closed} dayEndHour={dayEndHour} />
      {closed ? (
        <p className="text-small text-ink-2">Everything&apos;s ticked. Tasks still count until {ends}.</p>
      ) : (
        <div aria-hidden className="text-tick flex justify-between text-ink-3">
          <span>{ends}</span>
          <span>now {clock.time}</span>
          <span>{ends}</span>
        </div>
      )}
      {!closed && clock.pastMidnight && (
        <p className="text-small text-ink-2">
          It&apos;s after midnight, but your day ends at {ends}, so ticks still count for {day}.
        </p>
      )}
    </Card>
  );
}

function HabitRow({ habit, index, onToggle, onLog }: { habit: HabitCard; index: number; onToggle: () => void; onLog: (value: number) => void }) {
  const isCount = habit.type === "count";
  const isTimed = habit.type === "duration";
  const running = habit.timerStartedAt !== null;
  const time = useElapsed(habit.timerStartedAt);
  const step = countStep(habit.target);
  const unit = isTimed ? "min" : habit.unit;
  const amount = running
    ? `Timer ${elapsed(time)}${habit.todayValue > 0 ? ` + ${habit.todayValue} min` : ""}`
    : `${habit.todayValue.toLocaleString("en-GB")} / ${habit.target.toLocaleString("en-GB")}${unit ? ` ${unit}` : ""}`;
  const week = habit.weekProgress && weekText(habit.weekProgress, habit.doneToday);
  const details = [(isCount || isTimed) && amount, week, habit.currentStreak > 0 && `${habit.currentStreak}-${habit.streakUnit} streak`].filter(Boolean) as string[];
  const ringLabel = isTimed ? `${running ? "Stop" : "Start"} the timer for ${habit.name}` : `Mark ${habit.name} ${habit.doneToday ? "not done" : "done"}`;
  return (
    <ListRow
      href={`/habits/${habit.id}`}
      chevron={false}
      look="inset"
      index={index}
      className="group/row"
      title={<span className="font-medium desk:block desk:truncate">{habit.name}</span>}
      subtitle={
        details.length > 0 && (
          <span className="flex flex-wrap gap-x-2.5 desk:gap-x-1">
            {details.map((detail, i) => (
              <span key={detail} className="contents">
                {i > 0 && <span aria-hidden className="max-desk:hidden">·</span>}
                <span className={`whitespace-nowrap ${i === 0 && (isCount || isTimed) ? "text-data desk:text-small desk:font-sans desk:tracking-normal" : ""}`}>{detail}</span>
              </span>
            ))}
          </span>
        )
      }
      leading={
        <button
          type="button"
          aria-label={ringLabel}
          aria-pressed={isTimed ? running : habit.doneToday}
          onClick={onToggle}
          className={`block rounded-full ${running ? "animate-pulse motion-reduce:animate-none" : ""}`}
        >
          <Ring
            value={isCount || isTimed ? habit.todayValue : Number(habit.doneToday)}
            target={isCount || isTimed ? habit.target : 1}
            index={index}
            emoji={habit.emoji}
            label={isCount || isTimed ? amount : habit.doneToday ? "Done" : "Not done"}
          />
        </button>
      }
      trailing={
        <>
          {isCount && (
            // With a mouse the buttons wait for the row to be pointed at; the ring and the habit's page do the same job.
            <span className="flex gap-1.5 desk:hover-device:absolute desk:hover-device:right-[154px] desk:hover-device:opacity-0 desk:group-focus-within/row:opacity-100 desk:group-hover/row:opacity-100">
              <IconButton
                label={`Decrease ${habit.name}`}
                disabled={habit.todayValue <= 0}
                onClick={() => onLog(Math.max(0, habit.todayValue - step))}
                icon={<Minus aria-hidden strokeWidth={1.75} className="size-5" />}
              />
              <IconButton
                label={`Increase ${habit.name}`}
                onClick={() => onLog(habit.todayValue + step)}
                icon={<Plus aria-hidden strokeWidth={1.75} className="size-5" />}
              />
            </span>
          )}
          <WeekStrip days={habit.week} className="max-desk:hidden desk:ml-2" />
        </>
      }
    />
  );
}

/** Minutes into the app day, so 01:30 comes after 22:30 when the day ends at 04:00. */
function dayMinutes(time: string, dayEndHour: number): number {
  const [h, m] = time.split(":").map(Number);
  return (h * 60 + m - dayEndHour * 60 + 1440) % 1440;
}

function isLaterThan(time: string, than: string, dayEndHour: number): boolean {
  return dayMinutes(time, dayEndHour) >= dayMinutes(than, dayEndHour);
}

/** Late in the day: habits still open whose streak would end tonight. The push says the same. */
function StreakBanner({ habits, dayEndHour }: { habits: HabitCard[]; dayEndHour: number }) {
  if (habits.length === 0) return null;
  const { lead, rest } = streakRiskSentence(habits, dayEndHour);
  return (
    <Card as="section" index={2} aria-label="Streaks at risk" className="flex items-start gap-3 bg-raised! px-4 py-3.5">
      <Flame aria-hidden strokeWidth={1.75} className="mt-px size-5 shrink-0 text-accent-text" />
      <p className="text-small">
        <b className="font-semibold">{lead}</b>
        {rest}
      </p>
    </Card>
  );
}

/** No habits at all: one clear first step, and three to start from. */
function FirstHabit({ onAdd, className }: { onAdd: (initial?: HabitDraft) => void; className: string }) {
  return (
    <Card as="section" index={1} aria-label="Habits" className={`flex flex-col items-start gap-3 p-5 ${className}`}>
      <svg aria-hidden width={56} height={56} viewBox="0 0 56 56" fill="none" className="text-line-strong">
        <circle cx={28} cy={28} r={22} stroke="currentColor" strokeWidth={4} strokeDasharray="4 7.5" />
      </svg>
      <h2 className="text-title">No habits yet</h2>
      <p className="text-ink-2">Start with one small thing you&apos;ll do every day. You can add more later.</p>
      <Button onClick={() => onAdd()}>Add your first habit</Button>
      <div className="flex flex-wrap gap-x-2">
        {STARTERS.map((starter) => (
          <button key={starter.name} type="button" onClick={() => onAdd(starter)} className="group flex min-h-11 items-center">
            <span className="flex h-8 items-center rounded-badge bg-raised px-2.5 text-xs font-semibold text-ink-2 transition-colors duration-fast group-hover:bg-line">{starter.name}</span>
          </button>
        ))}
      </div>
    </Card>
  );
}
