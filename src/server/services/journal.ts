// The wind-down (§8): a three-line journal a day, and whether today's wind-down is finished.
import { and, desc, eq, gte, lte } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { journalEntries, settings, type JournalEntry } from "@/db/schema";
import { addDays } from "@/lib/day";
import { invalid, parseInput } from "./errors";
import { currentDay } from "./settings";
import { calendarDate, defined } from "./validation";

export const JOURNAL_LINE_MAX = 280;

export type JournalItem = Pick<JournalEntry, "date" | "wentWell" | "wentBadly" | "forTomorrow">;

const line = (what: string) => z.string().trim().max(JOURNAL_LINE_MAX, `Keep each line under ${JOURNAL_LINE_MAX} characters.`).describe(what);

export const journalInput = z.strictObject({
  date: calendarDate.optional().describe("The day it's about. Today if left out."),
  wentWell: line("What went well.").optional(),
  wentBadly: line("What didn't.").optional(),
  forTomorrow: line("One thing for tomorrow.").optional(),
});

export const journalRange = z.strictObject({
  from: calendarDate.optional().describe("Default: 14 days ago."),
  to: calendarDate.optional().describe("Default: today."),
});

const item = ({ date, wentWell, wentBadly, forTomorrow }: JournalEntry): JournalItem => ({ date, wentWell, wentBadly, forTomorrow });

export function journalOn(date: string): JournalItem {
  const row = getDb().select().from(journalEntries).where(eq(journalEntries.date, date)).get();
  return row ? item(row) : { date, wentWell: "", wentBadly: "", forTomorrow: "" };
}

/** Days with an entry, newest first. */
export function listJournal(range: z.input<typeof journalRange> = {}): JournalItem[] {
  const { to = currentDay(), from = addDays(to, -14) } = parseInput(journalRange, range);
  if (from > to) throw invalid("from has to be before to.");
  return getDb()
    .select()
    .from(journalEntries)
    .where(and(gte(journalEntries.date, from), lte(journalEntries.date, to)))
    .orderBy(desc(journalEntries.date))
    .all()
    .map(item);
}

/** Saves the lines given; the others stay as they are. A day left with no lines has no entry. */
export function saveJournal(input: z.input<typeof journalInput>): JournalItem {
  const { date = currentDay(), ...given } = parseInput(journalInput, input);
  const lines = defined(given);
  if (Object.keys(lines).length === 0) throw invalid("Write at least one line.");
  if (date > currentDay()) throw invalid("That day hasn't come yet.");
  const next = { ...journalOn(date), ...lines };
  const db = getDb();
  if (!next.wentWell && !next.wentBadly && !next.forTomorrow) {
    db.delete(journalEntries).where(eq(journalEntries.date, date)).run();
    return next;
  }
  const updatedAt = new Date();
  db.insert(journalEntries)
    .values({ ...next, updatedAt })
    .onConflictDoUpdate({ target: journalEntries.date, set: { ...lines, updatedAt } })
    .run();
  return next;
}

/** Today's wind-down is finished: no reminder, and the cockpit stops offering it. */
export function finishWindDown(now = new Date()): void {
  getDb().update(settings).set({ windDownDoneOn: currentDay(now) }).run();
}
