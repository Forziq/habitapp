"use client";

import { Archive, ArchiveRestore, BookOpen, CalendarDays, HeartPulse, Minus, Pause, Pencil, Play, Plus, SkipForward, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useOptimistic, useState, type ReactNode } from "react";
import { Badge } from "@/components/Badge";
import { CountUp } from "@/components/CountUp";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { DayBar } from "@/components/DayBar";
import { DaySquare } from "@/components/DaySquare";
import { DeleteHabitSheet } from "@/components/DeleteHabitSheet";
import { EditHabitSheet } from "@/components/HabitForm";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Menu, type MenuItem } from "@/components/Menu";
import { PageHeader } from "@/components/PageHeader";
import { useReading } from "@/components/Reading";
import { Section } from "@/components/Section";
import { pressField } from "@/components/shell/press";
import { StatTile } from "@/components/StatTile";
import { TickMark } from "@/components/Tick";
import { useToast } from "@/components/Toast";
import { dayMonth, fullDate, longDate, relativeDay, weekdayName } from "@/lib/dates";
import { healthGoal } from "@/lib/health";
import { countStep, dayState, isDone, notNeededToday, scheduleLabel, targetLabel, tickAdds, type DayState, type HabitDay, type LinkChoice, weekText } from "@/lib/habits";
import { MEDIA_WORDS, type ReadingPrompt } from "@/lib/media";
import { pauseHabit, setCheckinNote, setHabitArchived, setHabitLog, skipDay } from "@/server/actions/habits";
import type { ActionResult } from "@/server/actions/result";
import type { HabitHistory } from "@/server/services/habit-stats";
import type { HabitSummary } from "@/server/services/habits";
import { dayTooltip } from "../HabitsTable";
import { HabitChart } from "./HabitChart";
import { NoteField, PauseSheet, TimerCard } from "./HabitPanels";
import { PastDaySheet, type DayChange } from "./PastDaySheet";
import { QuitDetailView } from "./QuitDetailView";

const PHONE_WEEKS = 6;

type Props = {
  today: string;
  /** Days ticked without a summary of its book. */
  waiting: ReadingPrompt[];
  linkable: LinkChoice[];
} & HabitHistory;

type State = Pick<HabitHistory, "habit" | "days" | "weeks">;

function applyLog({ habit, days, weeks }: State, { date, value, today }: { date: string; value: number; today: string }): State {
  const change = (day: HabitDay): HabitDay => (day.date === date ? { ...day, value, state: dayState(habit, value, day.scheduled) } : day);
  const next = { habit, days: days.map(change), weeks: weeks.map((week) => week.map(change)) };
  if (date !== today) return next;
  const doneToday = isDone(habit, value);
  const step = Number(doneToday) - Number(habit.doneToday);
  return {
    ...next,
    habit: { ...habit, todayValue: value, doneToday, currentStreak: habit.currentStreak + tickAdds(habit, step).streak, weekProgress: habit.weekProgress && { ...habit.weekProgress, done: habit.weekProgress.done + step } },
  };
}

export function HabitDetailView(props: Props) {
  return props.habit.type === "quit" ? <QuitDetailView {...props} /> : <TrackedHabitView {...props} />;
}

const plural = (n: number, thing: string) => (n === 1 ? thing : `${thing}s`);

/** Today's tick, count or timer is the one big thing; the numbers and the history stand under it, or beside it on desktop. */
function TrackedHabitView({ today, waiting, linkable, since, last30, average, timesDone, loggedDays, ...server }: Props) {
  const router = useRouter();
  const toast = useToast();
  const { ask } = useReading();
  const [{ habit, days, weeks }, apply] = useOptimistic({ habit: server.habit, days: server.days, weeks: server.weeks }, applyLog);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [fixing, setFixing] = useState<string | null>(null);
  const [pausing, setPausing] = useState(false);

  const isCount = habit.type === "count" || habit.type === "duration";
  const averages = isCount && habit.schedule !== "weekly";
  const target = targetLabel(habit);
  const all = weeks.flat();
  const shared = habit.streakGroup === null ? "" : ", shared";

  function log(date: string, value: number) {
    if (date === today && value > habit.todayValue) pressField();
    startTransition(async () => {
      apply({ date, value, today });
      const result = await setHabitLog(habit.id, date, value);
      if (!result.ok) toast(result.error, { tone: "error" });
      else ask(result.data);
    });
  }

  function act(action: () => Promise<{ ok: boolean; error?: string }>, done?: string) {
    startTransition(async () => {
      const result = await action();
      if (!result.ok) toast(result.error!, { tone: "error" });
      else if (done) toast(done);
    });
  }

  const skipToday = (skipped: boolean) => act(() => skipDay(habit.id, today, skipped), skipped ? `${habit.name} skipped today` : "Skip taken back");
  const resume = () => act(() => pauseHabit(habit.id, null), `${habit.name} resumed`);

  /** A past day from the sheet: skip or value, then the note if it changed. */
  function changeDay({ date, value, skipped, note }: DayChange) {
    const before = all.find((day) => day.date === date);
    const wasSkipped = before?.state === "skipped";
    startTransition(async () => {
      if (!skipped) apply({ date, value, today });
      // A value also takes back a skip.
      const logged = skipped ? null : await setHabitLog(habit.id, date, value);
      const result: ActionResult = logged ?? (wasSkipped ? { ok: true } : await skipDay(habit.id, date, true));
      const noted = result.ok && note !== (before?.note ?? "") ? await setCheckinNote(habit.id, date, note) : result;
      if (!noted.ok) toast(noted.error, { tone: "error" });
      else if (logged?.ok) ask(logged.data);
    });
  }

  function setArchived(archived: boolean) {
    startTransition(async () => {
      const result = await setHabitArchived(habit.id, archived);
      if (!result.ok) toast(result.error, { tone: "error" });
      else toast(`${habit.name} ${archived ? "archived" : "restored"}`, { action: { label: "Undo", onClick: () => setArchived(!archived) } });
    });
  }

  const canSkip = !habit.archived && !habit.pausedUntil && !habit.doneToday && !habit.skippedToday && !notNeededToday(habit) && habit.skipsLeft > 0;
  const skip: MenuItem[] = canSkip ? [{ label: "Skip today", icon: SkipForward, onSelect: () => skipToday(true) }] : [];
  const rest: MenuItem[] = [
    ...(habit.archived ? [] : [habit.pausedUntil ? { label: "Resume", icon: Play, onSelect: resume } : { label: "Pause until…", icon: Pause, onSelect: () => setPausing(true) }]),
    { label: "Change a past day", icon: CalendarDays, onSelect: () => setFixing(today) },
    habit.archived ? { label: "Restore", icon: ArchiveRestore, onSelect: () => setArchived(false) } : { label: "Archive", icon: Archive, onSelect: () => setArchived(true) },
    { label: "Delete", icon: Trash2, tone: "danger", onSelect: () => setDeleting(true) },
  ];

  const hero = habit.skippedToday ? (
    <Resting icon={<SkipForward aria-hidden strokeWidth={1.8} className="size-6" />} title="Skipped today" line={habit.currentStreak > 0 ? "The streak is safe" : "Neither done nor missed"} action={<Button variant="quiet" size="small" onClick={() => skipToday(false)}>Undo skip</Button>} />
  ) : habit.type === "duration" ? (
    <TimerCard habit={habit} onLog={(value) => log(today, value)} />
  ) : habit.type === "count" ? (
    <CountCard habit={habit} onLog={(value) => log(today, value)} />
  ) : (
    <TickCard habit={habit} onLog={(value) => log(today, value)} />
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={habit.emoji ? `${habit.emoji} ${habit.name}` : habit.name}
        back={{ href: "/habits", label: "Habits" }}
        subtitle={[habit.archived && "Archived", scheduleLabel(habit), isCount && target, habit.healthMetric && "Apple Health"].filter(Boolean).join(" · ")}
        actions={
          <>
            <IconButton label="Edit" onClick={() => setEditing(true)} icon={<Pencil aria-hidden strokeWidth={1.8} className="size-4.5" />} />
            <Menu label="More actions" items={[...skip, ...rest]} />
          </>
        }
        desktopActions={
          <>
            {canSkip && <Button variant="quiet" size="small" onClick={() => skipToday(true)}>Skip today</Button>}
            <Button variant="quiet" size="small" onClick={() => setEditing(true)}>
              <Pencil aria-hidden strokeWidth={1.8} className="size-4" />
              Edit
            </Button>
            <Menu label="More actions" items={rest} />
          </>
        }
      />

      <div className="flex flex-col gap-6 desk:grid desk:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] desk:items-start">
        <div className="flex min-w-0 flex-col gap-6 max-desk:contents">
          {hero}
          {habit.pausedUntil && (
            <div className="row flex min-h-16 items-center gap-3 rounded-row px-4 py-2.5">
              <Pause aria-hidden strokeWidth={1.8} className="size-5 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="font-medium">Paused until {dayMonth(habit.pausedUntil)}</p>
                <p className="text-small text-ink-2">A tick still counts</p>
              </div>
              <Button variant="quiet" size="small" onClick={resume}>Resume</Button>
            </div>
          )}
          {habit.fromHealthToday && (
            <div className="row flex min-h-16 items-center gap-3 rounded-row px-4 py-2.5">
              <HeartPulse aria-hidden strokeWidth={1.8} className="size-5 shrink-0" />
              <p className="flex-1 font-medium">Ticked by Apple Health</p>
              <Badge tone="good">Auto</Badge>
            </div>
          )}
          <div className="grid grid-cols-3 gap-3">
            <StatTile label="Streak" note={`${plural(habit.currentStreak, habit.streakUnit)}${shared}`}>{habit.currentStreak}</StatTile>
            <StatTile label="Best" note={`${plural(habit.bestStreak, habit.streakUnit)}${shared}`}>{habit.bestStreak}</StatTile>
            {averages ? (
              <StatTile label="Average" note={habit.type === "duration" ? "min a day" : "a day"}>{average === null ? "–" : average.toLocaleString("en-GB", { maximumFractionDigits: average < 100 ? 1 : 0 })}</StatTile>
            ) : (
              <StatTile label="30 days" note={`${last30.done} of ${last30.due}`}>{last30.percent === null ? "–" : `${last30.percent}%`}</StatTile>
            )}
          </div>
          <NoteField key={habit.noteToday} habit={habit} today={today} />
          {habit.book && (
            <Section label="Book">
              <ListGroup label="Book">
                <ListRow leading={<BookOpen aria-hidden strokeWidth={1.8} className="size-5 text-ink-2" />} title={habit.book.title} subtitle={MEDIA_WORDS.book.status[habit.book.status]} href={`/brain/books/${habit.book.id}`} />
                {waiting.map((prompt) => <ListRow key={prompt.date} title="Add what you read" subtitle={relativeDay(prompt.date, today)} onClick={() => ask(prompt)} disclosure />)}
                {habit.book.status === "done" && <ListRow title={<span className="text-accent">Pick the next one</span>} onClick={() => setEditing(true)} />}
              </ListGroup>
            </Section>
          )}
          <div className="max-desk:order-1">
            <Section label="Details">
              <dl className="glass flex flex-col divide-y divide-line rounded-panel px-5 py-2">
                {isCount && <Detail term="Target">{target}</Detail>}
                <Detail term="Schedule">{scheduleLabel(habit)}</Detail>
                {habit.weekProgress && <Detail term="This week">{habit.weekProgress.done}{habit.weekProgress.target > 0 && ` of ${habit.weekProgress.target}`}</Detail>}
                {habit.sharesStreakWith.length > 0 && (
                  <Detail term="Streak shared with">
                    {habit.sharesStreakWith.map(({ id, name }) => <Link key={id} href={`/habits/${id}`} className="-my-2 flex min-h-11 items-center justify-end text-accent wrap-anywhere">{name}</Link>)}
                  </Detail>
                )}
                <Detail term="Reminder">{habit.reminderTime ? <span className="mono">{habit.reminderTime}</span> : "None"}</Detail>
                {habit.healthMetric && habit.healthThreshold && <Detail term="Apple Health">{healthGoal(habit.healthMetric, habit.healthThreshold)}</Detail>}
                <Detail term="Skips left this week">{habit.skipsLeft}</Detail>
                <Detail term="Started">{fullDate(since)}</Detail>
                {averages && last30.percent !== null && <Detail term="Last 30 days">{last30.percent}%</Detail>}
                <Detail term={isCount ? "Days logged" : "Times done"}>{(isCount ? loggedDays : timesDone).toLocaleString("en-GB")}</Detail>
              </dl>
            </Section>
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          {isCount && <HabitChart habit={habit} days={days} weeks={weeks} today={today} />}

          <Section label={`Last ${PHONE_WEEKS} weeks`} title="Six weeks" className="desk:hidden">
            <Card className="p-3.5">
              <div aria-hidden className="text-tick mb-1.5 grid grid-cols-7 text-center text-ink-2">
                {weeks[0].map(({ date }) => <span key={date}>{weekdayName(date)[0]}</span>)}
              </div>
              <div className="grid grid-cols-7">
                {weeks.slice(-PHONE_WEEKS).flat().map((day) => <CalendarCell key={day.date} habit={habit} day={day} today={today} onOpen={() => setFixing(day.date)} />)}
              </div>
              <Key states={all.map((day) => day.state)} />
            </Card>
          </Section>

          <Card as="section" aria-label="Last 12 weeks" className="p-6 max-desk:hidden">
            <h2 className="eyebrow">Twelve weeks</h2>
            <div className="mt-4 grid grid-flow-col grid-rows-7 gap-[5px]">
              {weeks.map((week) =>
                week.map((day) =>
                  day.date > today ? (
                    <span key={day.date} className="h-5.5" />
                  ) : (
                    // The mouse's shortcut; "Change a past day" is the keyboard's way in.
                    <button key={day.date} type="button" tabIndex={-1} aria-hidden onClick={() => setFixing(day.date)}>
                      <DaySquare state={day.state} title={dayTooltip(habit, day)} today={day.date === today} className="h-5.5 w-full rounded-tag" />
                    </button>
                  ),
                ),
              )}
            </div>
            <p className="text-small mt-4 text-ink-2">Full: done{isCount && " · half: part"} · dashed: skipped or paused · faint: missed{all.some((day) => day.state === "covered") && " · dot: not needed"}</p>
          </Card>
        </div>
      </div>

      <EditHabitSheet open={editing} habit={habit} linkable={linkable} onClose={() => setEditing(false)} />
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

function Detail({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-4 py-2 text-sm">
      <dt className="text-ink-2">{term}</dt>
      <dd className="text-right font-medium">{children}</dd>
    </div>
  );
}

/** Today when there is nothing to tick. */
function Resting({ icon, title, line, action }: { icon: ReactNode; title: string; line: string; action: ReactNode }) {
  return (
    <Card as="section" hero aria-label="Today" className="flex items-center gap-4 p-5">
      {icon}
      <div className="min-w-0 flex-1">
        <p className="text-lg font-semibold">{title}</p>
        <p className="text-small text-ink-2">{line}</p>
      </div>
      {action}
    </Card>
  );
}

function TickCard({ habit, onLog }: { habit: HabitSummary; onLog: (value: number) => void }) {
  const { doneToday, weekProgress, name } = habit;
  const notNeeded = notNeededToday(habit);
  const line = notNeeded ? "The streak is kept. Tap if you did this too" : doneToday ? "Tap to undo" : weekProgress ? weekText({ ...weekProgress, state: "open" }, false) : habit.scheduledToday ? "Tap when it’s done" : "Not due today";
  const title = notNeeded ? "Not needed today" : doneToday ? "Done today" : "Tick today";
  return (
    <Card as="section" hero aria-label="Today">
      <button type="button" aria-pressed={doneToday} onClick={() => onLog(doneToday ? 0 : 1)} className="flex w-full items-center gap-5 rounded-hero p-5 text-left transition-[scale] duration-fast active:scale-[0.98] desk:p-7">
        <TickMark done={doneToday} className="size-17 shrink-0 [&_svg]:size-9" />
        <span>
          <span className="sr-only">Mark {name} {doneToday ? "not done" : "done"}. </span>
          <span className="text-title block">{title}</span>
          <span className="text-small mt-0.5 block text-ink-2">{line}</span>
        </span>
      </button>
    </Card>
  );
}

function CountCard({ habit, onLog }: { habit: HabitSummary; onLog: (value: number) => void }) {
  const { todayValue, target, unit } = habit;
  const step = countStep(target);
  const total = target.toLocaleString("en-GB");
  const figure = todayValue.toLocaleString("en-GB");
  return (
    <Card as="section" hero aria-label="Today" className="flex flex-col gap-5 p-5 desk:p-7">
      <div className="flex items-center justify-between gap-2">
        <IconButton label={`Decrease by ${step}`} disabled={todayValue <= 0} onClick={() => onLog(Math.max(0, todayValue - step))} icon={<Minus aria-hidden strokeWidth={1.8} className="size-5" />} />
        <p className="mono min-w-0 text-center font-medium">
          <span className={figure.length > 4 ? "text-[2.75rem] leading-tight" : "text-[4.25rem] leading-tight"}><CountUp text={figure} /></span>
          <span className="ml-2 text-xl text-ink-2">of {total}</span>
        </p>
        <IconButton label={`Increase by ${step}`} onClick={() => onLog(todayValue + step)} icon={<Plus aria-hidden strokeWidth={1.8} className="size-5" />} />
      </div>
      <DayBar fraction={todayValue / target} label={`${figure} of ${total}${unit ? ` ${unit}` : ""}`} />
      {habit.doneToday && <span className="self-center"><Badge tone="good">Done</Badge></span>}
    </Card>
  );
}

const CELLS: Record<DayState, string> = {
  done: "bg-ink text-ground",
  part: "bg-track inset-ring-2 inset-ring-ink",
  skipped: "border border-dashed border-ink-3 text-ink-2",
  paused: "bg-track text-ink-2",
  missed: "text-ink-2 inset-ring inset-ring-ink-3",
  covered: "bg-track text-ink-2",
  off: "text-ink-2",
};
const KEY: [state: DayState, name: string][] = [["done", "Done"], ["part", "Part"], ["skipped", "Skipped"], ["paused", "Paused"], ["missed", "Missed"], ["covered", "Not needed"]];

/** What the discs mean, for the ones that are on the page. */
function Key({ states }: { states: DayState[] }) {
  return (
    <div className="text-small mt-3 flex flex-wrap gap-x-4 gap-y-1.5 px-1 text-ink-2">
      {KEY.filter(([state]) => states.includes(state)).map(([state, name]) => (
        <span key={state} className="flex items-center gap-1.5">
          <span aria-hidden className={`size-3 rounded-full ${CELLS[state]}`} />
          {name}
        </span>
      ))}
    </div>
  );
}

function CalendarCell({ habit, day, today, onOpen }: { habit: HabitSummary; day: HabitDay; today: string; onOpen: () => void }) {
  const number = Number(day.date.slice(8));
  const pause = <Pause aria-hidden strokeWidth={1.8} className="size-3.5" />;
  const inside = day.state === "skipped" ? "–" : day.state === "paused" ? pause : number;
  const disc = "mono grid size-[34px] place-items-center rounded-full text-xs";
  if (day.date > today) {
    return <span aria-hidden className="grid h-11 place-items-center"><span className={`${disc} text-ink-3 ${day.state === "paused" ? "bg-track" : ""}`}>{day.state === "paused" ? pause : number}</span></span>;
  }
  const current = day.date === today ? "outline-2 outline-offset-2 outline-accent" : "";
  return (
    <button type="button" aria-label={`${longDate(day.date)}, ${dayTooltip(habit, day).split(" · ").slice(1).join(", ")}`} onClick={onOpen} className="grid h-11 place-items-center rounded-field">
      <span className={`${disc} ${CELLS[day.state]} ${current}`}>{inside}</span>
    </button>
  );
}
