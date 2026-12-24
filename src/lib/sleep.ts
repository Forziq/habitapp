// Sleep (§5): when to set the alarm so it goes off between 90-minute sleep cycles.
import { addDays, dayFor, dublinInstant, dublinParts } from "./day";

export const CYCLE_MINUTES = 90;
/** What a good night is worked out for. */
export const GOOD_NIGHT_CYCLES = 5;

export const SLEEP_DEFAULTS = { wake: "09:00", fallAsleepMin: 15, allowanceMin: 10 } as const;

/** Limits for the two settings, in minutes. */
export const FALL_ASLEEP_RANGE = { min: 0, max: 120 } as const;
export const ALLOWANCE_RANGE = { min: 0, max: 60 } as const;

export type BedtimeInput = {
  now: Date;
  /** The morning to wake up on, and when (Dublin). */
  wakeDate: string;
  wakeTime: string;
  fallAsleepMin: number;
  allowanceMin: number;
};

export type Bedtime = {
  wakeDate: string;
  wakeTime: string;
  alarmAt: Date;
  alarmDate: string;
  alarmTime: string;
  /** Whole cycles slept; 0 when not even one fits. */
  cycles: number;
  sleepMinutes: number;
  /** false: less than one cycle fits, so the alarm is the wake-up time itself. */
  fits: boolean;
  note: string | null;
  /** For Shortcuts: "Alarm 07:04 · 5 cycles · 7h 30m". */
  sentence: string;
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

/**
 * Sleep starts once the fall-asleep time has passed. The alarm goes off after the most whole cycles
 * that end no later than the target plus the allowance. Real minutes are counted, so a night with a
 * clock change is an hour shorter or longer on the wall clock.
 */
export function bedtime({ now, wakeDate, wakeTime, fallAsleepMin, allowanceMin }: BedtimeInput): Bedtime {
  const minute = Math.floor(now.getTime() / MINUTE) * MINUTE;
  const sleepStart = minute + fallAsleepMin * MINUTE;
  const target = dublinInstant(wakeDate, wakeTime).getTime();
  const cycles = Math.max(0, Math.floor((target + allowanceMin * MINUTE - sleepStart) / (CYCLE_MINUTES * MINUTE)));
  const fits = cycles > 0;
  const alarmAt = new Date(fits ? sleepStart + cycles * CYCLE_MINUTES * MINUTE : target);
  const sleepMinutes = fits ? cycles * CYCLE_MINUTES : Math.max(0, Math.round((target - sleepStart) / MINUTE));
  const alarm = wallTime(alarmAt);
  const count = fits ? `${cycles} ${cycles === 1 ? "cycle" : "cycles"}` : "under one cycle";
  return {
    wakeDate,
    wakeTime,
    alarmAt,
    alarmDate: alarm.date,
    alarmTime: alarm.time,
    cycles,
    sleepMinutes,
    fits,
    note: fits ? null : "Not enough time for a full 90-minute cycle, so the alarm is your wake-up time.",
    sentence: `Alarm ${alarm.time} · ${count} · ${formatSleep(sleepMinutes)}`,
  };
}

/**
 * The next wake-up: the app day's own morning while its time is still to come (an early night
 * after 04:00), otherwise the morning after. time is null when that day has no time and no default.
 */
export function nextWake(now: Date, dayEndHour: number, timeFor: (date: string) => string | null): { date: string; time: string | null } {
  const day = dayFor(now, dayEndHour);
  const own = timeFor(day);
  if (own && dublinInstant(day, own).getTime() > now.getTime()) return { date: day, time: own };
  const next = addDays(day, 1);
  return { date: next, time: timeFor(next) };
}

/** The next time a wall-clock time comes round in Dublin, from now. */
export function nextAt(now: Date, time: string): Date {
  const today = dublinParts(now).date;
  const first = dublinInstant(today, time);
  return first.getTime() > now.getTime() ? first : dublinInstant(addDays(today, 1), time);
}
