"use client";

import { AlarmClock } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@/components/Button";
import { pressField } from "@/components/shell/press";
import { Field } from "@/components/Field";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { longDate, relativeDay, shortDate } from "@/lib/dates";
import { answerWeekPrompt, setWakeTime } from "@/server/actions/sleep";
import type { NextWake, WeekPrompt } from "@/server/services/sleep";
import { Section } from "@/components/Section";

/** Minutes around the time it is now, offered as one tap each. */
const STEPS = [-30, 0, 30, 60];
/** Where the choices start when no time is set. */
const USUAL = "07:30";

function shifted(time: string, minutes: number): string {
  const [hour, minute] = time.split(":").map(Number);
  const total = (hour * 60 + minute + minutes + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** The next wake-up. Tapping it changes that morning only. */
export function WakeCard({ wake, today, className = "" }: { wake: NextWake; today: string; className?: string }) {
  const [editing, setEditing] = useState(false);
  const day = relativeDay(wake.date, today);
  return (
    <>
      <button type="button" onClick={() => setEditing(true)} className={`row pressable flex flex-col gap-1 rounded-[14px] p-3.5 text-left desk:rounded-2xl desk:px-4.5 desk:py-4 ${className}`}>
        <span className="flex items-center gap-1.5 text-small text-ink-2">
          <AlarmClock aria-hidden strokeWidth={1.8} className="size-[15px]" />
          Wake-up
        </span>
        {wake.time ? <span className="mono text-[1.75rem] font-medium leading-8.5 desk:text-[1.875rem] desk:leading-9">{wake.time}</span> : <span className="text-lg font-medium leading-8.5 desk:leading-9">No time set</span>}
        <span className="text-xs text-ink-3">
          {day}
          {wake.time === null && wake.firstClass && <>, class <span className="mono">{wake.firstClass}</span></>} · <span className="font-medium text-accent">{wake.time ? "change" : "set"}</span>
        </span>
      </button>
      <WakeSheet wake={wake} day={day} open={editing} onClose={() => setEditing(false)} />
    </>
  );
}

export function WakeSheet({ wake, day, open, onClose }: { wake: NextWake; day: string; open: boolean; onClose: () => void }) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={`Wake-up ${day.toLowerCase()}`}
      heading={day === "Tomorrow" ? "Tomorrow’s wake-up" : `Wake-up ${day.toLowerCase()}`}
      intro={[longDate(wake.date), wake.firstClass && `class at ${wake.firstClass}`].filter(Boolean).join(" · ")}
    >
      {open && <WakeForm wake={wake} onDone={onClose} />}
    </Sheet>
  );
}

function WakeForm({ wake, onDone }: { wake: NextWake; onDone: () => void }) {
  const toast = useToast();
  const [time, setTime] = useState(wake.time ?? "");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  function save(value: string | null) {
    startTransition(async () => {
      const result = await setWakeTime(wake.date, value);
      if (!result.ok) return setError(result.error);
      onDone();
      pressField();
      toast(value ? `Wake-up ${shortDate(wake.date)}: ${value}` : `${shortDate(wake.date)} has no time now`);
    });
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (time) save(time);
      }}
      className="space-y-4"
    >
      <div role="group" aria-label="Wake-up time" className="grid grid-cols-4 gap-2">
        {STEPS.map((step) => {
          const option = shifted(wake.time ?? USUAL, step);
          const current = option === wake.time;
          return (
            <button
              key={step}
              type="button"
              aria-pressed={current}
              disabled={pending}
              onClick={() => save(option)}
              className={`pressable mono h-14 rounded-xl border text-[1.0625rem] font-medium ${current ? "border-accent bg-accent-soft" : "border-line bg-ground"}`}
            >
              {option}
            </button>
          );
        })}
      </div>
      <div className="flex items-end gap-2">
        <Field id="wake-time" label="Another time" type="time" figure required value={time} onChange={(e) => setTime(e.target.value)} error={error} className="flex-1" />
        <Button type="submit" disabled={pending}>Save</Button>
      </div>
      <p className="text-small text-ink-2">Only this morning changes. The rest of the week is under Track, Sleep.</p>
      {wake.time !== null && (
        <Button variant="quiet" disabled={pending} onClick={() => save(null)} className="w-full">
          Clear the time
        </Button>
      )}
    </form>
  );
}

/** The first open of the week: this week's wake-up times, prefilled from last week. */
export function WeekPromptCard({ prompt, today }: { prompt: WeekPrompt; today: string }) {
  const toast = useToast();
  const [times, setTimes] = useState(() => Object.fromEntries(prompt.days.map((day) => [day.date, day.time ?? ""])));
  const [pending, startTransition] = useTransition();

  function answer(save: boolean) {
    startTransition(async () => {
      const result = await answerWeekPrompt(save ? prompt.days.map(({ date }) => ({ date, time: times[date] || null })) : null);
      if (!result.ok) toast(result.error, { tone: "error" });
      else if (save) toast("Wake-up times saved");
      pressField();
    });
  }

  return (
    <Section label="Wake-up times this week" node="none">
      <div className="glass flex flex-col gap-4 rounded-[20px] p-5 desk:rounded-3xl desk:p-6">
        <p className="text-sm text-ink-2">
          When do you want to be up? On a day left empty, Bedtime offers 7h 30m or 9h from when you tap it.
        </p>
        <ul className="grid grid-cols-2 gap-x-3 gap-y-3 desk:grid-cols-[repeat(auto-fit,minmax(110px,1fr))]">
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
      </div>
    </Section>
  );
}
