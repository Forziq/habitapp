// Money (§9): Egor's lists and the entries in them. Subscriptions are in subscriptions.ts, files in money-export.ts.
import { and, asc, desc, eq, gte, isNull, lte, max, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { moneyEntries, moneyLists, moneyShots, subscriptions } from "@/db/schema";
import { TONES, type Tone } from "@/lib/classes";
import { dayMonth } from "@/lib/dates";
import { addDays, daysBetween, dublinParts, type WeekStart } from "@/lib/day";
import { CURRENCIES, HOME_CURRENCY, MAX_AMOUNT_MINOR, MONEY_KINDS, formatEntry, formatMoney, mainCurrency, monthRange, monthWeeks, type MoneyKind } from "@/lib/money";
import { parseMoney } from "@/lib/trading";
import { invalid, notFound, parseInput } from "./errors";
import { currentDay } from "./settings";
import { calendarDate, defined, id, idList } from "./validation";

export type MoneyListItem = { id: number; name: string; colour: Tone; archived: boolean };
export type EntryItem = {
  id: number;
  kind: MoneyKind;
  amountMinor: number;
  currency: (typeof CURRENCIES)[number];
  date: string;
  note: string;
  listId: number;
  listName: string;
  listColour: Tone;
  /** Added by a subscription on its renewal day. */
  fromSubscription: boolean;
  /** Who read it off a screenshot. null: it wasn't. */
  readBy: "Claude" | "OpenRouter" | null;
};
export type Sum = { currency: string; expense: number; income: number };

/** Money as typed ("23.40", "€23,40") in cents. */
export const amount = z
  .union([z.string().max(30), z.number()])
  .transform((value, ctx) => {
    let minor: number | null = null;
    try {
      minor = parseMoney(value);
    } catch {
      // Too large to count: the same answer as below.
    }
    if (minor === null) ctx.addIssue({ code: "custom", message: "Type an amount, like 23.40." });
    else if (minor <= 0) ctx.addIssue({ code: "custom", message: "The amount must be above zero." });
    else if (minor > MAX_AMOUNT_MINOR) ctx.addIssue({ code: "custom", message: "That amount is too large." });
    return minor ?? 0;
  })
  .describe("Above zero, in whole units with up to two decimals: 23.40.");

// Lists --------------------------------------------------------------------------------------

const listInput = z.strictObject({
  name: z.string().trim().min(1, "Give the list a name.").max(40),
  colour: z.enum(TONES),
});
export type ListInput = z.input<typeof listInput>;

/** Active lists in Egor's order, then archived ones if asked for. */
export function moneyListItems(includeArchived = false): MoneyListItem[] {
  return getDb()
    .select({ id: moneyLists.id, name: moneyLists.name, colour: moneyLists.colour, archived: sql<boolean>`${moneyLists.archivedAt} is not null`.mapWith(Boolean) })
    .from(moneyLists)
    .where(includeArchived ? undefined : isNull(moneyLists.archivedAt))
    .orderBy(sql`${moneyLists.archivedAt} is not null`, asc(moneyLists.sortOrder), asc(moneyLists.id))
    .all();
}

export function requireMoneyList(listId: number, { active = false } = {}): MoneyListItem {
  const list = moneyListItems(true).find((one) => one.id === listId);
  if (!list) throw notFound("Unknown list.");
  if (active && list.archived) throw invalid(`${list.name} is archived.`);
  return list;
}

/** A list by its name, whatever its case. */
export function moneyListNamed(name: string, includeArchived = false): MoneyListItem {
  const lists = moneyListItems(includeArchived);
  const found = lists.find((list) => list.name.toLowerCase() === name.trim().toLowerCase());
  if (!found) throw invalid(`Unknown list “${name.trim()}”. Lists: ${lists.map((list) => list.name).join(", ")}.`);
  return found;
}

function requireFreeName(name: string, except?: number): void {
  const taken = moneyListItems(true).find((list) => list.id !== except && list.name.toLowerCase() === name.toLowerCase());
  if (taken) throw invalid(taken.archived ? `${taken.name} exists already, archived.` : `${taken.name} exists already.`);
}

export function createMoneyList(input: ListInput): { id: number } {
  const values = parseInput(listInput, input);
  requireFreeName(values.name);
  const db = getDb();
  const last = db.select({ value: max(moneyLists.sortOrder) }).from(moneyLists).get()?.value ?? 0;
  return db.insert(moneyLists).values({ ...values, sortOrder: last + 1 }).returning({ id: moneyLists.id }).get();
}

export function updateMoneyList(listId: number, input: ListInput): void {
  const values = parseInput(listInput, input);
  requireMoneyList(listId);
  requireFreeName(values.name, listId);
  getDb().update(moneyLists).set(values).where(eq(moneyLists.id, listId)).run();
}

export function reorderMoneyLists(ids: number[]): void {
  const order = parseInput(idList, ids);
  getDb().transaction((tx) => {
    order.forEach((listId, index) => tx.update(moneyLists).set({ sortOrder: index + 1 }).where(eq(moneyLists.id, listId)).run());
  });
}

/** Archiving hides a list from the pickers and keeps what is in it. */
export function archiveMoneyList(listId: number, archived: boolean): void {
  const list = requireMoneyList(listId);
  if (archived && !list.archived) {
    if (moneyListItems().length === 1) throw invalid("Keep at least one list.");
    const renewing = getDb()
      .select({ name: subscriptions.name })
      .from(subscriptions)
      .where(and(eq(subscriptions.listId, listId), isNull(subscriptions.deletedAt)))
      .get();
    if (renewing) throw invalid(`${renewing.name} still renews in this list. Move it to another one first.`);
  }
  getDb().update(moneyLists).set({ archivedAt: archived ? new Date() : null }).where(eq(moneyLists.id, listId)).run();
}

// Entries ------------------------------------------------------------------------------------

const noteText = z.string().trim().max(200, "Keep the note under 200 characters.");

export const entryInput = z.strictObject({
  kind: z.enum(MONEY_KINDS),
  amount,
  currency: z.enum(CURRENCIES),
  listId: id,
  date: calendarDate,
  note: noteText,
});
export type EntryInput = z.input<typeof entryInput>;

/** The latest day an entry can have: today, by the app's day or the calendar's. */
export function latestDate(): string {
  const today = currentDay();
  const calendar = dublinParts(new Date()).date;
  return calendar > today ? calendar : today;
}

function requirePast(date: string): void {
  if (date > latestDate()) throw invalid("That day hasn't come yet.");
}

const entryColumns = {
  id: moneyEntries.id,
  kind: moneyEntries.kind,
  amountMinor: moneyEntries.amountMinor,
  currency: moneyEntries.currency,
  date: moneyEntries.date,
  note: moneyEntries.note,
  listId: moneyEntries.listId,
  listName: moneyLists.name,
  listColour: moneyLists.colour,
  fromSubscription: sql<boolean>`${moneyEntries.subscriptionId} is not null`.mapWith(Boolean),
  readBy: sql<EntryItem["readBy"]>`case when ${moneyShots.id} is null then null when ${moneyShots.model} is null then 'Claude' else 'OpenRouter' end`,
};

type EntryFilter = { from: string; to: string; listId?: number; kind?: MoneyKind; note?: string; limit?: number };

const isLive = isNull(moneyEntries.deletedAt);

/** Entries in a range, newest first. */
export function entriesBetween({ from, to, listId, kind, note, limit = -1 }: EntryFilter): EntryItem[] {
  const where: (SQL | undefined)[] = [isLive, gte(moneyEntries.date, from), lte(moneyEntries.date, to)];
  if (listId !== undefined) where.push(eq(moneyEntries.listId, listId));
  if (kind !== undefined) where.push(eq(moneyEntries.kind, kind));
  if (note !== undefined) where.push(sql`instr(lower(${moneyEntries.note}), lower(${note})) > 0`);
  return getDb()
    .select(entryColumns)
    .from(moneyEntries)
    .innerJoin(moneyLists, eq(moneyLists.id, moneyEntries.listId))
    .leftJoin(moneyShots, eq(moneyShots.id, moneyEntries.shotId))
    .where(and(...where))
    .orderBy(desc(moneyEntries.date), desc(moneyEntries.id))
    .limit(limit)
    .all();
}

export function getEntry(entryId: number): EntryItem {
  const entry = getDb()
    .select(entryColumns)
    .from(moneyEntries)
    .innerJoin(moneyLists, eq(moneyLists.id, moneyEntries.listId))
    .leftJoin(moneyShots, eq(moneyShots.id, moneyEntries.shotId))
    .where(and(eq(moneyEntries.id, entryId), isLive))
    .get();
  if (!entry) throw notFound("Unknown entry.");
  return entry;
}

/** shotId: the screenshot it was read from. */
export function createEntry(input: EntryInput, shotId: number | null = null): EntryItem {
  const { amount: amountMinor, ...values } = parseInput(entryInput, input);
  requireMoneyList(values.listId, { active: true });
  requirePast(values.date);
  const { id: entryId } = getDb().insert(moneyEntries).values({ ...values, amountMinor, shotId, updatedAt: new Date() }).returning({ id: moneyEntries.id }).get();
  return getEntry(entryId);
}

export function updateEntry(entryId: number, input: EntryInput): void {
  const { amount: amountMinor, ...values } = parseInput(entryInput, input);
  const before = getEntry(entryId);
  // An entry may stay in its list after that was archived.
  requireMoneyList(values.listId, { active: values.listId !== before.listId });
  requirePast(values.date);
  getDb().update(moneyEntries).set({ ...values, amountMinor, updatedAt: new Date() }).where(eq(moneyEntries.id, entryId)).run();
}

export function deleteEntry(entryId: number): void {
  getEntry(entryId);
  getDb().update(moneyEntries).set({ deletedAt: new Date() }).where(eq(moneyEntries.id, entryId)).run();
}

export function restoreEntry(entryId: number): void {
  const changed = getDb().update(moneyEntries).set({ deletedAt: null }).where(eq(moneyEntries.id, entryId)).run();
  if (changed.changes === 0) throw notFound("Unknown entry.");
}

/** The list the last entry by hand went to, so the usual one is picked already. */
export function usualListId(): number {
  const lists = moneyListItems();
  const last = getDb()
    .select({ listId: moneyEntries.listId })
    .from(moneyEntries)
    .innerJoin(moneyLists, eq(moneyLists.id, moneyEntries.listId))
    .where(and(isLive, isNull(moneyEntries.subscriptionId), isNull(moneyEntries.shotId), isNull(moneyLists.archivedAt)))
    .orderBy(desc(moneyEntries.id))
    .limit(1)
    .get();
  return last?.listId ?? lists[0].id;
}

// Totals -------------------------------------------------------------------------------------

/** What was spent and came in per currency. They are never added together. */
export function sumEntries(entries: Pick<EntryItem, "kind" | "amountMinor" | "currency">[]): Sum[] {
  const sums = new Map<string, Sum>();
  for (const { kind, amountMinor, currency } of entries) {
    const sum = sums.get(currency) ?? { currency, expense: 0, income: 0 };
    sum[kind] += amountMinor;
    sums.set(currency, sum);
  }
  return [...sums.values()].sort((a, b) => CURRENCIES.indexOf(a.currency as (typeof CURRENCIES)[number]) - CURRENCIES.indexOf(b.currency as (typeof CURRENCIES)[number]));
}

export type Share = { key: string; name: string; colour: Tone | null; minor: number };

/** Where it went: by list, or by note inside one list. The largest first. */
function shares(entries: EntryItem[], currency: string, byNote: boolean): Share[] {
  const found = new Map<string, Share>();
  for (const entry of entries) {
    if (entry.kind !== "expense" || entry.currency !== currency) continue;
    const key = byNote ? entry.note.toLowerCase() : String(entry.listId);
    const share = found.get(key) ?? { key, name: byNote ? entry.note || "No note" : entry.listName, colour: byNote ? null : entry.listColour, minor: 0 };
    share.minor += entry.amountMinor;
    found.set(key, share);
  }
  return [...found.values()].sort((a, b) => b.minor - a.minor);
}

/** One month, of every list or of one. */
export function moneyMonth(month: string, weekStart: WeekStart, listId?: number) {
  const range = monthRange(month);
  const entries = entriesBetween({ ...range, listId });
  const sums = sumEntries(entries);
  const currency = mainCurrency(sums);
  const spentOn = (from: string, to: string) =>
    entries.reduce((sum, one) => (one.kind === "expense" && one.currency === currency && one.date >= from && one.date <= to ? sum + one.amountMinor : sum), 0);
  return {
    entries,
    currency,
    total: sums.find((sum) => sum.currency === currency) ?? { currency, expense: 0, income: 0 },
    others: sums.filter((sum) => sum.currency !== currency),
    weeks: monthWeeks(month, weekStart).map((week) => ({ ...week, minor: spentOn(week.from, week.to) })),
    shares: shares(entries, currency, listId !== undefined),
  };
}

/** Whether Egor uses Money at all: until then the cockpit doesn't mention it. */
export function moneyInUse(): boolean {
  const db = getDb();
  return (
    !!db.select({ id: moneyEntries.id }).from(moneyEntries).where(isLive).limit(1).get() ||
    !!db.select({ id: subscriptions.id }).from(subscriptions).where(isNull(subscriptions.deletedAt)).limit(1).get()
  );
}

const USUAL_DAYS = 30;
/** Fewer days than this say nothing about a usual one. */
const USUAL_FROM = 7;

/** Today's spending, and what an average day of the last 30 came to: the ring's whole. */
export function spentToday(today = currentDay()) {
  const entries = entriesBetween({ from: today, to: today, kind: "expense" });
  const sums = sumEntries(entries);
  const currency = mainCurrency(sums);
  const first = getDb().select({ date: sql<string | null>`min(${moneyEntries.date})` }).from(moneyEntries).where(isLive).get()?.date ?? today;
  const from = first > addDays(today, -USUAL_DAYS) ? first : addDays(today, -USUAL_DAYS);
  const days = daysBetween(from, today);
  const before = sumEntries(entriesBetween({ from, to: addDays(today, -1), kind: "expense" })).find((sum) => sum.currency === currency)?.expense ?? 0;
  return {
    active: moneyInUse(),
    currency,
    minor: sums.find((sum) => sum.currency === currency)?.expense ?? 0,
    others: sums.filter((sum) => sum.currency !== currency),
    entries: entries.length,
    usualMinor: days >= USUAL_FROM && before > 0 ? Math.round(before / days) : null,
  };
}
export type SpentToday = ReturnType<typeof spentToday>;

// For Claude and Shortcuts: lists by name, and compact rows ----------------------------------

export const namedEntryInput = z.strictObject({
  amount,
  kind: z.enum(MONEY_KINDS).default("expense"),
  list: z.string().max(60).optional().describe("A list's name, see money_summary. Default: the list used last."),
  date: calendarDate.optional().describe("Default: today. Not in the future."),
  note: noteText.default("").describe("What it was, in a word or two."),
  currency: z.enum(CURRENCIES).default(HOME_CURRENCY),
});

export function createNamedEntry({ amount: minor, list, date, ...rest }: z.output<typeof namedEntryInput>, shotId: number | null = null): EntryItem {
  return createEntry({ ...rest, amount: minor / 100, listId: list === undefined ? usualListId() : moneyListNamed(list).id, date: date ?? currentDay() }, shotId);
}

/** "2 Dec: €23.40 Groceries (Personal)" */
export function entryLine(entry: EntryItem): string {
  return `${dayMonth(entry.date)}: ${[formatEntry(entry.kind, entry.amountMinor, entry.currency), entry.note].filter(Boolean).join(" ")} (${entry.listName})`;
}

const rangeShape = {
  from: calendarDate.optional().describe("Default: the first of this month."),
  to: calendarDate.optional().describe("Default: today."),
  list: z.string().max(60).optional().describe("Only this list, by name."),
};
export const entryFilter = z.strictObject({
  ...rangeShape,
  kind: z.enum(MONEY_KINDS).optional(),
  search: z.string().trim().min(1).max(100).optional().describe("Words in the note."),
  limit: z.number().int().min(1).max(200).default(50),
});
export const summaryFilter = z.strictObject(rangeShape);

/** The range asked for, this month so far if none was. */
export function moneyRange({ from, to }: { from?: string; to?: string }): { from: string; to: string } {
  const end = to ?? currentDay();
  const range = { from: from ?? `${end.slice(0, 7)}-01`, to: end };
  if (range.from > range.to) throw invalid("The range ends before it starts.");
  return range;
}

export function listEntryLines({ list, search, limit, kind, ...asked }: z.output<typeof entryFilter>) {
  const range = moneyRange(asked);
  const found = entriesBetween({ ...range, ...defined({ kind, note: search, listId: list === undefined ? undefined : moneyListNamed(list, true).id }), limit: limit + 1 });
  return { ...range, entries: found.slice(0, limit).map((entry) => ({ id: entry.id, line: entryLine(entry) })), more: found.length > limit };
}

/** Totals of a range per currency, written out, with the lists in each. */
export function summariseMoney({ list, ...asked }: z.output<typeof summaryFilter>) {
  const range = moneyRange(asked);
  const listId = list === undefined ? undefined : moneyListNamed(list, true).id;
  const entries = entriesBetween({ ...range, ...defined({ listId }) });
  const write = ({ currency, expense, income }: Sum) => ({ spent: formatMoney(expense, currency), cameIn: formatMoney(income, currency), net: formatMoney(income - expense, currency) });
  const lists = moneyListItems(true);
  return {
    ...range,
    totals: sumEntries(entries).map((sum) => ({ currency: sum.currency, ...write(sum) })),
    lists: lists
      .filter((one) => (listId === undefined ? !one.archived || entries.some((entry) => entry.listId === one.id) : one.id === listId))
      .map((one) => ({ name: one.name, totals: sumEntries(entries.filter((entry) => entry.listId === one.id)).map((sum) => ({ currency: sum.currency, ...write(sum) })) })),
  };
}
