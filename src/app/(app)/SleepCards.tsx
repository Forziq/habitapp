"use client";

import { AlarmClock } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { Button } from "@/components/Button";
import { Card, SectionLabel } from "@/components/Card";
import { Field } from "@/components/Field";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { relativeDay, shortDate } from "@/lib/dates";
import { CYCLE_MINUTES, formatSleep } from "@/lib/sleep";
import { answerWeekPrompt, setWakeTime } from "@/server/actions/sleep";
import type { ClassOnDay } from "@/server/services/classes";
import type { AlarmItem, WakeDay, WeekPrompt } from "@/server/services/sleep";

const WAKE_FORM = "wake-time-form";

/** "Tomorrow 07:00": the next wake-up. Tapping it changes that morning only. */
export function WakeCard({ wake, today, wakeDefault, index }: { wake: WakeDay; today: string; wakeDefault: string | null; index: number }) {
  const [editing, setEditing] = useState(false);
  const day = relativeDay(wake.date, today);
  return (
    <Card as="section" index={index} aria-label="Wake-up" className="space-y-2 p-4">
      <div className="flex items-center justify-between">
        <SectionLabel>Wake-up</SectionLabel>
        <Link href="/track/sleep" className="text-small -my-3 flex min-h-11 min-w-11 items-center justify-center rounded-control px-1 font-semibold text-accent-text hover:underline">
          Sleep
        </Link>
      </div>
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="-mx-2 flex min-h-11 w-[calc(100%+1rem)] items-center gap-3 rounded-control px-2 text-left transition-colors duration-fast hover:bg-raised"
      >
        <AlarmClock aria-hidden strokeWidth={1.75} className="size-5 shrink-0 text-ink-2" />
        <span className="flex-1 text-title">
          <span className="sr-only">Wake-up </span>
          {day} <span className="mono">{wake.wake ?? "not set"}</span>
        </span>
        <span className="text-small text-ink-3">{wake.time === null ? (wake.wake ? "Default" : "") : "Change"}</span>
      </button>
      <Sheet open={editing} onClose={() => setEditing(false)} title={`Wake-up ${day.toLowerCase()}`} primaryAction={{ label: "Save", form: WAKE_FORM }}>
        {editing && <WakeForm wake={wake} wakeDefault={wakeDefault} onDone={() => setEditing(false)} />}
      </Sheet>
    </Card>
  );
}

function WakeForm({ wake, wakeDefault, onDone }: { wake: WakeDay; wakeDefault: string | null; onDone: () => void }) {
  const toast = useToast();
  const [time, setTime] = useState(wake.wake ?? "");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  function save(value: string | null) {
    startTransition(async () => {
      const result = await setWakeTime(wake.date, value);
      if (!result.ok) return setError(result.error);
      onDone();
      toast(value ? `Wake-up ${shortDate(wake.date)}: ${value}` : `${shortDate(wake.date)} uses the default again`);
    });
  }

  return (
    <form
      id={WAKE_FORM}
      onSubmit={(e) => {
        e.preventDefault();
        if (time) save(time);
      }}
      className="space-y-3"
    >
      <Field id="wake-time" label={`Wake-up, ${shortDate(wake.date)}`} type="time" figure required value={time} onChange={(e) => setTime(e.target.value)} error={error} />
      <p className="text-small text-ink-2">Only this morning changes. The rest of the week is on the Sleep page.</p>
      {wake.time !== null && wakeDefault && (
        <Button variant="quiet" disabled={pending} onClick={() => save(null)}>
          Use the default ({wakeDefault})
        </Button>
      )}
    </form>
  );
}

/** The first open of the week: this week's wake-up times, prefilled from last week. */
export function WeekPromptCard({ prompt, today, index }: { prompt: WeekPrompt; today: string; index: number }) {
  const toast = useToast();
  const [times, setTimes] = useState(() => Object.fromEntries(prompt.days.map((day) => [day.date, day.time ?? ""])));
  const [pending, startTransition] = useTransition();

  function answer(save: boolean) {
    startTransition(async () => {
      const result = await answerWeekPrompt(save ? prompt.days.map(({ date }) => ({ date, time: times[date] || null })) : null);
      if (!result.ok) toast(result.error, { tone: "error" });
      else if (save) toast("Wake-up times saved");
    });
  }

  return (
    <Card as="section" index={index} aria-label="Wake-up times this week" className="space-y-3 p-4">
      <div>
        <h2 className="text-head">Wake-up times this week</h2>
        <p className="text-small mt-0.5 text-ink-2">
          {prompt.defaultWake ? `Leave a day empty to use ${prompt.defaultWake}.` : "Leave a day empty if you don't know yet."}
        </p>
      </div>
      <ul className="grid grid-cols-2 gap-x-3 gap-y-2 desk:grid-cols-4">
        {prompt.days.map(({ date }) => (
          <li key={date}>
            <Field id={`week-${date}`} label={date === today ? `Today · ${shortDate(date)}` : shortDate(date)} type="time" figure value={times[date]} onChange={(e) => setTimes((all) => ({ ...all, [date]: e.target.value }))} />
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Button disabled={pending} onClick={() => answer(true)}>Save</Button>
        <Button variant="quiet" disabled={pending} onClick={() => answer(false)}>Not now</Button>
      </div>
    </Card>
  );
}

/** Before noon: when the alarm was set for last night, and the day's first class. */
export function MorningCard({ alarm, classes, index }: { alarm: AlarmItem | null; classes: ClassOnDay[]; index: number }) {
  const on = classes.filter((one) => one.status !== "cancelled").sort((a, b) => a.start.localeCompare(b.start));
  const count = on.length === 1 ? "One class" : `${on.length} classes`;
  return (
    <Card as="section" index={index} aria-label="This morning" className="space-y-1.5 p-4">
      <SectionLabel>This morning</SectionLabel>
      {alarm ? (
        <p>
          Alarm set for <span className="mono font-semibold">{alarm.alarmTime}</span>
          <span className="text-ink-2">
            {alarm.cycles === 0 ? " · under one cycle" : ` · ${alarm.cycles} ${alarm.cycles === 1 ? "cycle" : "cycles"} · ${formatSleep(alarm.cycles * CYCLE_MINUTES)} of sleep`}
          </span>
        </p>
      ) : (
        <p className="text-ink-2">No alarm logged last night.</p>
      )}
      <p className="text-small text-ink-2">
        {on.length > 0 ? `${count} today, first ${on[0].title} at ${on[0].start}.` : "No classes today."}
      </p>
    </Card>
  );
}
