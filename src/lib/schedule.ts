import type { DayClock } from "./day";

export type Moment = "past" | "now" | "later";

/** Whether something on a day has been, is on, or is still to come. All-day things are never "now". */
export function momentOf(item: { date: string; start: string | null; end: string | null }, today: string, clock: DayClock): Moment {
  if (item.date !== today) return item.date < today ? "past" : "later";
  if (item.start === null && item.end === null) return "later";
  // After midnight the app's day goes on, but everything in it has been.
  if (clock.pastMidnight || (item.end !== null && item.end !== "00:00" && item.end <= clock.time)) return "past";
  return (item.start ?? "00:00") <= clock.time ? "now" : "later";
}
