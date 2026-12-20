"use client";

import { Minus, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { startTransition, useOptimistic, useState, type CSSProperties, type ReactNode } from "react";
import { Button } from "@/components/Button";
import { Card, SectionLabel, StatCard } from "@/components/Card";
import { DayBar } from "@/components/DayBar";
import { DaySquare } from "@/components/DaySquare";
import { DeleteHabitSheet } from "@/components/DeleteHabitSheet";
import { Figure, FigureUnit } from "@/components/Figure";
import { EditHabitSheet } from "@/components/HabitForm";
import { IconButton } from "@/components/IconButton";
import { Menu } from "@/components/Menu";
import { PageHeader } from "@/components/PageHeader";
import { useToast } from "@/components/Toast";
import { dayMonth, longDate, weekdayName } from "@/lib/dates";
import { healthGoal } from "@/lib/health";
import { countStep, dayState, isDone, scheduleLabel, singular, targetLabel, TYPE_NAMES, type DayState, type HabitDay } from "@/lib/habits";
import { pauseHabit, setCheckinNote, setHabitArchived, setHabitLog, skipDay } from "@/server/actions/habits";
import type { ActionResult } from "@/server/actions/result";
import type { HabitHistory } from "@/server/services/habit-stats";
import type { HabitSummary } from "@/server/services/habits";
import { Legend, dayTooltip } from "../HabitsTable";
import { HabitChart } from "./HabitChart";
import { NoteCard, PauseSheet, PausedCard, TimerCard } from "./HabitPanels";
import { PastDaySheet, type DayChange } from "./PastDaySheet";
import { QuitDetailView } from "./QuitDetailView";

const PHONE_WEEKS = 6;

type Props = { today: string } & HabitHistory;

type State = Pick<HabitHistory, "habit" | "days" | "weeks">;

function applyLog({ habit, days, weeks }: State, { date, value, today }: { date: string; value: number; today: string }): State {
  const change = (day: HabitDay): HabitDay => (day.date === date ? { ...day, value, state: dayState(habit, value, day.scheduled) } : day);
  const next = { habit, days: days.map(change), weeks: weeks.map((week) => week.map(change)) };
  if (date !== today) return next;
  const doneToday = isDone(habit, value);
  return {
    ...next,
    habit: { ...habit, todayValue: value, doneToday, currentStreak: habit.currentStreak + Number(doneToday) - Number(habit.doneToday) },
  };
}

export function HabitDetailView(props: Props) {
  return props.habit.type === "quit" ? <QuitDetailView {...props} /> : <TrackedHabitView {...props} />;
}

function TrackedHabitView({ today, since, last30, average, timesDone, loggedDays, ...server }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [{ habit, days, weeks }, apply] = useOptimistic({ habit: server.habit, days: server.days, weeks: server.weeks }, applyLog);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [fixing, setFixing] = useState<string | null>(null);
  const [pausing, setPausing] = useState(false);

  const isCount = habit.type === "count" || habit.type === "duration";
  const target = targetLabel(habit);

  function log(date: string, value: number) {
    startTransition(async () => {
      apply({ date, value, today });
      const result = await setHabitLog(habit.id, date, value);
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  function act(action: () => Promise<{ ok: boolean; error?: string }>, done?: string) {
    startTransition(async () => {
      const result = await action();
      if (!result.ok) toast(result.error!, { tone: "error" });
      else if (done) toast(done);
    });
  }

  const skipToday = (skipped: boolean) =>
    act(() => skipDay(habit.id, today, skipped), skipped ? `${habit.name} skipped today` : "Skip taken back");
  const resume = () => act(() => pauseHabit(habit.id, null), `${habit.name} resumed`);

  /** A past day from the sheet: skip or value, then the note if it changed. */
  function changeDay({ date, value, skipped, note }: DayChange) {
    const before = all.find((day) => day.date === date);
    const wasSkipped = before?.state === "skipped";
    startTransition(async () => {
      if (!skipped) apply({ date, value, today });
      // A value also takes back a skip.
      const result: ActionResult = !skipped ? await setHabitLog(habit.id, date, value) : wasSkipped ? { ok: true } : await skipDay(habit.id, date, true);
      const noted = result.ok && note !== (before?.note ?? "") ? await setCheckinNote(habit.id, date, note) : result;
      if (!noted.ok) toast(noted.error, { tone: "error" });
    });
  }

  function setArchived(archived: boolean) {
    startTransition(async () => {
      const result = await setHabitArchived(habit.id, archived);
      if (!result.ok) toast(result.error, { tone: "error" });
      else toast(`${habit.name} ${archived ? "archived" : "restored"}`, { action: { label: "Undo", onClick: () => setArchived(!archived) } });
    });
  }

  const kind = isCount ? `${TYPE_NAMES[habit.type]} · ${target} a day` : "Tick once";
  const reminder = habit.reminderTime && ` · reminder ${habit.reminderTime}`;
  const archiveLabel = habit.archived ? "Restore" : "Archive";
  const all = weeks.flat();
  const total = (state: DayState) => all.filter((day) => day.state === state && (state !== "missed" || day.date < today)).length;
  const canSkip = !habit.archived && !habit.pausedUntil && !habit.doneToday && (habit.skippedToday || habit.skipsLeft > 0);
  const skipLabel = habit.skippedToday ? "Undo skip" : "Skip today";
  const pauseLabel = habit.pausedUntil ? "Resume" : "Pause";
  const onPause = () => (habit.pausedUntil ? resume() : setPausing(true));
  const present = (state: DayState) => all.some((day) => day.state === state);

  return (
    <div className="space-y-4 desk:space-y-4.5">
      <PageHeader
        title={habit.name}
        emoji={habit.emoji}
        back={{ href: "/habits", label: "Habits" }}
        subtitle={
          <>
            {habit.archived && "Archived · "}
            {kind}
            <span className={habit.schedule === "daily" ? "max-desk:hidden" : ""}> · {habit.schedule === "daily" ? "every day" : scheduleLabel(habit).toLowerCase()}</span>
            {reminder}
            {habit.healthMetric && " · Apple Health"}
            <span className="max-desk:hidden"> · since {dayMonth(since)}</span>
          </>
        }
        actions={
          <>
            <Button variant="quiet" onClick={() => setEditing(true)}>Edit</Button>
            <Menu
              label="More actions"
              items={[
                ...(canSkip ? [{ label: skipLabel, onSelect: () => skipToday(!habit.skippedToday) }] : []),
                ...(habit.archived ? [] : [{ label: pauseLabel, onSelect: onPause }]),
                { label: archiveLabel, onSelect: () => setArchived(!habit.archived) },
                { label: "Change a past day", onSelect: () => setFixing(today) },
                { label: "Delete", tone: "danger", onSelect: () => setDeleting(true) },
              ]}
            />
          </>
        }
        desktopActions={
          <>
            {canSkip && <Button variant="quiet" onClick={() => skipToday(!habit.skippedToday)}>{skipLabel}</Button>}
            {!habit.archived && <Button variant="quiet" onClick={onPause}>{pauseLabel}</Button>}
            <Button variant="quiet" onClick={() => setEditing(true)}>Edit</Button>
            <Button variant="quiet" onClick={() => setArchived(!habit.archived)}>{archiveLabel}</Button>
            <Button variant="danger" onClick={() => setDeleting(true)}>Delete</Button>
          </>
        }
      />

      <PausedCard habit={habit} onResume={resume} />

      <div className="space-y-4 desk:grid desk:grid-cols-[minmax(0,1fr)_300px] desk:grid-rows-[auto_auto_1fr] desk:gap-4 desk:space-y-0">
        <Card className="grid grid-cols-3 divide-x divide-line desk:hidden">
          <SmallStat label={habit.streakUnit === "week" ? "Weeks" : "Streak"}><Figure value={habit.currentStreak} /></SmallStat>
          <SmallStat label="Best"><Figure value={habit.bestStreak} /></SmallStat>
          <SmallStat label="30 days"><Percent value={last30.percent} /></SmallStat>
        </Card>
        <div className="grid grid-cols-4 gap-3 max-desk:hidden">
          <StatCard size="md" label={habit.streakUnit === "week" ? "Streak in weeks" : "Streak"}><Figure value={habit.currentStreak} /></StatCard>
          <StatCard size="md" index={1} label="Best streak"><Figure value={habit.bestStreak} /></StatCard>
          <StatCard size="md" index={2} label="Last 30 days"><Percent value={last30.percent} /></StatCard>
          <StatCard size="md" index={3} label={isCount && habit.schedule !== "weekly" ? (habit.type === "duration" ? "Minutes a day" : "Daily average") : "Times done"}>
            {isCount && habit.schedule !== "weekly" ? (average === null ? "—" : average.toLocaleString("en-GB", { maximumFractionDigits: average < 100 ? 1 : 0 })) : <Figure value={timesDone} />}
          </StatCard>
        </div>

        <aside className="space-y-4 desk:col-start-2 desk:row-span-3 desk:row-start-1">
          {habit.skippedToday ? (
            <Card index={1} as="section" aria-label="Today" className="flex items-center gap-3 px-4 py-3.5 desk:block desk:p-4">
              <div className="flex-1">
                <h2 className="text-label text-ink-3">Today</h2>
                <p className="text-title mt-1 desk:mt-2">Skipped</p>
                <p className="text-small mt-0.5 text-ink-2">{habit.currentStreak > 0 ? `It won’t break your ${habit.currentStreak}-${habit.streakUnit} streak.` : "Neither done nor missed."}</p>
              </div>
              <Button variant="quiet" onClick={() => skipToday(false)} className="desk:mt-3.5 desk:w-full">Undo skip</Button>
            </Card>
          ) : habit.type === "duration" ? (
            <TimerCard habit={habit} onLog={(value) => log(today, value)} />
          ) : (
            <TodayCard habit={habit} onLog={(value) => log(today, value)} />
          )}
          <NoteCard key={habit.noteToday} habit={habit} today={today} index={2} />
          <Card index={3} as="section" aria-labelledby="details-heading" className="max-desk:hidden">
            <h2 id="details-heading" className="text-head px-4 py-3">Details</h2>
            <dl>
              <Detail term="Type">{TYPE_NAMES[habit.type]}</Detail>
              {isCount && <Detail term="Target" figure>{target}</Detail>}
              <Detail term="Schedule">{scheduleLabel(habit)}</Detail>
              {habit.weekProgress && <Detail term="This week" figure>{`${habit.weekProgress.done} / ${habit.weekProgress.target}`}</Detail>}
              <Detail term="Reminder" figure={habit.reminderTime !== null}>{habit.reminderTime ?? "None"}</Detail>
              <Detail term="Apple Health">{habit.healthMetric && habit.healthThreshold ? healthGoal(habit.healthMetric, habit.healthThreshold) : "Off"}</Detail>
              {habit.fromHealthToday && <Detail term="Today">Ticked by Apple Health</Detail>}
              <Detail term="Skips left this week" figure>{habit.skipsLeft}</Detail>
              <Detail term="Days logged" figure>{loggedDays.toLocaleString("en-GB")}</Detail>
            </dl>
          </Card>
        </aside>

        {isCount && <HabitChart habit={habit} days={days} weeks={weeks} today={today} />}

        <section aria-labelledby="calendar-heading" className="space-y-2 desk:hidden">
          <SectionLabel
            id="calendar-heading"
            trailing={canSkip ? <Button variant="ghost" onClick={() => skipToday(!habit.skippedToday)} className="-my-3 -mr-2 ml-auto">{skipLabel}</Button> : undefined}
          >
            Last {PHONE_WEEKS} weeks
          </SectionLabel>
          <Card index={2} className="p-2">
            <div aria-hidden className="text-tick mb-0.5 grid grid-cols-7 text-center text-ink-3">
              {weeks[0].map(({ date }) => <span key={date}>{weekdayName(date)[0]}</span>)}
            </div>
            <div className="grid grid-cols-7">
              {weeks.slice(-PHONE_WEEKS).map((week, row) =>
                week.map((day) => <CalendarCell key={day.date} habit={habit} day={day} today={today} row={row} onOpen={() => setFixing(day.date)} />),
              )}
            </div>
          </Card>
        </section>

        <Card index={5} as="section" aria-labelledby="weeks-heading" className="self-start p-4 max-desk:hidden desk:col-start-1">
          <div className="flex items-center justify-between gap-4">
            <h2 id="weeks-heading" className="text-head">Last 12 weeks</h2>
            <div className="text-small flex items-center gap-3.5 text-ink-2">
              <Legend state="done">Done</Legend>
              {isCount && <Legend state="part">Part</Legend>}
              {present("skipped") && <Legend state="skipped">Skipped</Legend>}
              {present("paused") && <Legend state="paused">Paused</Legend>}
              <Legend state="missed">Missed</Legend>
            </div>
          </div>
          <div className="mt-3.5 flex flex-wrap gap-x-2.5 gap-y-4">
            <div aria-hidden className="text-tick grid grid-rows-[repeat(7,18px)] items-center gap-1 text-ink-3">
              {weeks[0].map(({ date }, row) => <span key={date}>{row % 2 === 0 && weekdayName(date).slice(0, 3)}</span>)}
            </div>
            <div className="flex gap-1">
              {weeks.map((week, column) => (
                <div key={week[0].date} className="grid grid-rows-[repeat(7,18px)] gap-1">
                  {week.map((day, row) =>
                    day.date > today ? (
                      <span key={day.date}>{day.state === "paused" && <DaySquare state="paused" title={dayTooltip(habit, day)} className="size-[18px] rounded-badge" />}</span>
                    ) : (
                      // The mouse's shortcut; "Change a past day" is the keyboard's way in.
                      <button key={day.date} type="button" tabIndex={-1} aria-hidden onClick={() => setFixing(day.date)}>
                        <DaySquare state={day.state} index={(column + row) / 2} title={dayTooltip(habit, day)} today={day.date === today} className="size-[18px] rounded-badge" />
                      </button>
                    ),
                  )}
                </div>
              ))}
            </div>
            <div className="text-small ml-6 flex flex-col items-start gap-2 text-ink-2">
              <Total value={total("done")}>full days</Total>
              {isCount && <Total value={total("part")}>part days</Total>}
              {present("skipped") && <Total value={total("skipped")}>skipped</Total>}
              <Total value={total("missed")}>missed</Total>
              <Button variant="ghost" onClick={() => setFixing(today)} className="-ml-2 mt-auto">Change a past day</Button>
            </div>
          </div>
        </Card>
      </div>

      <EditHabitSheet open={editing} habit={habit} onClose={() => setEditing(false)} />
      <PastDaySheet
        habit={habit}
        date={fixing}
        days={all}
        today={today}
        onClose={() => setFixing(null)}
        onSave={(change) => {
          setFixing(null);
          changeDay(change);
        }}
      />
      <PauseSheet habit={habit} today={today} open={pausing} onClose={() => setPausing(false)} />
      <DeleteHabitSheet
        habit={deleting ? { id: habit.id, name: habit.name, loggedDays } : null}
        onClose={() => setDeleting(false)}
        onArchive={habit.archived ? undefined : () => setArchived(true)}
        onDeleted={() => router.push("/habits")}
      />
    </div>
  );
}

function Percent({ value }: { value: number | null }) {
  if (value === null) return "—";
  return (
    <>
      <Figure value={value} />
      <FigureUnit className="text-[0.54em]">%</FigureUnit>
    </>
  );
}

function SmallStat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="px-3.5 py-3">
      <h2 className="text-label text-ink-3">{label}</h2>
      <p className="mono mt-1.5 text-[1.625rem] font-semibold leading-8">{children}</p>
    </div>
  );
}

function Detail({ term, figure, children }: { term: string; figure?: boolean; children: ReactNode }) {
  return (
    <div className="text-small flex min-h-11 items-center justify-between gap-4 border-t border-line px-4 py-1.5">
      <dt className="text-ink-2">{term}</dt>
      <dd className={figure ? "mono" : ""}>{children}</dd>
    </div>
  );
}

function Total({ value, children }: { value: number; children: ReactNode }) {
  return (
    <span>
      <b className="mono text-ink">{value}</b> {children}
    </span>
  );
}

function TodayCard({ habit, onLog }: { habit: HabitSummary; onLog: (value: number) => void }) {
  const { todayValue, target, unit, doneToday } = habit;
  if (habit.type === "check") {
    return (
      <Card index={1} as="section" aria-label="Today" className="flex items-center gap-3 px-4 py-3.5 desk:block desk:p-4">
        <div className="flex-1">
          <h2 className="text-label text-ink-3">Today</h2>
          <p className="text-title mt-1 desk:mt-2">{doneToday ? "Done" : habit.weekProgress ? `${habit.weekProgress.done} of ${habit.weekProgress.target} this week` : habit.scheduledToday ? "Not done yet" : "Not due today"}</p>
        </div>
        <Button variant={doneToday ? "quiet" : "primary"} onClick={() => onLog(doneToday ? 0 : 1)} className="desk:mt-3.5 desk:w-full">
          {doneToday ? "Untick" : "Tick"}
        </Button>
      </Card>
    );
  }

  const step = countStep(target);
  const total = target.toLocaleString("en-GB");
  const add = () => onLog(todayValue + step);
  const remove = () => onLog(Math.max(0, todayValue - step));
  return (
    <Card index={1} as="section" aria-label="Today" className="flex items-center gap-3 px-4 py-3.5 desk:block desk:p-4">
      <div className="min-w-0 flex-1">
        <h2 className="text-label text-ink-3">Today</h2>
        <p className="figure-md mt-1 desk:mt-2 desk:text-[2.5rem] desk:leading-11">
          <Figure value={todayValue} />
          <FigureUnit className="text-base desk:hidden">{` / ${total}${unit ? ` ${unit}` : ""}`}</FigureUnit>
          <FigureUnit className="text-lg max-desk:hidden">{` / ${total}`}</FigureUnit>
        </p>
      </div>
      <div className="flex gap-3 desk:hidden">
        <IconButton label={`Decrease by ${step}`} disabled={todayValue <= 0} onClick={remove} icon={<Minus aria-hidden strokeWidth={1.75} className="size-5" />} />
        <IconButton variant="primary" label={`Increase by ${step}`} onClick={add} icon={<Plus aria-hidden strokeWidth={1.75} className="size-5" />} />
      </div>
      <div className="max-desk:hidden">
        <div className="mt-3">
          <DayBar tone="ring" fraction={todayValue / target} label={`${todayValue} of ${total}`} />
        </div>
        <div className="mt-3.5 flex gap-2">
          <Button variant="quiet" disabled={todayValue <= 0} onClick={remove} className="flex-1">− {step}</Button>
          <Button onClick={add} className="flex-1">+ {step}{unit ? ` ${step === 1 ? singular(unit) : unit}` : ""}</Button>
        </div>
      </div>
    </Card>
  );
}

const CELLS: Record<DayState, string> = {
  done: "bg-accent text-on-accent",
  part: "bg-accent-soft text-accent-text inset-ring-[1.5px] inset-ring-accent-ring",
  skipped: "text-ink-2 inset-ring-[1.5px] inset-ring-line-strong group-hover:bg-raised",
  paused: "bg-paused text-ink-2 group-hover:bg-raised",
  missed: "text-ink-2 group-hover:bg-raised",
  off: "text-ink-3 group-hover:bg-raised",
};

function CalendarCell({ habit, day, today, row, onOpen }: { habit: HabitSummary; day: HabitDay; today: string; row: number; onOpen: () => void }) {
  const number = Number(day.date.slice(8));
  // The gap between days belongs to the button, so it stays 44 px wide on the smallest phones.
  const slot = "flex h-12 w-full p-0.5";
  const shape = "square mono flex flex-1 items-center justify-center rounded-control text-xs transition-colors duration-fast";
  const style = { "--i": row } as CSSProperties;
  if (day.date > today) {
    return (
      <span aria-hidden className={slot}>
        <span style={style} className={`${shape} text-ink-3 ${day.state === "paused" ? "bg-paused" : ""}`}>{number}</span>
      </span>
    );
  }
  return (
    <button type="button" aria-label={`${longDate(day.date)}, ${dayTooltip(habit, day).split(" · ").slice(1).join(", ")}`} onClick={onOpen} className={`group ${slot} rounded-control`}>
      <span style={style} className={`${shape} ${CELLS[day.state]} ${day.date === today ? "inset-ring-2! inset-ring-ink!" : ""}`}>{number}</span>
    </button>
  );
}
