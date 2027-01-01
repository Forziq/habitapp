// Subscriptions (§9): expenses that come back. On its renewal day one becomes an entry and moves on.
import { and, asc, eq, gte, isNull, lte } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { moneyEntries, moneyLists, subscriptionRefusals, subscriptions } from "@/db/schema";
import type { Tone } from "@/lib/classes";
import { CADENCES, CURRENCIES, HOME_CURRENCY, renewalAfter, SUBSCRIPTIONS_CATEGORY, type Cadence, type Currency } from "@/lib/money";
import { addDays } from "@/lib/day";
import { repeatingPayments, samePayment, type Repeat } from "@/lib/repeats";
import { invalid, notFound, parseInput } from "./errors";
import { amount, moneyListNamed, requireMoneyList, usualListId } from "./money";
import { currentDay } from "./settings";
import { calendarDate, defined, id } from "./validation";

export type SubscriptionItem = {
  id: number;
  name: string;
  amountMinor: number;
  currency: Currency;
  cadence: Cadence;
  nextRenewal: string;
  remind: boolean;
  listId: number;
  listName: string;
  listColour: Tone;
};

const subscriptionInput = z.strictObject({
  name: z.string().trim().min(1, "Give it a name.").max(60),
  amount,
  currency: z.enum(CURRENCIES),
  cadence: z.enum(CADENCES),
  nextRenewal: calendarDate,
  remind: z.boolean(),
  listId: id,
});
export type SubscriptionInput = z.input<typeof subscriptionInput>;

const isLive = isNull(subscriptions.deletedAt);

/** The soonest renewal first. */
export function listSubscriptions(): SubscriptionItem[] {
  return getDb()
    .select({
      id: subscriptions.id,
      name: subscriptions.name,
      amountMinor: subscriptions.amountMinor,
      currency: subscriptions.currency,
      cadence: subscriptions.cadence,
      nextRenewal: subscriptions.nextRenewal,
      remind: subscriptions.remind,
      listId: subscriptions.listId,
      listName: moneyLists.name,
      listColour: moneyLists.colour,
    })
    .from(subscriptions)
    .innerJoin(moneyLists, eq(moneyLists.id, subscriptions.listId))
    .where(isLive)
    .orderBy(asc(subscriptions.nextRenewal), asc(subscriptions.name))
    .all();
}

function requireSubscription(subscriptionId: number) {
  const row = getDb().select().from(subscriptions).where(and(eq(subscriptions.id, subscriptionId), isLive)).get();
  if (!row) throw notFound("Unknown subscription.");
  return row;
}

const dayOfMonth = (date: string) => Number(date.slice(8));

function requireAhead(date: string): void {
  if (date < currentDay()) throw invalid("The next renewal can't be in the past.");
}

export function createSubscription(input: SubscriptionInput): { id: number } {
  const { amount: amountMinor, ...values } = parseInput(subscriptionInput, input);
  requireMoneyList(values.listId, { active: true });
  requireAhead(values.nextRenewal);
  const created = getDb()
    .insert(subscriptions)
    .values({ ...values, amountMinor, anchorDay: dayOfMonth(values.nextRenewal), updatedAt: new Date() })
    .returning({ id: subscriptions.id })
    .get();
  recordRenewals();
  return created;
}

export function updateSubscription(subscriptionId: number, input: SubscriptionInput): void {
  const { amount: amountMinor, ...values } = parseInput(subscriptionInput, input);
  const before = requireSubscription(subscriptionId);
  requireMoneyList(values.listId, { active: values.listId !== before.listId });
  const moved = values.nextRenewal !== before.nextRenewal;
  if (moved) requireAhead(values.nextRenewal);
  getDb()
    .update(subscriptions)
    .set({ ...values, amountMinor, anchorDay: moved ? dayOfMonth(values.nextRenewal) : before.anchorDay, updatedAt: new Date() })
    .where(eq(subscriptions.id, subscriptionId))
    .run();
  recordRenewals();
}

/** It stops renewing. The entries it added stay. */
export function deleteSubscription(subscriptionId: number): void {
  requireSubscription(subscriptionId);
  getDb().update(subscriptions).set({ deletedAt: new Date() }).where(eq(subscriptions.id, subscriptionId)).run();
}

/** Takes back a deletion just made. */
export function restoreSubscription(subscriptionId: number): void {
  const changed = getDb().update(subscriptions).set({ deletedAt: null }).where(eq(subscriptions.id, subscriptionId)).run();
  if (changed.changes === 0) throw notFound("Unknown subscription.");
}

/** How far back to look for payments that come back. */
const LOOK_BACK_DAYS = 200;

/** Payments that look like a subscription, aren't one yet, and weren't said not to be one. */
export function suggestedSubscriptions(today = currentDay()): Repeat[] {
  const db = getDb();
  const payments = db
    .select({ name: moneyEntries.note, amountMinor: moneyEntries.amountMinor, currency: moneyEntries.currency, date: moneyEntries.date, listId: moneyEntries.listId })
    .from(moneyEntries)
    .innerJoin(moneyLists, eq(moneyLists.id, moneyEntries.listId))
    .where(and(isNull(moneyEntries.deletedAt), eq(moneyEntries.kind, "expense"), isNull(moneyEntries.subscriptionId), isNull(moneyLists.archivedAt), gte(moneyEntries.date, addDays(today, -LOOK_BACK_DAYS)), lte(moneyEntries.date, today)))
    .all();
  const settled = [...listSubscriptions(), ...db.select().from(subscriptionRefusals).all()];
  return repeatingPayments(payments, today).filter((one) => !settled.some((other) => samePayment(one, other)));
}

export const refusal = z.strictObject({ name: z.string().trim().min(1).max(200), amount, currency: z.enum(CURRENCIES).default(HOME_CURRENCY) });

/** "Not one": it isn't suggested again. */
export function refuseSuggestion(input: z.input<typeof refusal>): { name: string } {
  const { amount: amountMinor, ...given } = parseInput(refusal, input);
  const suggested = suggestedSubscriptions().find((one) => samePayment(one, { ...given, amountMinor }));
  if (!suggested) throw notFound("That isn't suggested any more.");
  const { name, currency } = suggested;
  getDb().insert(subscriptionRefusals).values({ name, amountMinor: suggested.amountMinor, currency: currency as Currency }).run();
  return { name };
}

/** Takes back a "Not one". */
export function unrefuseSuggestion(input: z.input<typeof refusal>): void {
  const { amount: amountMinor, ...given } = parseInput(refusal, input);
  for (const row of getDb().select().from(subscriptionRefusals).all()) if (samePayment(row, { ...given, amountMinor })) getDb().delete(subscriptionRefusals).where(eq(subscriptionRefusals.id, row.id)).run();
}

export const namedSubscription = z.strictObject({
  id: id.optional().describe("The one to change, from list_subscriptions. Left out: a new one, which needs name, amount and nextRenewal."),
  name: subscriptionInput.shape.name.optional(),
  amount: amount.optional().describe("What it costs each time."),
  currency: z.enum(CURRENCIES).optional().describe("Default: EUR."),
  cadence: z.enum(CADENCES).optional().describe("Default: monthly."),
  nextRenewal: calendarDate.optional().describe("The next day it's paid. Today or later."),
  remind: z.boolean().optional().describe("Tell him before it renews, as many days as renewalDays in the settings. Default: true."),
  list: z.string().max(60).optional().describe("The money list its entries go to, by name. Default: the one used last."),
  ended: z.boolean().optional().describe("true: he cancelled it, so it stops renewing. Its entries stay. false: it goes on after all."),
});

/** For Claude: adds one, changes one or ends one. Takes parsed input. null: it has ended. */
export function saveSubscription({ id: subscriptionId, amount: minor, list, ended, ...rest }: z.output<typeof namedSubscription>): { id: number; name: string; subscription: SubscriptionItem | null } {
  const given = defined(rest);
  return getDb().transaction(() => {
    if (subscriptionId !== undefined && ended === false) restoreSubscription(subscriptionId);
    const before = subscriptionId === undefined ? null : requireSubscription(subscriptionId);
    const amountMinor = minor ?? before?.amountMinor;
    const name = given.name ?? before?.name;
    const nextRenewal = given.nextRenewal ?? before?.nextRenewal;
    if (name === undefined || amountMinor === undefined || nextRenewal === undefined) throw invalid("A new one needs a name, an amount and the day it renews next.");
    const values = {
      name,
      nextRenewal,
      amount: amountMinor / 100,
      currency: given.currency ?? before?.currency ?? HOME_CURRENCY,
      cadence: given.cadence ?? before?.cadence ?? "monthly",
      remind: given.remind ?? before?.remind ?? true,
      listId: list === undefined ? (before?.listId ?? usualListId()) : moneyListNamed(list).id,
    };
    if (before) updateSubscription(before.id, values);
    else if (ended) throw invalid("Say which one ended: its id is in list_subscriptions.");
    const saved = before?.id ?? createSubscription(values).id;
    if (ended) deleteSubscription(saved);
    return { id: saved, name, subscription: listSubscriptions().find((one) => one.id === saved) ?? null };
  });
}

/** Adds an entry for each renewal whose day has come, also for days the server was off, and moves on to the next. */
export function recordRenewals(today = currentDay()): number {
  return getDb().transaction((tx) => {
    const due = tx.select().from(subscriptions).where(and(isLive, lte(subscriptions.nextRenewal, today))).all();
    let added = 0;
    for (const one of due) {
      let date = one.nextRenewal;
      for (; date <= today; date = renewalAfter(date, one.cadence, one.anchorDay)) {
        tx.insert(moneyEntries)
          .values({ listId: one.listId, kind: "expense", amountMinor: one.amountMinor, currency: one.currency, date, note: one.name, category: SUBSCRIPTIONS_CATEGORY, subscriptionId: one.id, updatedAt: new Date() })
          .run();
        added += 1;
      }
      tx.update(subscriptions).set({ nextRenewal: date }).where(eq(subscriptions.id, one.id)).run();
    }
    return added;
  });
}
