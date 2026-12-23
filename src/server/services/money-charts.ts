// What the Money page draws: the pace against last month, where it went, and six months side by side.
import { addMonths, monthRange, type CategoryItem } from "@/lib/money";
import { entriesBetween, firstEntryDate, type EntryItem } from "./money";
import { categoryItems } from "./money-categories";

const MONTHS_SHOWN = 6;
/** Last month is only something to compare with if its first week was written down. */
const COMPLETE_FROM_DAY = "07";

export type CategoryShare = {
  /** null: nobody has said yet. */
  category: CategoryItem | null;
  minor: number;
  /** By the same day last month. null: nothing to compare with. */
  before: number | null;
};
export type MonthBar = { month: string; expense: number; income: number };
export type MoneyCharts = {
  /** What had been spent by the end of each day. [0] is zero, [1] the first. */
  pace: number[];
  /** The same for the whole of last month. null: nothing to compare with. */
  paceBefore: number[] | null;
  /** The largest first. */
  categories: CategoryShare[];
  /** Oldest first, the month on show last. */
  months: MonthBar[];
};

const dayOf = (date: string) => Number(date.slice(8));
const spent = (entries: EntryItem[]) => entries.reduce((sum, entry) => (entry.kind === "expense" ? sum + entry.amountMinor : sum), 0);

function runningTotal(entries: EntryItem[], days: number): number[] {
  const total = [0];
  for (let day = 1; day <= days; day++) total.push(total[day - 1] + spent(entries.filter((entry) => dayOf(entry.date) === day)));
  return total;
}

/** One currency, of every list or one. */
export function moneyCharts({ month, today, currency, listId }: { month: string; today: string; currency: string; listId?: number }): MoneyCharts {
  const last = addMonths(month, -1);
  const months = Array.from({ length: MONTHS_SHOWN }, (_, index) => addMonths(month, index - MONTHS_SHOWN + 1));
  const all = entriesBetween({ from: `${months[0]}-01`, to: monthRange(month).to, listId }).filter((entry) => entry.currency === currency);
  const inMonth = (one: string) => all.filter((entry) => entry.date.startsWith(one));
  const now = inMonth(month);
  const before = inMonth(last);

  const monthEnd = dayOf(monthRange(month).to);
  // After midnight an entry can be on the calendar's day, one ahead of the app's.
  const until = month === today.slice(0, 7) ? Math.max(dayOf(today), ...now.map((entry) => dayOf(entry.date))) : monthEnd;
  const first = firstEntryDate();
  const comparable = first !== null && first <= `${last}-${COMPLETE_FROM_DAY}`;
  const beforeByNow = before.filter((entry) => until === monthEnd || dayOf(entry.date) <= until);

  return {
    pace: runningTotal(now, until),
    paceBefore: comparable ? runningTotal(before, dayOf(monthRange(last).to)) : null,
    categories: [...categoryItems(), null]
      .map((category) => {
        const of = (entries: EntryItem[]) => spent(entries.filter((entry) => entry.category === (category?.key ?? null)));
        return { category, minor: of(now), before: comparable ? of(beforeByNow) : null };
      })
      .filter((share) => share.minor > 0)
      .sort((a, b) => b.minor - a.minor),
    months: months.map((one) => {
      const entries = inMonth(one);
      const expense = spent(entries);
      return { month: one, expense, income: entries.reduce((sum, entry) => sum + entry.amountMinor, 0) - expense };
    }),
  };
}
