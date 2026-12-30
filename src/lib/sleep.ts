// Sleep (§5): when to set the alarm so it goes off between 90-minute sleep cycles.
import { addDays, dayFor, dublinInstant, dublinParts } from "./day";

export const CYCLE_MINUTES = 90;
/** What a good night is worked out for. */
export const GOOD_NIGHT_CYCLES = 5;

export const SLEEP_DEFAULTS = { fallAsleepMin: 15 } as const;

/** Limits for the setting, in minutes. */
export const FALL_ASLEEP_RANGE = { min: 0, max: 120 } as const;

/** More whole cycles than this, and it's too early to set the alarm. */
const MOST_CYCLES = 7;
/** On a day without a wake-up time, alarms are worked out from 19:00 until 07:00. */
const NIGHT = { from: 19, to: 7 } as const;

export type BedtimeInput = {
  now: Date;
  /** The morning to wake up on, and when (Dublin). null: no time set. */
  wakeDate: string;
  wakeTime: string | null;
  /** That day's first class, HH:MM. */
  firstClass: string | null;
  fallAsleepMin: number;
};

export type AlarmChoice = {
  at: Date;
  date: string;
  /** HH:MM */
  time: string;
  /** Whole cycles slept; 0 when it's the wake-up time itself and not even one fits. */
  cycles: number;
  sleepMinutes: number;
  /** "7h 30m" */
  length: string;
  /** For a list to pick from, always with the time first: "09:15 · 7h 30m, 15 min after 09:00". */
  words: string;
  /** It goes off once that day's first class has started. */
  afterClass: boolean;
};

export type Bedtime = {
  /** Two alarms, the earlier first. None while it's too early to set one. */
  choices: AlarmChoice[];
  /** What to ask with the choices, or why there are none. */
  prompt: string;
};

const MINUTE = 60_000;

/** "7h 30m", "6h", "45m". */
export function formatSleep(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest}m`;
  return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
}

function wallTime(instant: Date): { date: string; time: string } {
  const { date, hour, minute } = dublinParts(instant);
  return { date, time: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}` };
}

/** Nobody falls asleep to the minute, so an estimate doesn't pretend to. */
const ESTIMATE_STEP = 5;

/** About how long he slept, going by when he set the alarm and when it went off. */
export function estimatedSleep(setAt: Date, alarmAt: Date, fallAsleepMin: number): number {
  const minutes = (alarmAt.getTime() - setAt.getTime()) / MINUTE - fallAsleepMin;
  return Math.max(0, Math.round(minutes / ESTIMATE_STEP) * ESTIMATE_STEP);
}

/** What to say beside a figure over several nights. null: Apple Health sent them all. */
export function estimateWords(estimated: number, nights: number): string | null {
  if (estimated === 0) return null;
  return estimated === nights ? "estimate" : "partly an estimate";
}

/** How far one time is after another: "15 min", "1h 10m". */
const gap = (minutes: number) => (minutes < 60 ? `${minutes} min` : formatSleep(minutes));

/**
 * Two alarms to choose from. Sleep starts once the fall-asleep time has passed. With a wake-up time: the
 * last whole cycle that ends by it and the next one. Without: five cycles and six. Real minutes are
 * counted, so a night with a clock change is an hour shorter or longer on the wall clock.
 */
export function bedtime({ now, wakeDate, wakeTime, firstClass, fallAsleepMin }: BedtimeInput): Bedtime {
  const sleepStart = Math.floor(now.getTime() / MINUTE) * MINUTE + fallAsleepMin * MINUTE;
  const cycle = CYCLE_MINUTES * MINUTE;
  const target = wakeTime === null ? null : dublinInstant(wakeDate, wakeTime).getTime();
  const classAt = firstClass === null ? null : dublinInstant(wakeDate, firstClass).getTime();

  const fitting = target === null ? null : Math.max(0, Math.floor((target - sleepStart) / cycle));
  const { hour } = dublinParts(now);
  const early = fitting === null ? hour >= NIGHT.to && hour < NIGHT.from : fitting > MOST_CYCLES;
  if (early) return { choices: [], prompt: tooEarly(wakeTime, firstClass, target ?? classAt, fallAsleepMin) };

  const choice = (at: number, cycles: number): AlarmChoice => {
    const instant = new Date(at);
    const { date, time } = wallTime(instant);
    const sleepMinutes = Math.max(0, Math.round((at - sleepStart) / MINUTE));
    const length = formatSleep(sleepMinutes);
    const afterClass = classAt !== null && at >= classAt;
    const late = target !== null && at > target && `${gap(Math.round((at - target) / MINUTE))} after ${wakeTime}`;
    const words = [`${time} · ${length}`, late, afterClass && `after your ${firstClass} class starts`].filter(Boolean).join(", ");
    return { at: instant, date, time, cycles, sleepMinutes, length, words, afterClass };
  };
  const after = (cycles: number) => choice(sleepStart + cycles * cycle, cycles);

  const first = fitting ?? GOOD_NIGHT_CYCLES;
  return {
    choices: [first === 0 ? choice(target!, 0) : after(first), after(first + 1)],
    prompt: wakeTime ? `Up by ${wakeTime}. Which alarm?` : firstClass ? `First class ${firstClass}. Which alarm?` : "Which alarm?",
  };
}

/** Too early to set an alarm: when to go to bed instead, if there's anything to work back from. */
function tooEarly(wakeTime: string | null, firstClass: string | null, target: number | null, fallAsleepMin: number): string {
  const start = "Too early to set an alarm.";
  // Working back from a class in the afternoon would say to go to bed at dawn.
  if (target === null || (wakeTime === null && firstClass! >= "12:00")) return `${start} There’s no wake-up time for that morning, so tap again when you go to bed.`;
  const good = GOOD_NIGHT_CYCLES * CYCLE_MINUTES;
  const { time } = wallTime(new Date(target - (good + fallAsleepMin) * MINUTE));
  return `${start} Be in bed by ${time} for ${formatSleep(good)} before ${wakeTime ?? `your ${firstClass} class`}.`;
}

/**
 * The next wake-up: the app day's own morning while its time is still to come (an early night
 * after 04:00), or while it's still night and it has none. Otherwise the morning after. time is null
 * when none is set.
 */
export function nextWake(now: Date, dayEndHour: number, timeFor: (date: string) => string | null): { date: string; time: string | null } {
  const day = dayFor(now, dayEndHour);
  const own = timeFor(day);
  if (own && dublinInstant(day, own).getTime() > now.getTime()) return { date: day, time: own };
  const { date, hour } = dublinParts(now);
  if (!own && date === day && hour < NIGHT.to) return { date: day, time: null };
  const next = addDays(day, 1);
  return { date: next, time: timeFor(next) };
}

/** The next time a wall-clock time comes round in Dublin, from now. */
export function nextAt(now: Date, time: string): Date {
  const today = dublinParts(now).date;
  const first = dublinInstant(today, time);
  return first.getTime() > now.getTime() ? first : dublinInstant(addDays(today, 1), time);
}
