"use client";

import { Play, Square } from "lucide-react";
import { startTransition, useState } from "react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { DayBar } from "@/components/DayBar";
import { Field, FieldError } from "@/components/Field";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { useReading } from "@/components/Reading";
import { useToast } from "@/components/Toast";
import { elapsed, useElapsed } from "@/components/useElapsed";
import { addDays } from "@/lib/day";
import { shortDate } from "@/lib/dates";
import { NOTE_MAX_LENGTH } from "@/lib/habits";
import { pauseHabit, setCheckinNote, startTimer, stopTimer } from "@/server/actions/habits";
import type { HabitSummary } from "@/server/services/habits";
import { DueChips } from "../../tasks/TaskFields";

/** Typed minutes go up or down by this much. */
const MINUTE_STEP = 5;

/** Today's minutes of a timed habit, with a timer that keeps running on the server, and typed minutes. */
export function TimerCard({ habit, onLog }: { habit: HabitSummary; onLog: (minutes: number) => void }) {
  const toast = useToast();
  const { ask } = useReading();
  const running = habit.timerStartedAt !== null;
  const time = useElapsed(habit.timerStartedAt);
  const target = habit.target.toLocaleString("en-GB");

  function run(action: () => Promise<{ ok: boolean; error?: string }>) {
    startTransition(async () => {
      const result = await action();
      if (!result.ok) toast(result.error!, { tone: "error" });
    });
  }

  function stop(save: boolean) {
    startTransition(async () => {
      const result = await stopTimer(habit.id, save);
      if (!result.ok) toast(result.error, { tone: "error" });
      else if (save) {
        toast(result.data.minutes > 0 ? `Added ${result.data.minutes} min` : "Under a minute, so nothing was added");
        ask(result.data.reading);
      }
    });
  }

  // The minutes already logged count on, so the bar and the clock tell the whole day.
  const minutes = habit.todayValue + (running ? time / 60_000 : 0);

  return (
    <Card as="section" hero aria-label="Today" className="flex flex-col gap-4 p-5 desk:p-7">
      <div className="text-center">
        <p role={running ? "timer" : undefined} aria-live="off" className="mono text-[4rem] font-medium leading-tight">{running ? elapsed(time) : `${habit.todayValue}`}</p>
        <p className="text-sm text-ink-2">{running ? <>timing, with <span className="mono">{habit.todayValue}</span> of <span className="mono">{target}</span> min logged</> : <>of <span className="mono">{target}</span> min today</>}</p>
      </div>
      <DayBar fraction={minutes / habit.target} label={`${Math.floor(minutes)} of ${target} minutes`} />
      {running ? (
        <div className="flex gap-3">
          <Button variant="quiet" onClick={() => stop(false)}>Discard</Button>
          <Button onClick={() => stop(true)} className="flex-1">
            <Square aria-hidden strokeWidth={2} className="size-4.5" />
            Stop
          </Button>
        </div>
      ) : (
        <Button
          onClick={() => {
            pressField();
            run(() => startTimer(habit.id));
          }}
        >
          <Play aria-hidden strokeWidth={2} className="size-4.5" />
          Start
        </Button>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Button variant="quiet" size="small" disabled={habit.todayValue <= 0} onClick={() => onLog(Math.max(0, habit.todayValue - MINUTE_STEP))}>
          − {MINUTE_STEP} min
        </Button>
        <Button variant="quiet" size="small" onClick={() => onLog(habit.todayValue + MINUTE_STEP)}>
          + {MINUTE_STEP} min
        </Button>
      </div>
    </Card>
  );
}

/** One line about today, saved when the field is left. Notes show on the day in the history. */
export function NoteField({ habit, today }: { habit: HabitSummary; today: string }) {
  const toast = useToast();
  const [note, setNote] = useState(habit.noteToday);
  const [error, setError] = useState<string>();

  async function save() {
    if (note.trim() === habit.noteToday) return;
    const result = await setCheckinNote(habit.id, today, note);
    if (!result.ok) return setError(result.error);
    setError(undefined);
    toast(note.trim() ? "Note saved" : "Note removed");
  }

  return (
    <Card className="p-5">
      <Field
        id="habit-note"
        label="Note for today"
        maxLength={NOTE_MAX_LENGTH}
        autoComplete="off"
        enterKeyHint="done"
        placeholder="Optional"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        error={error}
      />
    </Card>
  );
}

const PAUSE_FORM = "pause-form";

/** Pause until a day: the habit leaves Today and its streak is kept. It can still be ticked off. */
export function PauseSheet({ habit, today, open, onClose }: { habit: HabitSummary; today: string; open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title={`Pause ${habit.name}`} heading="Pause until" intro={habit.currentStreak > 0 ? `The streak stays at ${habit.currentStreak} ${habit.streakUnit}${habit.currentStreak === 1 ? "" : "s"}` : "It leaves Today and reminders until then"} primaryAction={{ label: `Pause ${habit.name}`, form: PAUSE_FORM }}>
      {open && <PauseForm habit={habit} today={today} onDone={onClose} />}
    </Sheet>
  );
}

function PauseForm({ habit, today, onDone }: { habit: HabitSummary; today: string; onDone: () => void }) {
  const toast = useToast();
  const [until, setUntil] = useState(habit.pausedUntil ?? addDays(today, 6));
  const [error, setError] = useState<string>();
  const valid = until >= today && until <= addDays(today, 365);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const result = await pauseHabit(habit.id, until);
    if (!result.ok) return setError(result.error);
    onDone();
    toast(`${habit.name} paused until ${shortDate(until)}`, { action: { label: "Undo", onClick: () => void pauseHabit(habit.id, null) } });
  }

  return (
    <form id={PAUSE_FORM} onSubmit={submit} className="flex flex-col gap-3">
      <DueChips legend="Paused until" value={until} today={today} from={addDays(today, 1)} to={addDays(today, 365)} onChange={(date) => date && setUntil(date)} />
      {error && <FieldError>{error}</FieldError>}
      <p className="text-small text-ink-2">{valid ? `Back on ${shortDate(addDays(until, 1))}` : "Pick a day within a year"}</p>
    </form>
  );
}
