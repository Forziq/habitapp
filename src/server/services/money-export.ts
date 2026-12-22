// One list over a range of dates, ready to hand to an accountant: every entry as CSV, or the totals as a PDF.
import { z } from "zod";
import { daysBetween } from "@/lib/day";
import { minorToDecimal } from "@/lib/trading";
import { invalid, parseInput } from "./errors";
import { entriesBetween, requireMoneyList, sumEntries, type EntryItem, type Sum } from "./money";
import { calendarDate, id } from "./validation";

export const EXPORT_FORMATS = ["csv", "pdf"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export const exportInput = z.object({ listId: id, from: calendarDate, to: calendarDate });
export type ExportInput = z.output<typeof exportInput>;

export type MonthSum = Omit<Sum, "currency"> & { month: string };
export type MoneyExport = {
  list: { id: number; name: string };
  from: string;
  to: string;
  /** Oldest first. */
  entries: EntryItem[];
  /** Per currency, never added together. */
  totals: (Sum & { months: MonthSum[] })[];
};

const MOST_DAYS = 3660;

export function moneyExport(input: ExportInput): MoneyExport {
  const { listId, from, to } = parseInput(exportInput, input);
  if (from > to) throw invalid("The range ends before it starts.");
  if (daysBetween(from, to) > MOST_DAYS) throw invalid("Choose ten years at most.");
  const { name } = requireMoneyList(listId);
  const entries = entriesBetween({ from, to, listId }).reverse();
  return {
    list: { id: listId, name },
    from,
    to,
    entries,
    totals: sumEntries(entries).map((sum) => ({ ...sum, months: byMonth(entries.filter((entry) => entry.currency === sum.currency)) })),
  };
}

function byMonth(entries: EntryItem[]): MonthSum[] {
  const months = new Map<string, MonthSum>();
  for (const { date, kind, amountMinor } of entries) {
    const key = date.slice(0, 7);
    const month = months.get(key) ?? { month: key, expense: 0, income: 0 };
    month[kind] += amountMinor;
    months.set(key, month);
  }
  return [...months.values()];
}

/** Quoted where needed. A spreadsheet would run a text that starts like a formula, so that gets an apostrophe. */
function cell(text: string): string {
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function moneyCsv({ list, entries }: MoneyExport): string {
  const rows = entries.map((entry) => {
    const value = minorToDecimal(entry.amountMinor, entry.currency);
    return [entry.date, cell(entry.note), cell(list.name), entry.kind === "income" ? value : "", entry.kind === "expense" ? value : "", entry.currency].join(",");
  });
  return `${["Date,Description,List,Income,Expense,Currency", ...rows].join("\r\n")}\r\n`;
}

/** "personal-2026-01-01-to-2026-12-31.csv" */
export function exportFileName({ list, from, to }: Pick<MoneyExport, "list" | "from" | "to">, format: ExportFormat): string {
  const name = list.name.normalize("NFD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").toLowerCase() || "money";
  return `${name}-${from}-to-${to}.${format}`;
}
