// Subscriptions (§9): expenses that come back. On its renewal day one becomes an entry and moves on.
import { and, asc, eq, isNull, lte } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { moneyEntries, moneyLists, subscriptions } from "@/db/schema";
import type { Tone } from "@/lib/classes";
import { CADENCES, CURRENCIES, renewalAfter, SUBSCRIPTIONS_CATEGORY, type Cadence, type Currency } from "@/lib/money";
import { invalid, notFound, parseInput } from "./errors";
import { amount, requireMoneyList } from "./money";
import { currentDay } from "./settings";
import { calendarDate, id } from "./validation";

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
