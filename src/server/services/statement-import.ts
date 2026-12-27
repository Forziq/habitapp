// A bank statement into Money. The app reads the file itself and never stores it: only the entries
// Egor picks are kept. Payments that are written down already are found and left out.
import { and, between, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { moneyEntries } from "@/db/schema";
import { addDays, daysBetween } from "@/lib/day";
import { CURRENCIES, type MoneyKind } from "@/lib/money";
import { readStatement, StatementError, type LeftOut, type Statement, type StatementProblem, type StatementRow } from "@/lib/statement";
import { invalid, notFound, parseInput } from "./errors";
import { entriesBetween, latestDate, moneyListNamed, requireMoneyList, usualCategories, type EntryItem } from "./money";
import { categoryItems, categoryNamed } from "./money-categories";
import { currentDayEndHour } from "./settings";
import { id } from "./validation";

const MAX_CSV_CHARS = 5_000_000;
const MAX_ROWS = 5000;

const csvText = z.string().min(1, "The file is empty.").max(MAX_CSV_CHARS, "The file is over 5 MB.").describe("The statement as CSV text, with a header row.");
const rowNumbers = z.array(z.number().int().min(2)).min(1, "Pick at least one payment.").max(MAX_ROWS);

export type StatementLine = {
  /** As in a spreadsheet: the header is row 1. */
  row: number;
  date: string;
  kind: MoneyKind;
  amountMinor: number;
  currency: string;
  note: string;
  list: string | null;
  category: string | null;
  profit: boolean | null;
  /** Why it isn't picked. recorded: it's in Money already. */
  leftOut: LeftOut | "recorded" | null;
};
export type StatementPreview = { lines: StatementLine[]; problems: StatementProblem[] };

/** What the new expenses say they were for that isn't a category here. A bank's own have other names, and are passed over. */
export function unknownCategories(lines: StatementLine[]): string[] {
  const items = categoryItems();
  const names = lines.flatMap(({ kind, leftOut, category }) => (kind === "expense" && leftOut === null && category && !categoryNamed(category, items) ? [category.trim()] : []));
  return [...new Map(names.map((name) => [name.toLowerCase(), name])).values()];
}

/** How far apart the same payment's days may be: a subscription is entered on its renewal day, the bank can be later. */
const DAYS_APART = { byHand: 1, subscription: 4 };

function read(csv: string): Statement {
  let statement: Statement;
  try {
    statement = readStatement(parseInput(csvText, csv), currentDayEndHour());
  } catch (error) {
    if (error instanceof StatementError) throw invalid(error.message);
    throw error;
  }
  if (statement.rows.length + statement.problems.length > MAX_ROWS) throw invalid(`At most ${MAX_ROWS} rows at a time. Export a shorter period.`);
  const latest = latestDate();
  const early = statement.rows.filter((row) => row.date > latest).map(({ row }) => ({ row, error: "That day hasn’t come yet." }));
  return { rows: statement.rows.filter((row) => row.date <= latest), problems: [...statement.problems, ...early] };
}

/** Rows that are in Money already. Each entry answers for one row, so a second coffee at the same price still counts. */
function recordedRows(rows: StatementRow[]): Set<number> {
  if (rows.length === 0) return new Set();
  const days = rows.map((row) => row.date).sort();
  const reach = DAYS_APART.subscription;
  const keyOf = (one: Pick<EntryItem | StatementRow, "kind" | "currency" | "amountMinor">) => `${one.kind} ${one.currency} ${one.amountMinor}`;
  const entries = new Map<string, EntryItem[]>();
  for (const entry of entriesBetween({ from: addDays(days[0], -reach), to: addDays(days[days.length - 1], reach) })) {
    entries.set(keyOf(entry), [...(entries.get(keyOf(entry)) ?? []), entry]);
  }
  const found = new Set<number>();
  // The same day first, so a neighbour doesn't take an entry that fits another row better.
  for (let apart = 0; apart <= reach; apart++) {
    for (const row of rows) {
      if (found.has(row.row)) continue;
      const same = entries.get(keyOf(row));
      const at = same?.findIndex((entry) => Math.abs(daysBetween(entry.date, row.date)) === apart && apart <= (entry.fromSubscription ? DAYS_APART.subscription : DAYS_APART.byHand)) ?? -1;
      if (at === -1) continue;
      same!.splice(at, 1);
      found.add(row.row);
    }
  }
  return found;
}

function check(csv: string): StatementPreview {
  const { rows, problems } = read(csv);
  const recorded = recordedRows(rows.filter((row) => row.leftOut === null));
  const lines = rows.map((row): StatementLine => ({ ...row, leftOut: row.leftOut ?? (recorded.has(row.row) ? "recorded" : null) }));
  return { lines: lines.sort((a, b) => b.date.localeCompare(a.date) || a.row - b.row), problems };
}

/** What a statement would add, newest first. Saves nothing. */
export function previewStatement(csv: string): StatementPreview {
  return check(csv);
}

export const statementInput = z.strictObject({
  csv: csvText,
  listId: id,
  /** Left out: every row that isn't left out by itself. */
  rows: rowNumbers.optional(),
});
export type StatementInput = z.input<typeof statementInput>;

/**
 * Adds the picked rows to one list, all or nothing. Returns the new entries, for taking them out again.
 * byColumn: a row whose list column says so goes in that list instead (for Claude, who fills it in).
 */
export function importStatement(input: StatementInput, { byColumn = false } = {}): { ids: number[] } {
  const { csv, listId, rows } = parseInput(statementInput, input);
  requireMoneyList(listId, { active: true });
  return getDb().transaction((tx) => {
    const { lines } = check(csv);
    const wanted = rows && new Set(rows);
    const picked = lines.filter((line) => (wanted ? wanted.has(line.row) : line.leftOut === null));
    if (wanted && picked.length !== wanted.size) throw invalid("Some of those rows aren’t in the file.");
    if (picked.length === 0) throw invalid("There’s nothing new in this statement.");
    const items = categoryItems();
    const known = usualCategories();
    const categoryFor = (note: string, named: string | null) => {
      const shop = note.trim().toLowerCase();
      const category = (named ? categoryNamed(named, items)?.key : undefined) ?? known.get(shop) ?? null;
      if (shop && category) known.set(shop, category);
      return category;
    };
    // Oldest first, so the newest payment also has the newest entry.
    const ids = picked.toReversed().map(({ row, date, kind, amountMinor, currency, note, list, category, profit }) => {
      const money = CURRENCIES.find((one) => one === currency);
      if (!money || amountMinor === 0) throw invalid(`Row ${row} can’t be an entry.`);
      return tx.insert(moneyEntries).values({ listId: byColumn && list ? moneyListNamed(list).id : listId, kind, amountMinor, currency: money, date, note, category: kind === "income" ? null : categoryFor(note, category), ...(byColumn && profit !== null && { profit, profitBy: "claude" as const }), updatedAt: new Date() }).returning({ id: moneyEntries.id }).get().id;
    });
    return { ids };
  });
}

/** Takes an import out again. */
export function removeImported(ids: number[]): void {
  const wanted = parseInput(z.array(id).min(1).max(MAX_ROWS), ids);
  getDb().transaction((tx) => {
    for (let i = 0; i < wanted.length; i += 500) {
      tx.update(moneyEntries).set({ deletedAt: new Date() }).where(and(inArray(moneyEntries.id, wanted.slice(i, i + 500)), isNull(moneyEntries.deletedAt))).run();
    }
  });
}

/** The same for Claude: one entry, or all of an import by its first and last id. */
export function removeEntryRange(fromId: number, toId: number): number {
  if (toId < fromId) throw invalid("toId is before fromId.");
  const { changes } = getDb().update(moneyEntries).set({ deletedAt: new Date() }).where(and(between(moneyEntries.id, fromId, toId), isNull(moneyEntries.deletedAt))).run();
  if (changes === 0) throw notFound("There are no such entries.");
  return changes;
}
