// Money (§9): Egor's lists and the entries in them. Subscriptions are in subscriptions.ts, files in money-export.ts.
import { and, asc, desc, eq, gte, isNotNull, isNull, lte, max, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { moneyCategories, moneyEntries, moneyLists, moneyShots, subscriptions } from "@/db/schema";
import { TONES, type Tone } from "@/lib/classes";
import { dayMonth } from "@/lib/dates";
import { addDays, daysBetween, dublinParts } from "@/lib/day";
import { CURRENCIES, HOME_CURRENCY, MAX_AMOUNT_MINOR, MONEY_KINDS, formatEntry, formatMoney, mainCurrency, monthRange, type CategoryIconName, type MoneyKind, type ProfitBy } from "@/lib/money";
import { parseMoney } from "@/lib/trading";
import { invalid, notFound, parseInput } from "./errors";
import { categoryItems, NO_CATEGORY_FILTER, requireCategory } from "./money-categories";
import { currentDay } from "./settings";
import { calendarDate, defined, id, idList } from "./validation";

export type MoneyListItem = { id: number; name: string; colour: Tone; archived: boolean; countsAsProfit: boolean };
export type EntryItem = {
  id: number;
  kind: MoneyKind;
  amountMinor: number;
  currency: (typeof CURRENCIES)[number];
  date: string;
  note: string;
  /** What an expense was for: the key of a category. null: nobody has said, or it came in. */
  category: string | null;
  categoryName: string | null;
  categoryIcon: CategoryIconName | null;
  listId: number;
  listName: string;
  listColour: Tone;
  /** Added by a subscription on its renewal day. */
  fromSubscription: boolean;
  /** Part of the profit: as its list says, unless someone said otherwise. */
  profit: boolean;
  /** Who said so for this entry. null: it goes by its list. */
  profitBy: ProfitBy | null;
  /** Who read it off a screenshot. null: it wasn't. */
  readBy: "Claude" | null;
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
  countsAsProfit: z.boolean().optional(),
});
export type ListInput = z.input<typeof listInput>;

/** Active lists in Egor's order, then archived ones if asked for. */
export function moneyListItems(includeArchived = false): MoneyListItem[] {
  return getDb()
    .select({ id: moneyLists.id, name: moneyLists.name, colour: moneyLists.colour, countsAsProfit: moneyLists.countsAsProfit, archived: sql<boolean>`${moneyLists.archivedAt} is not null`.mapWith(Boolean) })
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

/** Looked up by requireCategory. */
const categoryText = z.string().trim().min(1).max(60);
const noteText = z.string().trim().max(200, "Keep the note under 200 characters.");

export const entryInput = z.strictObject({
  kind: z.enum(MONEY_KINDS),
  amount,
  currency: z.enum(CURRENCIES),
  listId: id,
  date: calendarDate,
  note: noteText,
  /** Left out: what the same note had last time. null: none. */
  category: categoryText.nullable().optional(),
  /** Left out: as it was, and on a new entry as its list says. null: as its list says again. */
  profit: z.boolean().nullable().optional(),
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
  category: moneyEntries.category,
  categoryName: moneyCategories.name,
  categoryIcon: moneyCategories.icon,
  listId: moneyEntries.listId,
  listName: moneyLists.name,
  listColour: moneyLists.colour,
  profit: sql<boolean>`coalesce(${moneyEntries.profit}, ${moneyLists.countsAsProfit})`.mapWith(Boolean),
  profitBy: moneyEntries.profitBy,
  fromSubscription: sql<boolean>`${moneyEntries.subscriptionId} is not null`.mapWith(Boolean),
  readBy: sql<EntryItem["readBy"]>`case when ${moneyShots.id} is null then null else 'Claude' end`,
};

type EntryFilter = { from: string; to: string; listId?: number; kind?: MoneyKind; note?: string; /** A key. none: expenses without one. */ category?: string; limit?: number };

const isLive = isNull(moneyEntries.deletedAt);

/** Entries in a range, newest first. */
export function entriesBetween({ from, to, listId, kind, note, category, limit = -1 }: EntryFilter): EntryItem[] {
  const where: (SQL | undefined)[] = [isLive, gte(moneyEntries.date, from), lte(moneyEntries.date, to)];
  if (listId !== undefined) where.push(eq(moneyEntries.listId, listId));
  if (kind !== undefined) where.push(eq(moneyEntries.kind, kind));
  if (note !== undefined) where.push(sql`instr(lower(${moneyEntries.note}), lower(${note})) > 0`);
  if (category === NO_CATEGORY_FILTER) where.push(eq(moneyEntries.kind, "expense"), isNull(moneyEntries.category));
  else if (category !== undefined) where.push(eq(moneyEntries.category, category));
  return getDb()
    .select(entryColumns)
    .from(moneyEntries)
    .innerJoin(moneyLists, eq(moneyLists.id, moneyEntries.listId))
    .leftJoin(moneyCategories, eq(moneyCategories.key, moneyEntries.category))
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
    .leftJoin(moneyCategories, eq(moneyCategories.key, moneyEntries.category))
    .leftJoin(moneyShots, eq(moneyShots.id, moneyEntries.shotId))
    .where(and(eq(moneyEntries.id, entryId), isLive))
    .get();
  if (!entry) throw notFound("Unknown entry.");
  return entry;
}

/** What the same note was filed under last time, so nobody has to say it twice. */
function usualCategory(kind: MoneyKind, note: string): string | null {
  if (kind === "income" || !note.trim()) return null;
  return (
    getDb()
      .select({ category: moneyEntries.category })
      .from(moneyEntries)
      .where(and(isLive, isNotNull(moneyEntries.category), sql`lower(${moneyEntries.note}) = lower(${note.trim()})`))
      .orderBy(desc(moneyEntries.updatedAt), desc(moneyEntries.id))
      .limit(1)
      .get()?.category ?? null
  );
}

/** The same for every note at once, in small letters, for an import of thousands. */
export function usualCategories(): Map<string, string> {
  const rows = getDb()
    .select({ note: moneyEntries.note, category: moneyEntries.category })
    .from(moneyEntries)
    .where(and(isLive, isNotNull(moneyEntries.category)))
    .orderBy(asc(moneyEntries.updatedAt), asc(moneyEntries.id))
    .all();
  return new Map(rows.flatMap(({ note, category }) => (note.trim() && category ? [[note.trim().toLowerCase(), category] as const] : [])));
}

/** What an entry keeps about counting as profit. Left out, nobody has said anything. */
const saidProfit = (profit: boolean | null | undefined, by: ProfitBy) => (profit === undefined ? {} : { profit, profitBy: profit === null ? null : by });

/** shotId: the screenshot it was read from. by: who fills it in. */
export function createEntry(input: EntryInput, shotId: number | null = null, by: ProfitBy = "egor"): EntryItem {
  const { amount: amountMinor, profit, ...values } = parseInput(entryInput, input);
  requireMoneyList(values.listId, { active: true });
  requirePast(values.date);
  const { id: entryId } = getDb().insert(moneyEntries).values({ ...values, ...saidProfit(profit, by), category: categoryOf(values, () => usualCategory(values.kind, values.note)), amountMinor, shotId, updatedAt: new Date() }).returning({ id: moneyEntries.id }).get();
  return getEntry(entryId);
}

/** Money that came in never has one. */
function categoryOf({ kind, category }: Pick<z.output<typeof entryInput>, "kind" | "category">, leftOut: () => string | null): string | null {
  if (kind === "income" || category === null) return null;
  return category === undefined ? leftOut() : requireCategory(category).key;
}

export function updateEntry(entryId: number, input: EntryInput): void {
  const { amount: amountMinor, profit, ...values } = parseInput(entryInput, input);
  const before = getEntry(entryId);
  // An entry may stay in its list after that was archived.
  requireMoneyList(values.listId, { active: values.listId !== before.listId });
  requirePast(values.date);
  getDb().update(moneyEntries).set({ ...values, ...saidProfit(profit, "egor"), category: categoryOf(values, () => before.category), amountMinor, updatedAt: new Date() }).where(eq(moneyEntries.id, entryId)).run();
}

/** What counts, in the words Claude goes by. */
export const PROFIT_HELP = "Whether it's part of Egor's profit from reselling and trading. true: sales, goods bought to resell and their shipping, trading payouts, evaluation and platform fees, money put into or taken out of a broker or wallet. false: gifts, pocket or lunch money, family and friends, savings interest, everyday spending, his own subscriptions. Leave it out when unsure: then it goes by its list.";

export const categoryPicks = z
  .array(
    z
      .strictObject({
        id,
        category: categoryText.optional().describe("A category's key or name, see categoryChoices in money_summary. Expenses only."),
        profit: z.boolean().optional().describe("See add_money_entry. One Egor said himself stays as it is."),
      })
      .refine((pick) => pick.category !== undefined || pick.profit !== undefined, "Give a category or profit."),
  )
  .min(1)
  .max(200);

/** Says what expenses were for and what counts as profit, all of them or none. */
export function categoriseEntries(input: z.input<typeof categoryPicks>, by: ProfitBy = "egor"): EntryItem[] {
  const picks = parseInput(categoryPicks, input);
  const items = categoryItems();
  return getDb().transaction((tx) =>
    picks.map(({ id: entryId, category, profit }) => {
      const before = getEntry(entryId);
      if (category !== undefined && before.kind === "income") throw invalid(`Entry ${entryId} is money that came in. Only expenses have a category.`);
      const mayTell = by === "egor" || before.profitBy !== "egor";
      tx.update(moneyEntries)
        .set({ ...(category !== undefined && { category: requireCategory(category, items).key }), ...(mayTell && saidProfit(profit, by)), updatedAt: new Date() })
        .where(eq(moneyEntries.id, entryId))
        .run();
      return getEntry(entryId);
    }),
  );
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

/** One month, of every list or of one. What its charts need is in money-charts.ts. */
export function moneyMonth(month: string, listId?: number) {
  const entries = entriesBetween({ ...monthRange(month), listId });
  const sums = sumEntries(entries);
  const currency = mainCurrency(sums);
  return {
    entries,
    currency,
    total: sums.find((sum) => sum.currency === currency) ?? { currency, expense: 0, income: 0 },
    others: sums.filter((sum) => sum.currency !== currency),
  };
}

export type ListSum = { list: MoneyListItem; expense: number; income: number };

export type Profit = { currency: string; /** What came in less what was spent, in minor units. */ net: number; /** The lists that count, and any with an entry that does. */ lists: { list: MoneyListItem; net: number }[]; /** In other currencies, not added up. */ others: { currency: string; net: number }[] };

/** What reselling and trading made between two days: the entries that count, whatever list they're in. */
export function profitBetween(range: { from: string; to: string }, currency: string = HOME_CURRENCY): Profit {
  const entries = entriesBetween(range).filter((entry) => entry.profit);
  const netOf = (some: EntryItem[]) => some.reduce((sum, entry) => sum + (entry.kind === "income" ? entry.amountMinor : -entry.amountMinor), 0);
  const own = entries.filter((entry) => entry.currency === currency);
  return {
    currency,
    net: netOf(own),
    lists: moneyListItems(true)
      .filter((list) => (list.countsAsProfit && !list.archived) || own.some((entry) => entry.listId === list.id))
      .map((list) => ({ list, net: netOf(own.filter((entry) => entry.listId === list.id)) })),
    others: sumEntries(entries).filter((sum) => sum.currency !== currency).map((sum) => ({ currency: sum.currency, net: sum.income - sum.expense })),
  };
}

/** What each list brought and cost between two days, the busiest first, in the currency used most. null: no entries. */
export function moneyByList(range: { from: string; to: string }): { currency: string; total: Sum; others: Sum[]; entries: EntryItem[]; lists: ListSum[] } | null {
  const all = entriesBetween(range);
  const sums = sumEntries(all);
  // By how often it's used, not by amount: they can't be compared.
  const used = (currency: string) => all.filter((entry) => entry.currency === currency).length;
  const [total] = [...sums].sort((a, b) => used(b.currency) - used(a.currency));
  if (!total) return null;
  const entries = all.filter((entry) => entry.currency === total.currency);
  return {
    currency: total.currency,
    total,
    others: sums.filter((sum) => sum !== total),
    entries,
    lists: moneyListItems(true)
      .map((list) => ({ list, sum: sumEntries(entries.filter((entry) => entry.listId === list.id))[0] }))
      .flatMap(({ list, sum }) => (sum ? [{ list, expense: sum.expense, income: sum.income }] : []))
      .sort((a, b) => b.expense + b.income - (a.expense + a.income)),
  };
}

/** The day of the first entry there is. null: Money isn't used yet. */
export function firstEntryDate(): string | null {
  return getDb().select({ date: sql<string | null>`min(${moneyEntries.date})` }).from(moneyEntries).where(isLive).get()?.date ?? null;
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
  const first = firstEntryDate() ?? today;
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
  category: categoryText.optional().describe("What an expense was for: a category's key or name, usually groceries, eating_out, shopping, transport, health or fun. categoryChoices in money_summary has all of them. Leave it out when you aren't sure: Egor is asked."),
  profit: z.boolean().optional().describe(PROFIT_HELP),
  currency: z.enum(CURRENCIES).default(HOME_CURRENCY),
});

export function createNamedEntry({ amount: minor, list, date, ...rest }: z.output<typeof namedEntryInput>, shotId: number | null = null): EntryItem {
  return createEntry({ ...rest, amount: minor / 100, listId: list === undefined ? usualListId() : moneyListNamed(list).id, date: date ?? currentDay() }, shotId, "claude");
}

export const entryPatch = namedEntryInput
  .pick({ amount: true, list: true, date: true })
  .partial()
  .extend({ note: noteText.optional(), category: categoryText.nullable().optional().describe("A category's key or name, see categoryChoices in money_summary. null: none.") });

/** Fields that are left out stay as they are. Takes parsed input. */
export function updateNamedEntry(entryId: number, { amount: minor, list, ...changes }: z.output<typeof entryPatch>): EntryItem {
  const { kind, currency, amountMinor, listId, date, note } = getEntry(entryId);
  const given = defined(changes);
  if (minor === undefined && list === undefined && Object.keys(given).length === 0) throw invalid("Nothing to change.");
  if (kind === "income" && given.category) throw invalid("Money that came in has no category.");
  updateEntry(entryId, { kind, currency, date, note, ...given, amount: (minor ?? amountMinor) / 100, listId: list === undefined ? listId : moneyListNamed(list, true).id });
  return getEntry(entryId);
}

/** An entry for Claude. */
export const toLine = (entry: EntryItem) => ({ id: entry.id, line: entryLine(entry), profit: entry.profit, profitSaidBy: entry.profitBy });

/** "2 Dec: €23.40 Tesco (Personal, groceries)" */
export function entryLine(entry: EntryItem): string {
  return `${dayMonth(entry.date)}: ${[formatEntry(entry.kind, entry.amountMinor, entry.currency), entry.note].filter(Boolean).join(" ")} (${entry.listName}${entry.categoryName ? `, ${entry.categoryName.toLowerCase()}` : ""})`;
}

const rangeShape = {
  from: calendarDate.optional().describe("Default: the first of this month."),
  to: calendarDate.optional().describe("Default: today."),
  list: z.string().max(60).optional().describe("Only this list, by name."),
};
export const entryFilter = z.strictObject({
  ...rangeShape,
  kind: z.enum(MONEY_KINDS).optional(),
  category: categoryText.optional().describe("A category's key or name. none: expenses that have no category yet."),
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

export function listEntryLines({ list, search, limit, kind, category, ...asked }: z.output<typeof entryFilter>) {
  const range = moneyRange(asked);
  const found = entriesBetween({ ...range, ...defined({ kind, category: category === undefined || category === NO_CATEGORY_FILTER ? category : requireCategory(category).key, note: search, listId: list === undefined ? undefined : moneyListNamed(list, true).id }), limit: limit + 1 });
  return { ...range, entries: found.slice(0, limit).map(toLine), more: found.length > limit };
}

/** Totals of a range per currency, written out, with the lists in each. */
export function summariseMoney({ list, ...asked }: z.output<typeof summaryFilter>) {
  const range = moneyRange(asked);
  const listId = list === undefined ? undefined : moneyListNamed(list, true).id;
  const entries = entriesBetween({ ...range, ...defined({ listId }) });
  const write = ({ currency, expense, income }: Sum) => ({ spent: formatMoney(expense, currency), cameIn: formatMoney(income, currency), net: formatMoney(income - expense, currency) });
  const lists = moneyListItems(true);
  const spent = entries.filter((entry) => entry.kind === "expense");
  const choices = categoryItems();
  return {
    ...range,
    totals: sumEntries(entries).map((sum) => ({ currency: sum.currency, ...write(sum) })),
    profit: sumEntries(entries.filter((entry) => entry.profit)).map(({ currency, expense, income }) => ({ currency, profit: formatMoney(income - expense, currency), cameIn: formatMoney(income, currency), spent: formatMoney(expense, currency) })),
    categories: [...choices.map((one) => one.key), null].flatMap((category) =>
      sumEntries(spent.filter((entry) => entry.category === category)).map((sum) => ({ category, spent: formatMoney(sum.expense, sum.currency) })),
    ),
    categoryChoices: choices.map(({ key, name, help }) => ({ key, name, help })),
    lists: lists
      .filter((one) => (listId === undefined ? !one.archived || entries.some((entry) => entry.listId === one.id) : one.id === listId))
      .map((one) => ({ name: one.name, countsAsProfit: one.countsAsProfit, totals: sumEntries(entries.filter((entry) => entry.listId === one.id)).map((sum) => ({ currency: sum.currency, ...write(sum) })) })),
  };
}
