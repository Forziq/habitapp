// Brain (§12): ideas, lessons and memories, where they came from, what Claude suggests for them, and the lesson of the day.
// Finding them is in brain-index.ts, and links to other records are in links.ts.
import { and, asc, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { brainItems, inboxItems, type BrainItem } from "@/db/schema";
import { BRAIN_KINDS, BRAIN_NOTE_MAX, BRAIN_SOURCES, BRAIN_TEXT_MAX, lessonToShow, LINK_REASON_MAX, RECORD_TYPES, splitNote, type BrainKind, type BrainSource, type DraftSource, type Expansion, type Writer } from "@/lib/brain";
import { dayFor } from "@/lib/day";
import { lessonThatHeld } from "@/lib/wrapped";
import { imageLinks, type ImageLinks } from "@/server/media-links";
import { dismissOpenJobs, stoppedJobs, targetsWithOpenJob, type StoppedReview } from "./ai-queue-rows";
import { findItems, indexItem, type FoundItem } from "./brain-index";
import { categoriesOfIdeas, requireIdeaCategory, type CategoryView } from "./idea-categories";
import { conflict, invalid, notFound, parseInput } from "./errors";
import { linkRecords, linksOf, sourceRecord, suggestionsOn, type LinkView } from "./links";
import { searchQueries } from "./people";
import { recordView } from "./records";
import { currentDay, currentDayEndHour } from "./settings";
import { createTask, MAX_NOTES, MAX_TITLE, type TaskItem } from "./tasks";
import { id } from "./validation";

export const brainText = z
  .string()
  .max(BRAIN_TEXT_MAX * 2)
  .transform((text) => text.replace(/\s+/g, " ").trim())
  .refine((text) => text !== "", "Write something first.")
  .refine((text) => text.length <= BRAIN_TEXT_MAX, `Keep it to ${BRAIN_TEXT_MAX} characters. The rest can go in the note.`);
export const brainNote = z.string().trim().max(BRAIN_NOTE_MAX, `Keep the note under ${BRAIN_NOTE_MAX} characters.`);
export const brainKind = z.enum(BRAIN_KINDS);
export const brainSource = z.strictObject({ type: z.enum(BRAIN_SOURCES), id });
export const recordRef = z.strictObject({ type: z.enum(RECORD_TYPES), id });

const fields = z.object({ kind: brainKind, text: brainText, note: brainNote });
export const brainCreate = fields.partial({ note: true }).extend({ source: brainSource.nullable().optional(), categoryId: id.nullable().optional() }).strict();
const brainUpdate = fields.partial().extend({ categoryId: id.nullable().optional(), done: z.boolean().optional() }).strict();
export type BrainInput = z.input<typeof brainCreate>;
export type BrainPatch = z.input<typeof brainUpdate>;

/** What Claude sends back. */
export const lessonDraft = z.strictObject({ text: brainText, note: brainNote.optional() });
export const MOST_STEPS = 7;
export const ideaExpansion = z.strictObject({
  steps: z.array(z.string().trim().min(1).max(BRAIN_TEXT_MAX)).min(1).max(MOST_STEPS),
  tasks: z.array(z.string().trim().min(1).max(MAX_TITLE)).max(MOST_STEPS),
});
export const MOST_LINKS = 10;
export const suggestedLinks = z.array(recordRef.extend({ reason: z.string().trim().min(1).max(LINK_REASON_MAX) })).max(MOST_LINKS);

/** One row of a shelf. */
export type BrainRow = { id: number; kind: BrainKind; text: string; /** The day it was added. */ date: string; note: string; writtenBy: Writer | null; /** Ideas only. null: none. */ category: CategoryView | null; /** Ideas only. */ done: boolean };
/** Where something Claude was asked for stands. */
export type AskState = { queued: boolean; stopped: StoppedReview | null };
export type BrainView = BrainRow & {
  draft: boolean;
  source: { type: BrainSource["type"]; /** "MES long, 18 Dec". Empty when it's gone. */ title: string } | null;
  /** From the captured note it was. */
  photo: ImageLinks | null;
  links: LinkView[];
  expansion: Expansion | null;
  expanding: AskState;
  connecting: AskState;
  /** Egor said so today. */
  stillTrue: boolean;
};
export type BrainResult = BrainRow & Omit<FoundItem, "id">;

const isLive = isNull(brainItems.deletedAt);
const isKept = and(isLive, eq(brainItems.draft, false));

const toRow = ({ id, kind, text, note, createdAt, writtenBy, doneAt }: BrainItem, categories?: Map<number, CategoryView>): BrainRow => ({ id, kind, text, note, date: dayFor(createdAt, currentDayEndHour()), writtenBy, category: categories?.get(id) ?? null, done: doneAt !== null });
/** Only an idea can have one, and it has to be there. */
function checkCategory(kind: BrainKind, categoryId: number | null | undefined): void {
  if (categoryId == null) return;
  if (kind !== "idea") throw invalid("Only an idea has a category.");
  requireIdeaCategory(categoryId);
}
const sourceOf = ({ sourceType, sourceId }: Pick<BrainItem, "sourceType" | "sourceId">): BrainSource | null => (sourceType && sourceId !== null ? { type: sourceType, id: sourceId } : null);

function requireItem(itemId: number): BrainItem {
  const row = getDb().select().from(brainItems).where(and(eq(brainItems.id, itemId), isLive)).get();
  // A draft that is still to be written has nothing to show.
  if (!row || row.text === "") throw notFound("That isn't in Brain.");
  return row;
}

function requireKept(itemId: number): BrainItem {
  const row = requireItem(itemId);
  if (row.draft) throw conflict("It's still a draft. Keep it first.");
  return row;
}

/** What it came from, in a few words. */
function sourceTitle(source: BrainSource | null): string {
  if (!source) return "";
  const record = sourceRecord(source);
  return record ? (recordView(record)?.title ?? "") : "";
}

const reindex = (itemId: number, row: Pick<BrainItem, "sourceType" | "sourceId">) => indexItem(itemId, sourceTitle(sourceOf(row)));

function requireSource(source: BrainSource): void {
  const db = getDb();
  if (source.type === "capture") {
    if (!db.select({ id: inboxItems.id }).from(inboxItems).where(eq(inboxItems.id, source.id)).get()) throw notFound("Unknown captured note.");
    return;
  }
  const record = sourceRecord(source);
  if (!record || !recordView(record)) throw notFound(`Unknown ${source.type}.`);
}

/** A shelf, the latest first. */
export function listBrain(kind: BrainKind): BrainRow[] {
  const categories = kind === "idea" ? categoriesOfIdeas() : undefined;
  return getDb().select().from(brainItems).where(and(isKept, eq(brainItems.kind, kind))).orderBy(desc(brainItems.createdAt), desc(brainItems.id)).all().map((row) => toRow(row, categories));
}

/** What each shelf holds. Ideas that are done don't count any more. */
export function brainCounts(): Record<BrainKind, number> {
  const counts = new Map(getDb().select({ kind: brainItems.kind, n: sql<number>`count(*)` }).from(brainItems).where(and(isKept, isNull(brainItems.doneAt))).groupBy(brainItems.kind).all().map(({ kind, n }) => [kind, n]));
  return { idea: counts.get("idea") ?? 0, lesson: counts.get("lesson") ?? 0, memory: counts.get("memory") ?? 0 };
}

const askState = (type: "expand_idea" | "find_connections" | "draft_lesson", itemId: number): AskState => ({
  queued: targetsWithOpenJob(type, "brain_items", [itemId]).has(itemId),
  stopped: stoppedJobs(type, "brain_items", [itemId]).get(itemId) ?? null,
});

export function getBrainItem(itemId: number): BrainView {
  const row = requireItem(itemId);
  const source = sourceOf(row);
  const photoKey = source?.type === "capture" ? getDb().select({ key: inboxItems.photoKey }).from(inboxItems).where(eq(inboxItems.id, source.id)).get()?.key : null;
  return {
    ...toRow(row, categoriesOfIdeas()),
    draft: row.draft,
    source: source && { type: source.type, title: sourceTitle(source) },
    photo: photoKey ? imageLinks(photoKey) : null,
    links: linksOf({ type: "brain", id: itemId }),
    expansion: row.expansion,
    expanding: askState("expand_idea", itemId),
    connecting: askState("find_connections", itemId),
    stillTrue: row.stillTrueOn === currentDay(),
  };
}

export function addBrainItem(input: BrainInput, writtenBy: Writer | null = null): BrainView {
  const { source = null, note = "", ...given } = parseInput(brainCreate, input);
  if (source) requireSource(source);
  checkCategory(given.kind, given.categoryId);
  return getDb().transaction((tx) => {
    const row = tx.insert(brainItems).values({ ...given, note, writtenBy, sourceType: source?.type, sourceId: source?.id, createdAt: new Date(), updatedAt: new Date() }).returning().get();
    reindex(row.id, row);
    return getBrainItem(row.id);
  });
}

/** A captured note sorted to Brain. Its first line is the sentence, and its photo comes along. */
export const addFromCapture = (inboxItemId: number, note: string, kind: BrainKind): BrainView => addBrainItem({ kind, ...splitNote(note), source: { type: "capture", id: inboxItemId } });

/** Changes the given fields. A sentence belongs to whoever rewrote it last: null is Egor. Claude leaves drafts to their job. */
export function updateBrainItem(itemId: number, patch: BrainPatch, writtenBy: Writer | null = null): BrainView {
  const { done, ...changes } = parseInput(brainUpdate, patch);
  if (done === undefined && Object.keys(changes).length === 0) throw invalid("Nothing to change.");
  return getDb().transaction((tx) => {
    const before = writtenBy ? requireKept(itemId) : requireItem(itemId);
    const kind = changes.kind ?? before.kind;
    checkCategory(kind, changes.categoryId);
    if (done && kind !== "idea") throw invalid("Only an idea can be done.");
    const doneAt = kind !== "idea" || done === false ? null : done ? (before.doneAt ?? new Date()) : before.doneAt;
    const rewritten = changes.text !== undefined && changes.text !== before.text;
    tx.update(brainItems).set({ ...changes, doneAt, ...(kind !== "idea" && { categoryId: null, taskId: null }), ...(rewritten && { writtenBy }), updatedAt: new Date() }).where(eq(brainItems.id, itemId)).run();
    if (changes.kind && changes.kind !== "idea") dismissOpenJobs("brain_items", itemId, "It isn't an idea any more.", "expand_idea");
    reindex(itemId, before);
    return getBrainItem(itemId);
  });
}

/** Hidden with its links, so Undo brings it all back. */
export function deleteBrainItem(itemId: number): void {
  const row = requireItem(itemId);
  getDb().transaction((tx) => {
    tx.update(brainItems).set({ deletedAt: new Date() }).where(eq(brainItems.id, itemId)).run();
    dismissOpenJobs("brain_items", itemId, "It was deleted.");
    reindex(itemId, row);
  });
}

export function restoreBrainItem(itemId: number): void {
  getDb().transaction((tx) => {
    const row = tx.update(brainItems).set({ deletedAt: null }).where(eq(brainItems.id, itemId)).returning().get();
    if (!row) throw notFound("That isn't in Brain.");
    reindex(itemId, row);
  });
}

/** What fits any of the queries, best first. */
export function searchBrain(queries: string[], limit?: number): BrainResult[] {
  const found = findItems(parseInput(searchQueries, queries), limit);
  const categories = categoriesOfIdeas();
  const rows = new Map(getDb().select().from(brainItems).where(and(isKept, inArray(brainItems.id, found.map((one) => one.id)))).all().map((row) => [row.id, toRow(row, categories)]));
  return found.flatMap(({ id: itemId, score, matches }) => {
    const row = rows.get(itemId);
    return row ? [{ ...row, score, matches }] : [];
  });
}

// The lesson of the day -----------------------------------------------------------------------------

/** The lesson on Today and in Brain. The first look of the day picks it and notes that it was shown, so it stays the same until tomorrow. */
export function lessonOfTheDay(today = currentDay()): (BrainRow & { stillTrue: boolean }) | null {
  // One written today is still fresh.
  const lessons = getDb().select().from(brainItems).where(and(isKept, eq(brainItems.kind, "lesson"))).orderBy(asc(brainItems.id)).all().filter((row) => row.lastShownOn === today || dayFor(row.createdAt, currentDayEndHour()) < today);
  const lesson = lessonToShow(lessons, today);
  if (!lesson) return null;
  if (lesson.lastShownOn !== today) getDb().update(brainItems).set({ lastShownOn: today }).where(eq(brainItems.id, lesson.id)).run();
  return { ...toRow(lesson), stillTrue: lesson.stillTrueOn === today };
}

export type LessonsWritten = { count: number; /** The one that held. */ held: { id: number; text: string; stillTrueCount: number } };

/** The lessons added between two days, for Wrapped. null: none was. */
export function lessonsWritten(from: string, to: string): LessonsWritten | null {
  const own = getDb()
    .select()
    .from(brainItems)
    .where(and(isKept, eq(brainItems.kind, "lesson")))
    .orderBy(desc(brainItems.createdAt), desc(brainItems.id))
    .all()
    .filter((row) => {
      const day = dayFor(row.createdAt, currentDayEndHour());
      return from <= day && day <= to;
    });
  const held = lessonThatHeld(own);
  return held && { count: own.length, held: { id: held.id, text: held.text, stillTrueCount: held.stillTrueCount } };
}

/** Egor says a lesson still holds, once a day: it then stays away for longer. */
export function setStillTrue(itemId: number, stillTrue: boolean): void {
  const row = requireKept(itemId);
  if (row.kind !== "lesson") throw invalid("Only a lesson can still be true.");
  const today = currentDay();
  if ((row.stillTrueOn === today) === stillTrue) return;
  getDb()
    .update(brainItems)
    .set({ stillTrueOn: stillTrue ? today : null, stillTrueCount: row.stillTrueCount + (stillTrue ? 1 : -1), ...(stillTrue && { lastShownOn: today }) })
    .where(eq(brainItems.id, itemId))
    .run();
}

// Drafts --------------------------------------------------------------------------------------------

export type LessonDraft = { id: number; /** null while it's still to be written. */ text: string | null; writtenBy: Writer | null } & AskState;

const isDraftOf = ({ type, id: sourceId }: DraftSource) => and(isLive, eq(brainItems.draft, true), eq(brainItems.sourceType, type), eq(brainItems.sourceId, sourceId));

/** The lesson being drafted from a record, one at a time. */
export function lessonDraftOf(source: DraftSource): LessonDraft | null {
  const row = getDb().select().from(brainItems).where(isDraftOf(source)).orderBy(desc(brainItems.id)).get();
  return row ? { id: row.id, text: row.text || null, writtenBy: row.writtenBy, ...askState("draft_lesson", row.id) } : null;
}

/** An empty draft for a record's next lesson, or the one there is. */
export function startDraft(source: DraftSource): number {
  requireSource(source);
  const existing = lessonDraftOf(source);
  if (existing) {
    if (existing.text !== null) throw conflict("There's a draft to look at already.");
    return existing.id;
  }
  return getDb().insert(brainItems).values({ kind: "lesson", text: "", draft: true, sourceType: source.type, sourceId: source.id, updatedAt: new Date() }).returning().get().id;
}

/** Takes back a draft that hasn't been written. */
export function dropDraft(source: DraftSource): void {
  getDb().delete(brainItems).where(and(isDraftOf(source), eq(brainItems.text, ""))).run();
}

export const isWaitingDraft = (itemId: number): boolean => getDb().select({ id: brainItems.id }).from(brainItems).where(and(eq(brainItems.id, itemId), isLive, eq(brainItems.draft, true), eq(brainItems.text, ""))).get() !== undefined;
/** What a draft is to be written from. */
export function draftSource(itemId: number): BrainSource | null {
  const row = getDb().select({ sourceType: brainItems.sourceType, sourceId: brainItems.sourceId }).from(brainItems).where(eq(brainItems.id, itemId)).get();
  return row ? sourceOf(row) : null;
}

export function writeDraft(itemId: number, { text, note = "" }: z.output<typeof lessonDraft>, writtenBy: Writer): void {
  if (!isWaitingDraft(itemId)) throw notFound("That draft is gone.");
  getDb().update(brainItems).set({ text, note, writtenBy, updatedAt: new Date() }).where(eq(brainItems.id, itemId)).run();
}

/** The draft becomes one of Egor's lessons, still marked as Claude's words. */
export function keepDraft(itemId: number): BrainView {
  return getDb().transaction((tx) => {
    const row = requireItem(itemId);
    tx.update(brainItems).set({ draft: false, createdAt: new Date(), updatedAt: new Date() }).where(eq(brainItems.id, itemId)).run();
    reindex(itemId, row);
    return getBrainItem(itemId);
  });
}

// An idea, one stage further ---------------------------------------------------------------------------

export function canExpand(itemId: number): boolean {
  return getDb().select({ id: brainItems.id }).from(brainItems).where(and(eq(brainItems.id, itemId), isKept, eq(brainItems.kind, "idea"))).get() !== undefined;
}
export const isInBrain = (itemId: number): boolean => getDb().select({ id: brainItems.id }).from(brainItems).where(and(eq(brainItems.id, itemId), isKept)).get() !== undefined;

export function setExpansion(itemId: number, { steps, tasks }: z.output<typeof ideaExpansion>, by: Writer): void {
  requireKept(itemId);
  const expansion: Expansion = { steps, tasks: tasks.map((title) => ({ title, state: "suggested", taskId: null })), by, at: new Date().toISOString() };
  getDb().update(brainItems).set({ expansion, updatedAt: new Date() }).where(eq(brainItems.id, itemId)).run();
}

/** Adds one suggested task to the Inbox list, linked to its idea, or lets it go. */
export function decideTask(itemId: number, index: number, add: boolean): TaskItem | null {
  return getDb().transaction((tx) => {
    const { expansion } = requireKept(itemId);
    const wanted = expansion?.tasks[index];
    if (!expansion || !wanted) throw notFound("That isn't suggested any more.");
    if (wanted.state !== "suggested") throw conflict(wanted.state === "added" ? "That task is added already." : "You left that one out.");
    const task = add ? createTask({ title: wanted.title }) : null;
    if (task) linkRecords({ type: "brain", id: itemId }, { type: "task", id: task.id });
    const tasks = expansion.tasks.map((one, at) => (at === index ? { ...one, state: add ? ("added" as const) : ("dropped" as const), taskId: task?.id ?? null } : one));
    tx.update(brainItems).set({ expansion: { ...expansion, tasks } }).where(eq(brainItems.id, itemId)).run();
    return task;
  });
}

/** "Make it a task" on an idea: the idea stays, with the task linked to it, and is done when the task is. */
export function taskFromIdea(itemId: number): TaskItem {
  const { text, note } = requireKept(itemId);
  return getDb().transaction(() => {
    const long = text.length > MAX_TITLE;
    const task = createTask({ title: long ? `${text.slice(0, MAX_TITLE - 1).trimEnd()}…` : text, notes: [long && text, note].filter(Boolean).join("\n\n").slice(0, MAX_NOTES) });
    linkRecords({ type: "brain", id: itemId }, { type: "task", id: task.id });
    getDb().update(brainItems).set({ taskId: task.id, doneAt: null }).where(eq(brainItems.id, itemId)).run();
    return task;
  });
}

/** What a job on each of these is called: its sentence, or what a draft is about. */
export function brainNames(ids: number[]): Map<number, string> {
  const rows = getDb().select().from(brainItems).where(inArray(brainItems.id, ids)).all();
  return new Map(rows.map((row) => [row.id, row.text || `From ${sourceTitle(sourceOf(row))}`]));
}

// What waits for Egor ----------------------------------------------------------------------------------

export type Waiting = { id: number; kind: BrainKind; text: string; draft: boolean; links: number; tasks: number };

/** Drafts to keep, and items with links or tasks that were suggested and not looked at yet. */
export function waitingInBrain(): Waiting[] {
  const rows = getDb().select().from(brainItems).where(and(isLive, ne(brainItems.text, ""))).orderBy(desc(brainItems.updatedAt)).all();
  const links = suggestionsOn("brain", rows.map((row) => row.id));
  return rows
    .map(({ id: itemId, kind, text, draft, expansion }) => ({ id: itemId, kind, text, draft, links: links.get(itemId) ?? 0, tasks: expansion?.tasks.filter((task) => task.state === "suggested").length ?? 0 }))
    .filter(({ draft, links: suggested, tasks }) => draft || suggested > 0 || tasks > 0);
}
