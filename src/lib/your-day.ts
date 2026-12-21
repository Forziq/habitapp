// "Your day" on the cockpit (§3): what's on today as pills on a time axis.
import { tzOffset } from "@date-fns/tz";
import { TIME_ZONE, dublinInstant, type DayClock } from "./day";
import { FALL_ASLEEP_RANGE, CYCLE_MINUTES } from "./sleep";

/** Each state also differs by shape or icon, not only by colour. */
export type PillState = "past" | "done" | "current" | "planned" | "trading" | "neutral";

export type DayPill = {
  key: string;
  label: string;
  /** Minutes on the day's axis: 07:00 is 420, 01:00 after midnight is 1500. */
  start: number;
  end: number;
  state: PillState;
  lane: number;
  /** "09:00 to 11:00", for screen readers. */
  times: string;
};

export type YourDay = {
  /** Whole hours the axis runs between: 7 to 24 unless something falls outside. */
  from: number;
  to: number;
  lanes: number;
  pills: DayPill[];
};

export type DayInput = {
  clock: Pick<DayClock, "time">;
  dayEndHour: number;
  /** Today's wake-up time. */
  wake: string | null;
  /** When to be asleep for five cycles before the next wake-up. */
  sleep: string | null;
  /** Classes and timed calendar events. start null: it began before today; end null: it ends after. */
  events: { key: string; label: string; start: string | null; end: string | null }[];
  /** Tasks and habits with a time. now: the task on the Now card. */
  items: { key: string; label: string; time: string; done: boolean; now?: boolean }[];
  /** A focus session that's running. */
  focus: { label: string; start: string; end: string } | null;
  /** When New York opens, on a trading day. */
  tradingOpen: string | null;
};

const FIRST_HOUR = 7;
const LAST_HOUR = 24;
const MIN_LANES = 2;
/** How long a pill without an end is drawn. */
const ITEM_MINUTES = 30;
const TRADING_MINUTES = 90;
/** Room a label needs, in minutes at the tightest scale the strip uses (50 px an hour): its letters, padding and tick, cut at 160 px. */
const labelMinutes = (label: string) => Math.min(192, label.length * 7.7 + 27);

const text = (minutes: number) => `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** Minutes on the axis. Times before the day-end hour belong to the night after. */
export function axisMinutes(time: string, dayEndHour: number): number {
  const [hour, minute] = time.split(":").map(Number);
  return (hour < dayEndHour ? hour + 24 : hour) * 60 + minute;
}

/** The latest bedtime that leaves five whole cycles before the wake-up, HH:MM. */
export function sleepBy(wake: string, fallAsleepMin: number, cycles = 5): string {
  const [hour, minute] = wake.split(":").map(Number);
  const asleep = Math.min(FALL_ASLEEP_RANGE.max, Math.max(FALL_ASLEEP_RANGE.min, fallAsleepMin));
  return text((hour * 60 + minute - cycles * CYCLE_MINUTES - asleep + 2880) % 1440);
}

/** Minutes Dublin is ahead of New York when both are on winter time, or both on summer time. */
const USUAL_GAP = 300;

/** When New York opens on a day, in Dublin time: an hour before the usual time while only one side has changed its clocks. */
export function newYorkOpen(date: string, usual: string): string {
  const instant = dublinInstant(date, usual);
  const gap = tzOffset(TIME_ZONE, instant) - tzOffset("America/New_York", instant);
  const [hour, minute] = usual.split(":").map(Number);
  return text((hour * 60 + minute + gap - USUAL_GAP + 1440) % 1440);
}

/** Puts every pill in the first lane where its label doesn't run into the one before. */
function inLanes(pills: Omit<DayPill, "lane">[]): DayPill[] {
  const free: number[] = [];
  return [...pills]
    .sort((a, b) => a.start - b.start || a.end - b.end)
    .map((pill) => {
      const found = free.findIndex((until) => until <= pill.start);
      const lane = found === -1 ? free.length : found;
      free[lane] = Math.max(pill.end, pill.start + labelMinutes(pill.label));
      return { ...pill, lane };
    });
}

export function yourDay({ clock, dayEndHour, wake, sleep, events, items, focus, tradingOpen }: DayInput): YourDay {
  const at = (time: string) => axisMinutes(time, dayEndHour);
  const now = at(clock.time);
  const pills: Omit<DayPill, "lane">[] = [];
  const add = (key: string, label: string, start: number, end: number, state: PillState, times = `${text(start)} to ${text(end)}`) =>
    pills.push({ key, label, start, end: Math.max(end, start + 1), state, times });
  /** Things that happen by themselves: over, on now, or still to come. */
  const passing = (start: number, end: number, later: PillState = "neutral"): PillState => (end <= now ? "past" : start <= now && later === "neutral" ? "current" : later);

  if (wake) add("wake", "Wake", at(wake), at(wake) + ITEM_MINUTES, at(wake) <= now ? "past" : "neutral", `at ${wake}`);
  for (const { key, label, start, end } of events) {
    const from = start === null ? dayEndHour * 60 : at(start);
    // Ending at midnight, or on a later day, is the end of this one.
    const until = end === null || end === "00:00" ? LAST_HOUR * 60 : at(end);
    add(key, label, from, until, passing(from, until));
  }
  for (const { key, label, time, done, now: current } of items) {
    const start = at(time);
    add(key, label, start, start + ITEM_MINUTES, done ? "done" : current ? "current" : "planned", `at ${time}`);
  }
  if (focus) add("focus", focus.label, at(focus.start), at(focus.end), "current");
  if (tradingOpen) {
    const start = at(tradingOpen);
    add("trading", "NY open", start, start + TRADING_MINUTES, passing(start, start + TRADING_MINUTES, "trading"));
  }
  if (sleep) add("sleep", "Sleep", at(sleep), at(sleep) + 60, "neutral", `by ${sleep}`);

  const placed = inLanes(pills);
  const hours = (minutes: number) => minutes / 60;
  return {
    from: Math.max(dayEndHour, Math.min(FIRST_HOUR, Math.floor(hours(now)), ...placed.map((p) => Math.floor(hours(p.start))))),
    to: Math.min(24 + dayEndHour, Math.max(LAST_HOUR, Math.ceil(hours(now)), ...placed.map((p) => Math.ceil(hours(p.end))))),
    lanes: Math.max(MIN_LANES, ...placed.map((p) => p.lane + 1)),
    pills: placed,
  };
}
