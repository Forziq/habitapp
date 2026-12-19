"use client";

import { Pause, Play, Square } from "lucide-react";
import { startTransition, useState } from "react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { DayBar } from "@/components/DayBar";
import { Field, FieldError } from "@/components/Field";
import { Figure, FigureUnit } from "@/components/Figure";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { elapsed, useElapsed } from "@/components/useElapsed";
import { addDays } from "@/lib/day";
import { shortDate } from "@/lib/dates";
import { NOTE_MAX_LENGTH } from "@/lib/habits";
import { pauseHabit, setCheckinNote, startTimer, stopTimer } from "@/server/actions/habits";
import type { HabitSummary } from "@/server/services/habits";

/** Typed minutes go up or down by this much. */
const MINUTE_STEP = 5;

/** Today's minutes of a timed habit, with a timer that keeps running on the server, and typed minutes. */
export function TimerCard({ habit, onLog }: { habit: HabitSummary; onLog: (minutes: number) => void }) {
  const toast = useToast();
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
      else if (save) toast(result.data > 0 ? `Added ${result.data} min` : "Under a minute, so nothing was added");
    });
  }

  return (
    <Card index={1} as="section" aria-label="Today" className="p-4">
      <h2 className="text-label text-ink-3">{running ? "Timer running" : "Today"}</h2>
      {running ? (
        <p className="figure-md mt-2 desk:text-[2.5rem] desk:leading-11" role="timer" aria-live="off">
          {elapsed(time)}
          <FigureUnit className="text-base">{` + ${habit.todayValue} min`}</FigureUnit>
        </p>
      ) : (
        <p className="figure-md mt-2 desk:text-[2.5rem] desk:leading-11">
          <Figure value={habit.todayValue} />
          <FigureUnit className="text-base">{` / ${target} min`}</FigureUnit>
        </p>
      )}
      <div className="mt-3">
        <DayBar tone="ring" fraction={habit.todayValue / habit.target} label={`${habit.todayValue} of ${target} minutes`} />
      </div>
      {running ? (
        <div className="mt-3.5 flex gap-2">
          <Button variant="quiet" onClick={() => stop(false)} className="flex-1">Discard</Button>
          <Button onClick={() => stop(true)} className="flex-1">
            <Square aria-hidden strokeWidth={1.75} className="size-4" /> Stop
          </Button>
        </div>
      ) : (
        <div className="mt-3.5 grid grid-cols-[auto_auto_1fr] gap-2">
          <Button variant="quiet" aria-label={`Remove ${MINUTE_STEP} minutes`} disabled={habit.todayValue <= 0} onClick={() => onLog(Math.max(0, habit.todayValue - MINUTE_STEP))}>
            − {MINUTE_STEP}
          </Button>
          <Button variant="quiet" aria-label={`Add ${MINUTE_STEP} minutes`} onClick={() => onLog(habit.todayValue + MINUTE_STEP)}>
            + {MINUTE_STEP}
          </Button>
          <Button onClick={() => run(() => startTimer(habit.id))}>
            <Play aria-hidden strokeWidth={1.75} className="size-4" /> Start
          </Button>
        </div>
      )}
      <p className="text-small mt-2.5 text-ink-3">{running ? "Keeps running if you close the app." : "Time it, or add minutes yourself."}</p>
    </Card>
  );
}

/** One line about today. Notes show on hover in the calendar. */
export function NoteCard({ habit, today, index = 4 }: { habit: HabitSummary; today: string; index?: number }) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState(habit.noteToday);
  const [error, setError] = useState<string>();

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const result = await setCheckinNote(habit.id, today, note);
    if (!result.ok) return setError(result.error);
    setError(undefined);
    setEditing(false);
    toast(note.trim() ? "Note saved" : "Note removed");
  }

  return (
    <Card index={index} as="section" aria-labelledby="note-heading" className="p-4">
      <h2 id="note-heading" className="text-label text-ink-3">Note for today</h2>
      {editing ? (
        <form onSubmit={save} className="mt-2.5 space-y-2.5">
          <Field
            id="habit-note"
            label="Note"
            className="[&_label]:sr-only"
            maxLength={NOTE_MAX_LENGTH}
            autoFocus
            autoComplete="off"
            placeholder="Big gym day"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            error={error}
          />
          <div className="flex gap-2">
            <Button variant="quiet" onClick={() => { setNote(habit.noteToday); setError(undefined); setEditing(false); }} className="flex-1">Cancel</Button>
            <Button type="submit" className="flex-1">Save</Button>
          </div>
        </form>
      ) : habit.noteToday ? (
        <>
          <p className="mt-2">{habit.noteToday}</p>
          <Button variant="ghost" onClick={() => setEditing(true)} className="-ml-2 mt-1">Edit note</Button>
        </>
      ) : (
        <>
          <p className="text-small mt-2 text-ink-2">Add a line about today, such as “big gym day”. Notes show on hover in the calendar.</p>
          <Button variant="ghost" onClick={() => setEditing(true)} className="-ml-2 mt-1">Add note</Button>
        </>
      )}
      {!editing && error && <FieldError>{error}</FieldError>}
    </Card>
  );
}

/** Says the habit is paused, with a way to bring it back now. */
export function PausedCard({ habit, onResume }: { habit: HabitSummary; onResume: () => void }) {
  if (!habit.pausedUntil) return null;
  return (
    <Card as="section" aria-label="Paused" className="flex items-center gap-3 px-4 py-3 desk:col-span-2">
      <Pause aria-hidden strokeWidth={1.75} className="size-5 shrink-0 text-ink-2" />
      <p className="text-small flex-1">
        <b className="font-semibold">Paused until {shortDate(habit.pausedUntil)}.</b> It&rsquo;s off Today and reminders, and its streak is kept.
      </p>
      <Button variant="quiet" onClick={onResume}>Resume</Button>
    </Card>
  );
}

const PAUSE_FORM = "pause-form";

/** Pause until a day: the habit leaves Today and its streak is kept. */
export function PauseSheet({ habit, today, open, onClose }: { habit: HabitSummary; today: string; open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title={`Pause ${habit.name}`} primaryAction={{ label: "Pause", form: PAUSE_FORM }}>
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
    <form id={PAUSE_FORM} onSubmit={submit} className="space-y-2.5">
      <Field id="pause-until" label="Paused until" type="date" figure required min={today} max={addDays(today, 365)} value={until} onChange={(e) => setUntil(e.target.value)} error={error} />
      <p className="text-small text-ink-2">
        {valid ? `Back on ${shortDate(addDays(until, 1))}. ` : ""}Until then it&rsquo;s off Today and reminders, and the days don&rsquo;t break its streak.
      </p>
    </form>
  );
}
