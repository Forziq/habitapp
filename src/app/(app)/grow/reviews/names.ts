import { dayMonth, dayMonthLong, monthName } from "@/lib/dates";
import type { ReviewKind } from "@/lib/reviews";

/** The year, once it isn't this one any more. */
const year = (to: string, today: string) => (to.slice(0, 4) < today.slice(0, 4) ? ` ${to.slice(0, 4)}` : "");

/** "21 to 27 December", or "28 December to 3 January". */
export function weekName(from: string, to: string, today: string): string {
  return `${from.slice(0, 7) === to.slice(0, 7) ? Number(from.slice(8)) : dayMonthLong(from)} to ${dayMonthLong(to)}${year(to, today)}`;
}

/** The same in a row: "28 Dec to 3 Jan". */
function shortWeekName(from: string, to: string, today: string): string {
  return `${from.slice(0, 7) === to.slice(0, 7) ? Number(from.slice(8)) : dayMonth(from)} to ${dayMonth(to)}${year(to, today)}`;
}

export function reviewName({ kind, from, to }: { kind: ReviewKind; from: string; to: string }, today: string): string {
  return kind === "month" ? monthName(from.slice(0, 7), today) : shortWeekName(from, to, today);
}
