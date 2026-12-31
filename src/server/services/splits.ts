// The split calculator of Money: groups Egor or Claude set up, and the splits that were kept. Kept splits are only a
// record: they never become entries, so what was spent and the profit stay as they are.
import { and, asc, desc, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { savedSplits, splitGroups } from "@/db/schema";
import { formatPercent, LEFT_OVER, MAX_PARTS, percentTaken, splitAmount, WHOLE, type PartAmount, type SplitPart, type SplitResult } from "@/lib/splits";
import { parseMoney } from "@/lib/trading";
import { invalid, notFound, parseInput } from "./errors";
import { amount } from "./money";
import { currentDay } from "./settings";
import { id } from "./validation";

export type SplitGroupItem = { id: number; name: string; parts: SplitPart[]; archived: boolean };
export type SavedSplit = { id: number; groupId: number; groupName: string; amountMinor: number; date: string; parts: PartAmount[]; leftMinor: number };

const groupName = z.string().trim().min(1, "Give the group a name.").max(40, "Keep the group’s name under 40 characters.");

/** A percentage as typed ("12.5", "12,5%") in hundredths of a percent. */
const percent = z
  .union([z.string().max(12), z.number()])
  .transform((value, ctx) => {
    const hundredths = parseMoney(String(value).replace("%", ""));
    if (hundredths === null || hundredths <= 0 || hundredths > WHOLE) ctx.addIssue({ code: "custom", message: "Type a percentage from 0.01 to 100." });
    return hundredths ?? 0;
  })
  .describe("0.01 to 100, of what is left after the fixed amounts.");

const splitPart = z
  .strictObject({
    name: z.string().trim().min(1, "Give every part a name.").max(40, "Keep a part’s name under 40 characters."),
    percent: percent.optional(),
    amount: amount.optional().describe("A fixed amount in euro. These come off first, in their order."),
  })
  .refine((part) => (part.percent === undefined) !== (part.amount === undefined), "Give each part either a percentage or an amount.")
  .transform(({ name, percent: share, amount: minor }): SplitPart => (share === undefined ? { name, kind: "fixed", value: minor! } : { name, kind: "percent", value: share }));

const splitParts = z
  .array(splitPart)
  .min(1, "Add at least one part.")
  .max(MAX_PARTS, `A group can have ${MAX_PARTS} parts.`)
  .superRefine((parts, ctx) => {
    const names = parts.map((part) => part.name.toLowerCase());
    const twice = parts.find((part, index) => names.indexOf(part.name.toLowerCase()) !== index);
    if (twice) ctx.addIssue({ code: "custom", message: `${twice.name} is there twice.` });
    if (names.includes(LEFT_OVER.toLowerCase())) ctx.addIssue({ code: "custom", message: `“${LEFT_OVER}” is what no part takes. Pick another name.` });
    if (percentTaken(parts) > WHOLE) ctx.addIssue({ code: "custom", message: `The percentages come to ${formatPercent(percentTaken(parts))}. Keep them to 100%.` });
  });

const groupInput = z.strictObject({ name: groupName, parts: splitParts });
export type SplitGroupInput = z.input<typeof groupInput>;

// Groups -------------------------------------------------------------------------------------

/** In the order they were made, archived ones last. */
export function listSplitGroups(includeArchived = false): SplitGroupItem[] {
  return getDb()
    .select({ id: splitGroups.id, name: splitGroups.name, parts: splitGroups.parts, archived: sql<boolean>`${splitGroups.archivedAt} is not null`.mapWith(Boolean) })
    .from(splitGroups)
    .where(includeArchived ? undefined : isNull(splitGroups.archivedAt))
    .orderBy(sql`${splitGroups.archivedAt} is not null`, asc(splitGroups.id))
    .all();
}

function requireGroup(groupId: number, { active = false } = {}): SplitGroupItem {
  const group = listSplitGroups(true).find((one) => one.id === groupId);
  if (!group) throw notFound("Unknown group.");
  if (active && group.archived) throw invalid(`${group.name} is archived.`);
  return group;
}

function requireFreeName(name: string, except?: number): void {
  const taken = listSplitGroups(true).find((group) => group.id !== except && group.name.toLowerCase() === name.toLowerCase());
  if (taken) throw invalid(taken.archived ? `${taken.name} exists already, archived.` : `${taken.name} exists already.`);
}

export function createSplitGroup(input: SplitGroupInput): { id: number } {
  const values = parseInput(groupInput, input);
  requireFreeName(values.name);
  return getDb().insert(splitGroups).values({ ...values, updatedAt: new Date() }).returning({ id: splitGroups.id }).get();
}

/** Splits that were kept stay as they were. */
export function updateSplitGroup(groupId: number, input: SplitGroupInput): void {
  const values = parseInput(groupInput, input);
  requireGroup(groupId);
  requireFreeName(values.name, groupId);
  getDb().update(splitGroups).set({ ...values, updatedAt: new Date() }).where(eq(splitGroups.id, groupId)).run();
}

export function archiveSplitGroup(groupId: number, archived: boolean): void {
  requireGroup(groupId);
  getDb().update(splitGroups).set({ archivedAt: archived ? new Date() : null }).where(eq(splitGroups.id, groupId)).run();
}

/** The one the calculator opens on: the one picked last, or the first. null: there is none. */
export function usualSplitGroup(): number | null {
  return getDb().select({ id: splitGroups.id }).from(splitGroups).where(isNull(splitGroups.archivedAt)).orderBy(desc(splitGroups.usedAt), asc(splitGroups.id)).limit(1).get()?.id ?? null;
}

export function pickSplitGroup(groupId: number): void {
  requireGroup(groupId);
  getDb().update(splitGroups).set({ usedAt: new Date() }).where(eq(splitGroups.id, groupId)).run();
}

// Kept splits --------------------------------------------------------------------------------

const savedColumns = { id: savedSplits.id, groupId: savedSplits.groupId, groupName: splitGroups.name, amountMinor: savedSplits.amountMinor, date: savedSplits.date, parts: savedSplits.parts, leftMinor: savedSplits.leftMinor };
const isLive = isNull(savedSplits.deletedAt);

/** The newest first. */
export function listSavedSplits(limit = -1): SavedSplit[] {
  return getDb().select(savedColumns).from(savedSplits).innerJoin(splitGroups, eq(splitGroups.id, savedSplits.groupId)).where(isLive).orderBy(desc(savedSplits.date), desc(savedSplits.id)).limit(limit).all();
}

function requireSaved(splitId: number): SavedSplit {
  const saved = getDb().select(savedColumns).from(savedSplits).innerJoin(splitGroups, eq(splitGroups.id, savedSplits.groupId)).where(and(eq(savedSplits.id, splitId), isLive)).get();
  if (!saved) throw notFound("Unknown split.");
  return saved;
}

const savedInput = z.strictObject({ groupId: id, amount });

export function saveSplit(input: z.input<typeof savedInput>): SavedSplit {
  const { groupId, amount: amountMinor } = parseInput(savedInput, input);
  const { parts, left } = splitAmount(amountMinor, requireGroup(groupId, { active: true }).parts);
  const { id: splitId } = getDb()
    .insert(savedSplits)
    .values({ groupId, amountMinor, date: currentDay(), parts: parts.map(({ name, minor }) => ({ name, minor })), leftMinor: left })
    .returning({ id: savedSplits.id })
    .get();
  return requireSaved(splitId);
}

export function deleteSavedSplit(splitId: number): SavedSplit {
  const saved = requireSaved(splitId);
  getDb().update(savedSplits).set({ deletedAt: new Date() }).where(eq(savedSplits.id, splitId)).run();
  return saved;
}

/** Takes back a deletion just made. */
export function restoreSavedSplit(splitId: number): void {
  const changed = getDb().update(savedSplits).set({ deletedAt: null }).where(eq(savedSplits.id, splitId)).run();
  if (changed.changes === 0) throw notFound("Unknown split.");
}

export type SplitYear = { year: string; amountMinor: number; leftMinor: number; parts: PartAmount[] };

/** What this year's kept splits came to, by part. The same name in two groups is one part. The largest first. */
export function splitYear(today = currentDay()): SplitYear {
  const year = today.slice(0, 4);
  const rows = getDb().select().from(savedSplits).where(and(isLive, gte(savedSplits.date, `${year}-01-01`), lte(savedSplits.date, `${year}-12-31`))).orderBy(desc(savedSplits.id)).all();
  const parts = new Map<string, PartAmount>();
  for (const { name, minor } of rows.flatMap((row) => row.parts)) {
    const key = name.toLowerCase();
    parts.set(key, { name: parts.get(key)?.name ?? name, minor: (parts.get(key)?.minor ?? 0) + minor });
  }
  return {
    year,
    amountMinor: rows.reduce((sum, row) => sum + row.amountMinor, 0),
    leftMinor: rows.reduce((sum, row) => sum + row.leftMinor, 0),
    parts: [...parts.values()].filter((part) => part.minor > 0).sort((a, b) => b.minor - a.minor),
  };
}

// For Claude, who knows groups by their names -------------------------------------------------

export const namedGroup = z.strictObject({
  id: id.optional().describe("The one to change, from list_splits. Left out: a new one, which needs name and parts."),
  name: groupName.optional(),
  parts: splitParts.optional().describe("All of its parts, in order: they take the place of the ones it had."),
  archived: z.boolean().optional().describe("true: gone from the calculator, its kept splits stay. false: back again."),
});

/** Adds one, changes one, archives one or brings it back. Takes parsed input. */
export function saveSplitGroup({ id: groupId, name, parts, archived }: z.output<typeof namedGroup>): SplitGroupItem {
  return getDb().transaction((tx) => {
    const before = groupId === undefined ? null : requireGroup(groupId);
    const values = { name: name ?? before?.name, parts: parts ?? before?.parts };
    if (values.name === undefined || values.parts === undefined) throw invalid("A new group needs a name and its parts.");
    if (!before && archived) throw invalid("Say which one to archive: its id is in list_splits.");
    requireFreeName(values.name, before?.id);
    const row = { name: values.name, parts: values.parts, updatedAt: new Date() };
    const saved = before?.id ?? tx.insert(splitGroups).values(row).returning({ id: splitGroups.id }).get().id;
    if (before) tx.update(splitGroups).set(row).where(eq(splitGroups.id, saved)).run();
    if (archived !== undefined) archiveSplitGroup(saved, archived);
    return requireGroup(saved);
  });
}

export const namedAmount = z.strictObject({
  group: z.string().trim().max(40).optional().describe("The group's name, see list_splits. May be left out when there is only one."),
  amount: amount.describe("In euro. Nothing is converted."),
});

/** A group by its name, whatever its case. Never a guess: with several, the name has to be said. */
export function splitGroupNamed(name?: string): SplitGroupItem {
  const groups = listSplitGroups();
  if (groups.length === 0) throw invalid("There are no split groups yet. save_split_group makes one.");
  const found = name ? groups.find((group) => group.name.toLowerCase() === name.toLowerCase()) : groups.length === 1 ? groups[0] : undefined;
  if (!found) throw invalid(`${name ? `Unknown group “${name}”.` : "Say which group."} Groups: ${groups.map((group) => group.name).join(", ")}.`);
  return found;
}

/** Only calculates. Takes parsed input. */
export function splitWith({ group, amount: amountMinor }: z.output<typeof namedAmount>): SplitResult & { group: SplitGroupItem; amountMinor: number } {
  const found = splitGroupNamed(group);
  return { group: found, amountMinor, ...splitAmount(amountMinor, found.parts) };
}
