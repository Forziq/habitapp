import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, settings, users } from "@/db/schema";
import { findBooks, fetchCover } from "@/server/book-lookup";
import { addBook, deleteBook, listBooks, openBooks, restoreBook, updateBook } from "@/server/services/books";
import { createHabit, deleteHabit, getHabit, setHabitLog, skipDay, startTimer, updateHabit } from "@/server/services/habits";
import { deleteReading, finishTask, getBook, logHabit, logReading, readingLog, restoreReading, stopHabitTimer, updateReading, waitingReading } from "@/server/services/reading";
import { search } from "@/server/services/search";
import { setClaudeAccess } from "@/server/services/settings";
import { createTask, listTasks, reopenTask, updateTask } from "@/server/services/tasks";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

const TODAY = "2026-12-16";
const YESTERDAY = "2026-12-15";

beforeEach(() => {
  freshDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-16T20:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const at = (iso: string) => vi.setSystemTime(new Date(iso));
const newBook = (title = "Atomic Habits") => addBook({ title, author: "James Clear" });
const chapterHabit = (bookId: number) => createHabit({ name: "1 chapter a day", bookId });

describe("books", () => {
  it("keeps the dates that follow from the status", () => {
    const book = newBook();
    expect(book).toMatchObject({ status: "backlog", startedOn: null, finishedOn: null, daysRead: 0, cover: null });
    expect(updateBook(book.id, { status: "in_progress" })).toMatchObject({ startedOn: TODAY, finishedOn: null });
    at("2026-12-20T20:00:00Z");
    expect(updateBook(book.id, { status: "done", rating: 4, take: "  Small   steps " })).toMatchObject({ startedOn: TODAY, finishedOn: "2026-12-20", rating: 4, take: "Small steps" });
    expect(updateBook(book.id, { take: "" })).toMatchObject({ finishedOn: "2026-12-20", rating: 4 });
    expect(updateBook(book.id, { status: "in_progress" })).toMatchObject({ startedOn: TODAY, finishedOn: null });
    expect(updateBook(book.id, { status: "backlog" })).toMatchObject({ startedOn: null, finishedOn: null });
  });

  it("refuses the same book twice, but not one of the same name by someone else", () => {
    const book = newBook();
    expect(() => addBook({ title: "atomic habits", author: "james clear" })).toThrow("here already");
    expect(addBook({ title: "Atomic Habits", author: "Someone Else" }).id).not.toBe(book.id);
    expect(updateBook(book.id, { title: "Atomic habits" }).title).toBe("Atomic habits");
    expect(() => addBook({ title: "   " })).toThrow("Give the book a title.");
  });

  it("lists what is being read first, latest first, then what is to read and what is read", () => {
    const [a, b, c, d] = ["A", "B", "C", "D"].map((title) => addBook({ title }));
    updateBook(a.id, { status: "done" });
    logReading({ bookId: c.id, summary: "Started", date: YESTERDAY });
    logReading({ bookId: d.id, summary: "Started" });
    expect(listBooks().map((book) => book.title)).toEqual(["D", "C", "B", "A"]);
    expect(openBooks().map((book) => book.id)).toEqual([d.id, c.id, b.id]);
  });
});

describe("a habit about a book", () => {
  it("asks once it's ticked, and keeps the answer with the book", () => {
    const book = newBook();
    const habit = chapterHabit(book.id);
    expect(habit.book).toEqual({ id: book.id, title: "Atomic Habits", status: "backlog" });

    const { reading } = logHabit(habit.id, TODAY, 1);
    expect(reading).toEqual({ book: { id: book.id, title: "Atomic Habits" }, date: TODAY, from: "1 chapter a day", habitId: habit.id, taskId: null, entry: null });

    logReading({ bookId: book.id, habitId: habit.id, date: TODAY, summary: "Cue, craving, response, reward.", position: "Chapter 3" });
    expect(getBook(book.id)).toMatchObject({
      status: "in_progress",
      startedOn: TODAY,
      daysRead: 1,
      lastRead: TODAY,
      position: "Chapter 3",
      log: [{ date: TODAY, summary: "Cue, craving, response, reward.", position: "Chapter 3", from: "1 chapter a day" }],
      waiting: [],
      sources: { habits: [{ id: habit.id, name: "1 chapter a day" }], tasks: [] },
    });
  });

  it("asks nothing without a book, for an untick, or when it was done already", () => {
    const plain = createHabit({ name: "Stretch" });
    expect(logHabit(plain.id, TODAY, 1).reading).toBeNull();
    const habit = chapterHabit(newBook().id);
    logHabit(habit.id, TODAY, 1);
    expect(logHabit(habit.id, TODAY, 1).reading).toBeNull();
    expect(logHabit(habit.id, TODAY, 0).reading).toBeNull();
  });

  it("opens the same summary when it's ticked again, and never writes a second", () => {
    const book = newBook();
    const habit = chapterHabit(book.id);
    logHabit(habit.id, TODAY, 1);
    logReading({ bookId: book.id, habitId: habit.id, date: TODAY, summary: "First" });
    logHabit(habit.id, TODAY, 0);
    expect(getBook(book.id).log).toHaveLength(1);
    expect(logHabit(habit.id, TODAY, 1).reading?.entry).toEqual({ summary: "First", position: "" });
    logReading({ bookId: book.id, habitId: habit.id, date: TODAY, summary: "Better", position: "p. 40" });
    expect(getBook(book.id).log.map((entry) => entry.summary)).toEqual(["Better"]);
  });

  it("asks when a count reaches its target, not before or after", () => {
    const habit = createHabit({ name: "Pages", type: "count", target: 20, unit: "pages", bookId: newBook().id });
    expect(logHabit(habit.id, TODAY, 10).reading).toBeNull();
    expect(logHabit(habit.id, TODAY, 20).reading).not.toBeNull();
    expect(logHabit(habit.id, TODAY, 30).reading).toBeNull();
  });

  it("asks when a timer gets the day done, for the day it was started on", () => {
    const habit = createHabit({ name: "Read", type: "duration", target: 30, bookId: newBook().id });
    startTimer(habit.id, new Date("2026-12-16T18:00:00Z"));
    at("2026-12-16T18:20:00Z");
    expect(stopHabitTimer(habit.id)).toMatchObject({ minutes: 20, reading: null });
    startTimer(habit.id, new Date("2026-12-16T19:00:00Z"));
    at("2026-12-16T19:20:00Z");
    expect(stopHabitTimer(habit.id)).toMatchObject({ minutes: 20, reading: { date: TODAY } });
  });

  it("counts a tick after midnight for the day before", () => {
    const book = newBook();
    const habit = chapterHabit(book.id);
    at("2026-12-17T01:30:00Z");
    logHabit(habit.id, TODAY, 1);
    expect(logReading({ bookId: book.id, summary: "Late" }).date).toBe(TODAY);
    expect(() => logReading({ bookId: book.id, summary: "Too soon", date: "2026-12-17" })).toThrow("hasn’t come yet");
  });

  it("waits a week for a summary that was put off, from the day it was linked", () => {
    const book = newBook();
    const habit = createHabit({ name: "1 chapter a day" });
    setHabitLog(habit.id, YESTERDAY, 1);
    updateHabit(habit.id, { bookId: book.id });
    expect(waitingReading()).toEqual([]);

    // Ticked by something outside the app.
    setHabitLog(habit.id, TODAY, 1);
    expect(getBook(book.id).waiting.map((prompt) => [prompt.date, prompt.from])).toEqual([[TODAY, "1 chapter a day"]]);
    at("2026-12-22T12:00:00Z");
    expect(waitingReading()).toHaveLength(1);
    at("2026-12-23T12:00:00Z");
    expect(waitingReading()).toEqual([]);
  });

  it("doesn't wait for a skipped day, one that isn't done, or a summary that was removed", () => {
    const book = newBook();
    const skipped = chapterHabit(book.id);
    skipDay(skipped.id, TODAY);
    const part = createHabit({ name: "Pages", type: "count", target: 20, bookId: book.id });
    setHabitLog(part.id, TODAY, 5);
    const read = createHabit({ name: "Evening read", bookId: book.id });
    setHabitLog(read.id, TODAY, 1);
    const entry = logReading({ bookId: book.id, habitId: read.id, date: TODAY, summary: "Oops" });
    deleteReading(entry.id);
    expect(waitingReading()).toEqual([]);
    expect(getBook(book.id).log).toEqual([]);
    restoreReading(entry.id);
    expect(getBook(book.id).log).toHaveLength(1);
  });

  it("stops asking when the book is read, and starts with the next one", () => {
    const [book, next] = [newBook(), newBook("Deep Work")];
    const habit = chapterHabit(book.id);
    updateBook(book.id, { status: "done" });
    expect(logHabit(habit.id, TODAY, 1).reading).toBeNull();
    expect(waitingReading()).toEqual([]);
    expect(getHabit(habit.id).book).toMatchObject({ status: "done" });
    // Saving the form with the read book still in it is fine; choosing a read one isn't.
    expect(updateHabit(habit.id, { name: "A chapter", bookId: book.id }).name).toBe("A chapter");
    expect(() => createHabit({ name: "Other", bookId: book.id })).toThrow("That book is read");
    updateHabit(habit.id, { bookId: next.id });
    expect(waitingReading().map((prompt) => prompt.book.title)).toEqual(["Deep Work"]);
  });

  it("keeps the log when the habit is unlinked, turned into a quit habit or deleted", () => {
    const book = newBook();
    const habit = chapterHabit(book.id);
    logReading({ bookId: book.id, habitId: habit.id, summary: "Kept" });
    expect(updateHabit(habit.id, { type: "quit" }).book).toBeNull();
    deleteHabit(habit.id);
    expect(getBook(book.id).log).toMatchObject([{ summary: "Kept", from: null }]);
  });

  it("hides a deleted book and brings it back with its links", () => {
    const book = newBook();
    const habit = chapterHabit(book.id);
    logReading({ bookId: book.id, habitId: habit.id, summary: "Kept" });
    deleteBook(book.id);
    expect(listBooks()).toEqual([]);
    expect(getHabit(habit.id).book).toBeNull();
    expect(readingLog({ limit: 10 })).toEqual([]);
    expect(logHabit(habit.id, TODAY, 1).reading).toBeNull();
    restoreBook(book.id);
    expect(getHabit(habit.id).book?.id).toBe(book.id);
    expect(getBook(book.id).log).toHaveLength(1);
  });
});

describe("a task about a book", () => {
  it("asks once it's completed, and a repeating one passes the book on", () => {
    const book = newBook();
    const task = createTask({ title: "Read a chapter", dueDate: TODAY, recurrence: { type: "daily" }, bookId: book.id });
    const { next, reading } = finishTask(task.id);
    expect(reading).toMatchObject({ book: { id: book.id }, date: TODAY, taskId: task.id, habitId: null });
    expect(next?.book?.id).toBe(book.id);
    expect(finishTask(task.id).reading).toBeNull();

    logReading({ bookId: book.id, taskId: task.id, date: TODAY, summary: "One" });
    reopenTask(task.id);
    expect(finishTask(task.id).reading?.entry?.summary).toBe("One");
    logReading({ bookId: book.id, taskId: task.id, date: TODAY, summary: "Two" });
    const detail = getBook(book.id);
    expect(detail.log.map((entry) => [entry.summary, entry.from])).toEqual([["Two", "Read a chapter"]]);
    expect(detail.sources.tasks).toMatchObject([{ title: "Read a chapter", repeats: true }]);
    expect(detail.waiting).toEqual([]);
  });

  it("can be linked and unlinked later, and waits when it was put off", () => {
    const book = newBook();
    const task = createTask({ title: "Read" });
    expect(task.book).toBeNull();
    expect(updateTask(task.id, { bookId: book.id }).book?.id).toBe(book.id);
    finishTask(task.id);
    expect(waitingReading()).toMatchObject([{ taskId: task.id, date: TODAY }]);
    expect(updateTask(task.id, { bookId: null }).book).toBeNull();
    expect(waitingReading()).toEqual([]);
    expect(listTasks()).toEqual([]);
  });
});

describe("the reading log", () => {
  it("can be added by hand, changed and searched", () => {
    const book = newBook();
    const entry = logReading({ bookId: book.id, date: YESTERDAY, summary: "The plateau of latent potential, and why ice melts at zero.", position: "Chapter 1" });
    logReading({ bookId: newBook("Deep Work").id, summary: "Shallow work spreads." });
    expect(updateReading(entry.id, { position: "Chapter 2" })).toMatchObject({ position: "Chapter 2", from: null });
    expect(() => updateReading(entry.id, { summary: "  " })).toThrow("Write what you read first.");
    expect(readingLog({ search: "ICE melts", limit: 10 }).map((found) => found.bookTitle)).toEqual(["Atomic Habits"]);
    expect(readingLog({ from: TODAY, limit: 10 }).map((found) => found.bookTitle)).toEqual(["Deep Work"]);
    expect(search("plateau")).toMatchObject({ books: [], reading: [{ bookId: book.id, date: YESTERDAY, text: expect.stringContaining("plateau") }] });
    expect(search("clear").books.map(({ title }) => title)).toEqual(["Deep Work", "Atomic Habits"]);
    expect(search("%").reading).toEqual([]);
  });
});

describe("Claude and the API", () => {
  const call = async (client: Awaited<ReturnType<typeof mcpClient>>, name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const text = (result.content as { text: string }[])[0].text;
    return result.isError ? text : JSON.parse(text);
  };

  it("lets Claude tick, ask, save the answer and read every summary", async () => {
    const client = await mcpClient(newToken("write"));
    const { book } = await call(client, "add_media", { title: "Atomic Habits", author: "James Clear" });
    const { habit } = await call(client, "create_habit", { name: "1 chapter a day", bookId: book.id });
    const { reading } = await call(client, "log_habit", { id: habit.id, value: 1 });
    expect(reading).toMatchObject({ book: { id: book.id }, date: TODAY, habitId: habit.id });
    await call(client, "log_reading", { bookId: reading.book.id, date: reading.date, habitId: reading.habitId, summary: "Make it obvious.", position: "Chapter 4" });

    expect(await call(client, "get_media", { id: book.id })).toMatchObject({ book: { status: "in_progress", position: "Chapter 4" }, log: [{ summary: "Make it obvious." }], waiting: [], habits: [{ name: "1 chapter a day" }] });
    expect(await call(client, "get_reading_log", { search: "obvious" })).toMatchObject({ entries: [{ bookTitle: "Atomic Habits", summary: "Make it obvious.", date: TODAY }] });
    expect((await call(client, "list_media")).books).toMatchObject([{ title: "Atomic Habits", daysRead: 1 }]);
    expect(getDb().select().from(activityLog).all().map((row) => row.summary)).toContainEqual(expect.stringMatching(/^Wrote about “Atomic Habits” for /));
  });

  it("reads with a read-only token, writes nothing with it, and is closed when Brain is switched off", async () => {
    const book = newBook();
    logReading({ bookId: book.id, summary: "Private thoughts" });
    const client = await mcpClient(newToken("read"));
    expect((await call(client, "get_reading_log")).entries).toHaveLength(1);
    const owner = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get();
    getDb().insert(settings).values({ userId: owner.id }).run();
    setClaudeAccess(owner.id, "brain", false);
    for (const [name, args] of [["get_reading_log", {}], ["get_media", { id: book.id }], ["list_media", {}]] as const) {
      expect(await call(client, name, args)).toContain("access to Brain is switched off");
    }
    expect(JSON.stringify(await call(client, "search", { q: "private" }))).not.toContain("Private thoughts");
    expect((await rest("POST", "/reading", { token: newToken("read"), body: { bookId: book.id, summary: "No" } })).status).toBe(403);
  });

  it("answers over REST", async () => {
    const token = newToken("write");
    const { body } = await rest("POST", "/media", { token, body: { title: "Deep Work", status: "in_progress" } });
    const task = await rest("POST", "/tasks", { token, body: { title: "Read", bookId: body.book.id } });
    const done = await rest("POST", `/tasks/${task.body.task.id}/complete`, { token });
    expect(done.body.reading).toMatchObject({ taskId: task.body.task.id, book: { title: "Deep Work" } });
    const saved = await rest("POST", "/reading", { token, body: { bookId: body.book.id, taskId: task.body.task.id, summary: "Focus" } });
    expect(await rest("PATCH", `/reading/${saved.body.entry.id}`, { token, body: { summary: "Focus is rare" } })).toMatchObject({ status: 200, body: { entry: { summary: "Focus is rare" } } });
    expect((await rest("GET", `/media/${body.book.id}`, { token })).body.log).toHaveLength(1);
    expect((await rest("GET", "/reading?search=rare", { token })).body.entries).toHaveLength(1);
    expect((await rest("GET", "/media/999", { token })).status).toBe(404);
  });
});

describe("finding a book", () => {
  it("reads Open Library's answer and leaves out what isn't a work", async () => {
    const fetched = vi.fn(async (url: string) => {
      void url;
      return Response.json({ docs: [{ key: "/works/OL17930368W", title: "Atomic Habits", author_name: ["James Clear"], first_publish_year: 2016, cover_i: 12539702 }, { key: "/books/1", title: "No" }, { key: "/works/OL2W", title: "Plain" }] });
    });
    vi.stubGlobal("fetch", fetched);
    expect(await findBooks("atomic & habits")).toEqual([
      { externalId: "/works/OL17930368W", title: "Atomic Habits", author: "James Clear", year: 2016, coverId: 12539702 },
      { externalId: "/works/OL2W", title: "Plain", author: "", year: null, coverId: null },
    ]);
    expect(fetched.mock.calls[0][0]).toContain("q=atomic+%26+habits");
  });

  it("does without when it's off or down", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 503 })));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await findBooks("deep work")).toBeNull();
    expect(await fetchCover(12)).toBeNull();
    vi.stubEnv("BOOKS_URL", "off");
    expect(await findBooks("deep work")).toBeNull();
  });
});
