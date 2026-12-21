"use client";

import { AlarmClock } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@/components/Button";
import { pressField } from "@/components/cockpit/press";
import { Field } from "@/components/Field";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { longDate, relativeDay, shortDate } from "@/lib/dates";
import { answerWeekPrompt, setWakeTime } from "@/server/actions/sleep";
import type { WakeDay, WeekPrompt } from "@/server/services/sleep";
import { Section } from "./parts";

/** Minutes around the time it is now, offered as one tap each. */
const STEPS = [-30, 0, 30, 60];
/** Where the choices start when no time is set. */
const USUAL = "07:30";

function shifted(time: string, minutes: number): string {
  const [hour, minute] = time.split(":").map(Number);
  const total = (hour * 60 + minute + minutes + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

type WakeProps = { wake: WakeDay; wakeDefault: string | null; /** The day's first class. */ wakeClass: string | null };

/** The next wake-up. Tapping it changes that morning only. */
export function WakeCard({ today, className = "", ...props }: WakeProps & { today: string; className?: string }) {
  const { wake } = props;
  const [editing, setEditing] = useState(false);
  const day = relativeDay(wake.date, today);
  return (
    <>
      <button type="button" onClick={() => setEditing(true)} className={`row pressable flex flex-col gap-1 rounded-[14px] p-3.5 text-left desk:rounded-2xl desk:px-4.5 desk:py-4 ${className}`}>
        <span className="flex items-center gap-1.5 text-small text-ink-2">
          <AlarmClock aria-hidden strokeWidth={1.8} className="size-[15px]" />
          Wake-up
        </span>
        <span className="mono text-[1.75rem] font-medium leading-8.5 desk:text-[1.875rem] desk:leading-9">{wake.wake ?? "--:--"}</span>
        <span className="text-xs text-ink-3">
          {day}
          {wake.wake && wake.time === null && " · default"} · <span className="font-medium text-accent-text">{wake.wake ? "change" : "set"}</span>
        </span>
      </button>
      <WakeSheet {...props} day={day} open={editing} onClose={() => setEditing(false)} />
    </>
  );
}

export function WakeSheet({ wake, wakeDefault, wakeClass, day, open, onClose }: WakeProps & { day: string; open: boolean; onClose: () => void }) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={`Wake-up ${day.toLowerCase()}`}
      heading={day === "Tomorrow" ? "Tomorrow’s wake-up" : `Wake-up ${day.toLowerCase()}`}
      intro={[longDate(wake.date), wakeClass && `class at ${wakeClass}`].filter(Boolean).join(" · ")}
      soft
    >
      {open && <WakeForm wake={wake} wakeDefault={wakeDefault} onDone={onClose} />}
    </Sheet>
  );
}

function WakeForm({ wake, wakeDefault, onDone }: Omit<WakeProps, "wakeClass"> & { onDone: () => void }) {
  const toast = useToast();
  const [time, setTime] = useState(wake.wake ?? "");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  function save(value: string | null) {
    startTransition(async () => {
      const result = await setWakeTime(wake.date, value);
      if (!result.ok) return setError(result.error);
      onDone();
      pressField();
      toast(value ? `Wake-up ${shortDate(wake.date)}: ${value}` : `${shortDate(wake.date)} uses the default again`);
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
          const option = shifted(wake.wake ?? USUAL, step);
          const current = option === wake.wake;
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
      {wake.time !== null && wakeDefault && (
        <Button variant="quiet" disabled={pending} onClick={() => save(null)} className="w-full">
          Use the default ({wakeDefault})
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
    <Section label="Wake-up times this week" node="none" className="[grid-area:prompt]">
      <div className="glass flex flex-col gap-4 rounded-[20px] p-5 desk:rounded-3xl desk:p-6">
        <p className="text-sm text-ink-2">
          When do you want to be up? {prompt.defaultWake ? `Leave a day empty to use ${prompt.defaultWake}.` : "Leave a day empty if you don’t know yet."}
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
