// The reading log: ticking a habit or task that is linked to a book asks what was read, and the answer is kept with the book.
import { and, asc, desc, eq, gte, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { habits, habitLogs, mediaItems, readingLogs, tasks, type ReadingLog } from "@/db/schema";
import { addDays, dayFor } from "@/lib/day";
import { isDone } from "@/lib/habits";
import { excerpt, POSITION_MAX, SUMMARY_MAX, WAITING_DAYS, type ReadingPrompt } from "@/lib/media";
import { bookItem, isLiveBook, listBooks, requireBook, startReading, type BookItem } from "./books";
import { invalid, notFound, parseInput } from "./errors";
import { listHabits, logRow, setHabitLog, stopTimer, updateHabit, type HabitSummary } from "./habits";
import { addMedia } from "./media-items";
import { currentDay, currentDayEndHour } from "./settings";
import { completeTask, listTasks, type TaskItem } from "./tasks";
import { calendarDate, id } from "./validation";

export type ReadingEntry = {
  id: number;
  bookId: number;
  bookTitle: string;
  date: string;
  summary: string;
  /** Where he got to. */
  position: string;
  /** The habit or task that was ticked, or null when it was added by hand. */
  from: string | null;
};

const isLive = isNull(readingLogs.deletedAt);

const summary = z.string().trim().min(1, "Write what you read first.").max(SUMMARY_MAX, `Keep it to ${SUMMARY_MAX.toLocaleString("en-GB")} characters.`);
const position = z.string().trim().max(POSITION_MAX, `Keep it to ${POSITION_MAX} characters.`);

export const readingInput = z.strictObject({
  bookId: id.describe("From list_media."),
  summary: summary.describe("What he read, in his own words. Ask him, never make it up."),
  position: position.optional().describe("Where he got to, e.g. Chapter 7."),
  date: calendarDate.optional().describe("The day he read it. Today if left out."),
  habitId: id.optional().describe("The habit this answers for, if it's about a tick."),
  taskId: id.optional().describe("The task this answers for, if it's about a tick."),
});
export type ReadingInput = z.input<typeof readingInput>;
export const readingPatch = z.strictObject({ summary: summary.optional(), position: position.optional() });

function entries(where?: ReturnType<typeof and>, limit = -1): ReadingEntry[] {
  return getDb()
    .select({
      id: readingLogs.id,
      bookId: readingLogs.mediaId,
      bookTitle: mediaItems.title,
      date: readingLogs.date,
      summary: readingLogs.summary,
      position: readingLogs.position,
      from: sql<string | null>`coalesce(${habits.name}, ${tasks.title})`,
    })
    .from(readingLogs)
    .innerJoin(mediaItems, eq(mediaItems.id, readingLogs.mediaId))
    .leftJoin(habits, eq(habits.id, readingLogs.habitId))
    .leftJoin(tasks, eq(tasks.id, readingLogs.taskId))
    .where(and(isLive, isLiveBook, where))
    .orderBy(desc(readingLogs.date), desc(readingLogs.id))
    .limit(limit)
    .all();
}

export const readingFilter = z.strictObject({
  bookId: id.optional().describe("Only this book."),
  from: calendarDate.optional(),
  to: calendarDate.optional(),
  search: z.string().trim().min(1).max(200).optional().describe("Words in the summary, the place or the book's title."),
  limit: z.number().int().min(1).max(200).default(50),
});

/** What he wrote, newest first, over one book or all of them. */
export function readingLog({ bookId, from, to, search, limit }: z.output<typeof readingFilter>): ReadingEntry[] {
  if (bookId !== undefined) requireBook(bookId);
  return entries(
    and(
      bookId === undefined ? undefined : eq(readingLogs.mediaId, bookId),
      from === undefined ? undefined : gte(readingLogs.date, from),
      to === undefined ? undefined : lte(readingLogs.date, to),
      search ? sql`instr(lower(${mediaItems.title} || char(10) || ${readingLogs.position} || char(10) || ${readingLogs.summary}), lower(${search})) > 0` : undefined,
    ),
    limit,
  );
}

function entryById(entryId: number): ReadingEntry {
  const [entry] = entries(eq(readingLogs.id, entryId));
  if (!entry) throw notFound("Unknown entry.");
  return entry;
}

// Asking ------------------------------------------------------------------------------------------

const written = (row: ReadingLog | undefined) => (row && row.deletedAt === null ? { summary: row.summary, position: row.position } : null);

function logOfHabit(habitId: number, date: string): ReadingLog | undefined {
  return getDb().select().from(readingLogs).where(and(eq(readingLogs.habitId, habitId), eq(readingLogs.date, date))).get();
}

function logOfTask(taskId: number): ReadingLog | undefined {
  return getDb().select().from(readingLogs).where(eq(readingLogs.taskId, taskId)).get();
}

/** The book to ask about: the one a summary was written for already, or the linked one while it isn't read yet. */
function bookToAsk(linked: number | null, row: ReadingLog | undefined): { id: number; title: string } | null {
  const answered = written(row) !== null;
  const bookId = answered ? row!.mediaId : linked;
  if (bookId === null) return null;
  const book = getDb().select().from(mediaItems).where(and(eq(mediaItems.id, bookId), isLiveBook)).get();
  if (!book || (!answered && book.status === "done")) return null;
  return { id: book.id, title: book.title };
}

function promptForHabit(habitId: number, date: string): ReadingPrompt | null {
  const habit = getDb().select({ name: habits.name, mediaId: habits.mediaId }).from(habits).where(eq(habits.id, habitId)).get();
  if (!habit) return null;
  const row = logOfHabit(habitId, date);
  const book = bookToAsk(habit.mediaId, row);
  return book && { book, date, from: habit.name, habitId, taskId: null, entry: written(row) };
}

function promptForTask(taskId: number): ReadingPrompt | null {
  const task = getDb().select({ title: tasks.title, mediaId: tasks.mediaId, completedAt: tasks.completedAt }).from(tasks).where(eq(tasks.id, taskId)).get();
  if (!task?.completedAt) return null;
  const row = logOfTask(taskId);
  const book = bookToAsk(task.mediaId, row);
  return book && { book, date: row?.date ?? dayFor(task.completedAt, currentDayEndHour()), from: task.title, habitId: null, taskId, entry: written(row) };
}

/** Sets a habit's value. When that is what gets the day done, it says what to ask. */
export function logHabit(habitId: number, date: string, value: number): { habit: HabitSummary; reading: ReadingPrompt | null } {
  const before = logRow(habitId, date);
  const habit = setHabitLog(habitId, date, value);
  const wasDone = before?.status === "done" && isDone(habit, before.value);
  return { habit, reading: !wasDone && isDone(habit, value) ? promptForHabit(habitId, date) : null };
}

/** Stops a habit's timer. When its minutes get the day done, it says what to ask. */
export function stopHabitTimer(habitId: number, save = true): ReturnType<typeof stopTimer> & { reading: ReadingPrompt | null } {
  const stopped = stopTimer(habitId, save);
  const value = logRow(habitId, stopped.date)?.value ?? 0;
  const reached = isDone(stopped.habit, value) && !isDone(stopped.habit, value - stopped.minutes);
  return { ...stopped, reading: reached ? promptForHabit(habitId, stopped.date) : null };
}

/** Completes a task and says what to ask, unless it was done already. */
export function finishTask(taskId: number): { task: TaskItem; next: TaskItem | null; reading: ReadingPrompt | null } {
  const wasDone = getDb().select({ at: tasks.completedAt }).from(tasks).where(eq(tasks.id, taskId)).get()?.at != null;
  const done = completeTask(taskId);
  return { ...done, reading: wasDone ? null : promptForTask(taskId) };
}

/**
 * The last week's ticks nobody wrote about, newest first: put off, or ticked outside the app (Reminders, the
 * widget, Apple Health). A habit counts from the day it was linked, and a summary that was removed isn't asked for again.
 */
export function waitingReading(today = currentDay()): ReadingPrompt[] {
  const db = getDb();
  const since = addDays(today, 1 - WAITING_DAYS);
  const days = db
    .select({ habitId: habits.id, type: habits.type, target: habits.target, date: habitLogs.date, value: habitLogs.value })
    .from(habitLogs)
    .innerJoin(habits, eq(habits.id, habitLogs.habitId))
    .innerJoin(mediaItems, eq(mediaItems.id, habits.mediaId))
    .leftJoin(readingLogs, and(eq(readingLogs.habitId, habits.id), eq(readingLogs.date, habitLogs.date)))
    .where(and(isLiveBook, isNull(readingLogs.id), eq(habitLogs.status, "done"), gte(habitLogs.date, since), lte(habitLogs.date, today), gte(habitLogs.date, habits.mediaSince)))
    .orderBy(asc(habits.sortOrder), asc(habits.id))
    .all();
  const done = db
    .select({ taskId: tasks.id, completedAt: tasks.completedAt })
    .from(tasks)
    .innerJoin(mediaItems, eq(mediaItems.id, tasks.mediaId))
    .leftJoin(readingLogs, eq(readingLogs.taskId, tasks.id))
    .where(and(isLiveBook, isNull(readingLogs.id), isNull(tasks.deletedAt), isNotNull(tasks.completedAt), gte(tasks.completedAt, new Date(Date.now() - (WAITING_DAYS + 1) * 86_400_000))))
    .all();
  return [
    ...days.filter((day) => isDone(day, day.value)).map((day) => promptForHabit(day.habitId, day.date)),
    ...done.map(({ taskId }) => promptForTask(taskId)),
  ]
    .filter((prompt) => prompt !== null && prompt.date >= since)
    .map((prompt) => prompt!)
    .sort((a, b) => b.date.localeCompare(a.date));
}

// Writing -----------------------------------------------------------------------------------------

/** Keeps a summary with its book. One for a habit's day or a task replaces what was written for it before. */
export function logReading(input: ReadingInput): ReadingEntry {
  const { bookId, summary, position = "", date: asked, habitId = null, taskId = null } = parseInput(readingInput, input);
  const today = currentDay();
  if (habitId !== null && taskId !== null) throw invalid("Give the habit or the task, not both.");
  if (asked !== undefined && asked > today) throw invalid("That day hasn’t come yet.");
  requireBook(bookId);
  const db = getDb();
  if (habitId !== null && !db.select({ id: habits.id }).from(habits).where(eq(habits.id, habitId)).get()) throw notFound("Unknown habit.");
  if (taskId !== null && !db.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.id, taskId), isNull(tasks.deletedAt))).get()) throw notFound("Unknown task.");
  const date = asked ?? today;
  const known = habitId !== null ? logOfHabit(habitId, date) : taskId !== null ? logOfTask(taskId) : undefined;
  return db.transaction((tx) => {
    startReading(bookId);
    const values = { mediaId: bookId, summary, position, deletedAt: null };
    const { id: entryId } = known
      ? tx.update(readingLogs).set(values).where(eq(readingLogs.id, known.id)).returning({ id: readingLogs.id }).get()
      : tx.insert(readingLogs).values({ ...values, date, habitId, taskId }).returning({ id: readingLogs.id }).get();
    return entryById(entryId);
  });
}

export function updateReading(entryId: number, patch: z.input<typeof readingPatch>): ReadingEntry {
  const changes = parseInput(readingPatch, patch);
  if (changes.summary === undefined && changes.position === undefined) throw invalid("Nothing to change.");
  entryById(entryId);
  getDb().update(readingLogs).set(changes).where(eq(readingLogs.id, entryId)).run();
  return entryById(entryId);
}

export function deleteReading(entryId: number): void {
  entryById(entryId);
  getDb().update(readingLogs).set({ deletedAt: new Date() }).where(eq(readingLogs.id, entryId)).run();
}

export function restoreReading(entryId: number): void {
  const { changes } = getDb().update(readingLogs).set({ deletedAt: null }).where(eq(readingLogs.id, entryId)).run();
  if (changes === 0) throw notFound("Unknown entry.");
}

// Pages -------------------------------------------------------------------------------------------

export type BookSources = { habits: { id: number; name: string; emoji: string }[]; tasks: { id: number; title: string; listId: number; repeats: boolean }[] };
export type BookDetail = BookItem & {
  log: ReadingEntry[];
  waiting: ReadingPrompt[];
  /** What asks about it. */
  sources: BookSources;
};

const habitSource = ({ id: habitId, name, emoji }: HabitSummary) => ({ id: habitId, name, emoji });
const taskSource = ({ id: taskId, title, listId, recurrence }: TaskItem) => ({ id: taskId, title, listId, repeats: recurrence !== null });

/** The habits that ask about a book, also when it's read. */
export const habitsAbout = (bookId: number): HabitSummary[] => listHabits().filter((habit) => !habit.archived && habit.book?.id === bookId);

/** Once a book is read: the habits about it go on with another one, from his books or new. */
export function linkNextBook(bookId: number, choice: { bookId: number } | { title: string }): BookItem {
  return getDb().transaction(() => {
    const next = "title" in choice ? addMedia({ kind: "book", title: choice.title }).id : choice.bookId;
    for (const habit of habitsAbout(bookId)) updateHabit(habit.id, { bookId: next });
    return bookItem(next);
  });
}

export function getBook(bookId: number): BookDetail {
  const book = bookItem(bookId);
  const linked = getDb().select({ id: tasks.id }).from(tasks).where(and(eq(tasks.mediaId, bookId), isNull(tasks.completedAt), isNull(tasks.deletedAt))).all();
  const open = new Set(linked.map((task) => task.id));
  return {
    ...book,
    log: entries(eq(readingLogs.mediaId, bookId)),
    waiting: waitingReading().filter((prompt) => prompt.book.id === bookId),
    sources: {
      habits: habitsAbout(bookId).map(habitSource),
      tasks: open.size === 0 ? [] : listTasks({ limit: 1000 }).filter((task) => open.has(task.id)).map(taskSource),
    },
  };
}

/** Habits and repeating tasks that could ask about a book. */
export function possibleSources(): { habits: (BookSources["habits"][number] & { bookId: number | null })[]; tasks: (BookSources["tasks"][number] & { bookId: number | null })[] } {
  return {
    habits: listHabits().filter((habit) => !habit.archived && habit.type !== "quit").map((habit) => ({ ...habitSource(habit), bookId: habit.book?.id ?? null })),
    tasks: listTasks({ limit: 1000 }).filter((task) => task.recurrence !== null || task.book !== null).map((task) => ({ ...taskSource(task), bookId: task.book?.id ?? null })),
  };
}

export type ReadingMatch = { id: number; bookId: number; bookTitle: string; date: string; text: string };

/** For the app's search: books by title or author, and summaries by their words. */
export function searchReading(query: string, limit: number): { books: { id: number; title: string; creator: string }[]; reading: ReadingMatch[] } {
  const wanted = query.toLowerCase();
  const matches = entries(or(sql`instr(lower(${readingLogs.summary}), lower(${query})) > 0`, sql`instr(lower(${readingLogs.position}), lower(${query})) > 0`), limit);
  return {
    books: listBooks().filter(({ title, creator }) => `${title}\n${creator}`.toLowerCase().includes(wanted)).slice(0, limit).map(({ id: bookId, title, creator }) => ({ id: bookId, title, creator })),
    reading: matches.map(({ id: entryId, bookId, bookTitle, date, summary: text, position: place }) => ({ id: entryId, bookId, bookTitle, date, text: text.toLowerCase().includes(wanted) ? excerpt(text, query) : place })),
  };
}
