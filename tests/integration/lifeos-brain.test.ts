import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, brainItems, settings, users } from "@/db/schema";
import type { DraftSource, RecordRef } from "@/lib/brain";
import { cancelJob, cancelLesson, completeJob, dismissJob, enqueueJob, getJob, listQueue, queueLesson } from "@/server/services/ai-queue";
import { runJob } from "@/server/services/ai-run";
import { setAiSettings } from "@/server/services/ai-spend";
import {
  addBrainItem, brainCounts, decideTask, deleteBrainItem, getBrainItem, keepDraft, lessonDraftOf, lessonOfTheDay, listBrain, restoreBrainItem, searchBrain, setStillTrue,
  taskFromIdea, updateBrainItem, waitingInBrain,
} from "@/server/services/brain";
import { createHabit } from "@/server/services/habits";
import { addCapture, listInbox, listKept, sortInboxItem } from "@/server/services/inbox";
import { linkable, linkRecords, linksOf, setLink, suggestLinks } from "@/server/services/links";
import { addPerson } from "@/server/services/people";
import { saveReview } from "@/server/services/reviews";
import { search } from "@/server/services/search";
import { setClaudeAccess } from "@/server/services/settings";
import { logStuck } from "@/server/services/stuck";
import { createTask, deleteTask, listTasks } from "@/server/services/tasks";
import { createTrade } from "@/server/services/trading";
import { ANSWERS, startFakeOpenRouter, TEXT_MODEL } from "../fake-openrouter";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

let fake: Awaited<ReturnType<typeof startFakeOpenRouter>>;
let ownerId: number;

beforeAll(async () => {
  fake = await startFakeOpenRouter();
});
afterAll(() => fake.stop());

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "test-secret-test-secret-test-secret-1234");
  vi.stubEnv("OPENROUTER_URL", fake.url);
  vi.stubEnv("OPENROUTER_API_KEY", "fake-key");
  vi.stubEnv("OPENROUTER_MODEL", TEXT_MODEL);
  freshDb();
  fake.asked.length = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-24T15:00:00Z"));
  ownerId = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get().id;
  getDb().insert(settings).values({ userId: ownerId }).run();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const day = (date: string) => vi.setSystemTime(new Date(`${date}T15:00:00Z`));
const lesson = (text: string) => addBrainItem({ kind: "lesson", text }).id;
const idea = (text: string, note = "") => addBrainItem({ kind: "idea", text, note }).id;
const brainRef = (id: number): RecordRef => ({ type: "brain", id });
const texts = (...queries: string[]) => searchBrain(queries).map(({ text }) => text);
const trade = (comment?: string) => createTrade({ source: "futures", instrument: "MES", direction: "long", entryAt: "2026-12-23 15:10", exitAt: "2026-12-23 15:30", entryPrice: "6000", exitPrice: "5995", stopPrice: "5995", size: "1", pnl: "-25", comment }).id;
const titles = (ref: RecordRef) => linksOf(ref).map(({ record }) => record.title);

describe("ideas, lessons and memories", () => {
  it("are kept on their shelves, changed, deleted and brought back", () => {
    const id = lesson("Wait for   the close\nbefore entering");
    idea("A bus app");
    expect(brainCounts()).toEqual({ idea: 1, lesson: 1, memory: 0 });
    expect(getBrainItem(id)).toMatchObject({ kind: "lesson", text: "Wait for the close before entering", date: "2026-12-24", writtenBy: null, draft: false, links: [] });
    updateBrainItem(id, { kind: "memory", note: "Said in the review" });
    expect(listBrain("memory")).toMatchObject([{ id, note: "Said in the review" }]);
    deleteBrainItem(id);
    expect([brainCounts().memory, texts("close")]).toEqual([0, []]);
    expect(() => getBrainItem(id)).toThrow("isn't in Brain");
    restoreBrainItem(id);
    expect(texts("close")).toEqual(["Wait for the close before entering"]);
    expect(() => addBrainItem({ kind: "idea", text: "  " })).toThrow("Write something");
    expect(() => addBrainItem({ kind: "idea", text: "a".repeat(301) })).toThrow("300 characters");
    expect(() => updateBrainItem(id, {})).toThrow("Nothing to change");
  });

  it("are found by any word in them, their kind and what they came from", () => {
    addBrainItem({ kind: "lesson", text: "Size down after two losses", source: { type: "trade", id: trade() } });
    idea("An app for bus times", "Dublin Bus has an open feed");
    addBrainItem({ kind: "memory", text: "Mam likes white lilies" });
    expect(texts("losing size")[0]).toBe("Size down after two losses");
    expect(texts("MES")).toEqual(["Size down after two losses"]);
    expect(texts("busses", "timetable feed")).toEqual(["An app for bus times"]);
    expect(texts("lillies")).toEqual(["Mam likes white lilies"]);
    expect(texts("ideas")).toEqual(["An app for bus times"]);
    expect(search("lily").brain).toMatchObject([{ kind: "memory", text: "Mam likes white lilies" }]);
    expect(texts("zebra")).toEqual([]);
  });

  it("come from the Inbox, with the first line as the sentence", () => {
    const { id } = addCapture("Learn the ukulele\nFrom Seán's old one.");
    sortInboxItem(id, "brain", {}, "hand", undefined, "memory");
    expect(listBrain("memory")).toMatchObject([{ text: "Learn the ukulele", note: "From Seán's old one." }]);
    sortInboxItem(addCapture("Plain").id, "brain");
    expect(listBrain("idea")).toMatchObject([{ text: "Plain" }]);
    expect([listInbox(), listKept()]).toEqual([[], []]);
    expect(() => sortInboxItem(addCapture("x").id, "task", {}, "hand", undefined, "idea")).toThrow("only goes with destination brain");
    const queued = enqueueJob("sort_inbox", addCapture("Never trade tired").id);
    completeJob({ id: queued.id, destination: "brain", brainKind: "lesson" });
    expect(listBrain("lesson")).toMatchObject([{ text: "Never trade tired" }]);
  });
});

describe("links", () => {
  it("join any two records, seen from both", () => {
    const item = idea("A bus app");
    const task = createTask({ title: "Ask for the feed" });
    const person = addPerson({ name: "Aoife" });
    const habit = createHabit({ name: "Read" });
    linkRecords({ type: "task", id: task.id }, brainRef(item));
    linkRecords(brainRef(item), { type: "person", id: person.id });
    linkRecords({ type: "habit", id: habit.id }, { type: "person", id: person.id });
    // The same pair the other way round is the same link.
    linkRecords(brainRef(item), { type: "task", id: task.id });
    expect(titles(brainRef(item))).toEqual(["Ask for the feed", "Aoife"]);
    expect(titles({ type: "person", id: person.id })).toEqual(["A bus app", "Read"]);
    expect(linksOf({ type: "task", id: task.id })[0].record).toMatchObject({ type: "brain", icon: "idea", href: `/brain/ideas/${item}` });
    deleteTask(task.id);
    expect(titles(brainRef(item))).toEqual(["Aoife"]);
    expect(() => linkRecords(brainRef(item), brainRef(item))).toThrow("same thing twice");
    expect(() => linkRecords(brainRef(item), { type: "goal", id: 9 })).toThrow("Unknown goal");
  });

  it("show where a lesson came from on both sides, a stall on its task", () => {
    const tradeId = trade();
    const fromTrade = addBrainItem({ kind: "lesson", text: "Wait for the close", source: { type: "trade", id: tradeId } }).id;
    expect(linksOf(brainRef(fromTrade))).toMatchObject([{ id: null, record: { type: "trade", title: "MES long, 23 Dec" } }]);
    expect(linksOf({ type: "trade", id: tradeId })).toMatchObject([{ id: null, record: { title: "Wait for the close" } }]);
    // Linking the two as well doesn't show it twice.
    linkRecords(brainRef(fromTrade), { type: "trade", id: tradeId });
    expect(linksOf(brainRef(fromTrade))).toHaveLength(1);

    const task = createTask({ title: "Essay" });
    const stall = logStuck({ taskId: task.id, reason: "unclear" });
    const fromStall = addBrainItem({ kind: "lesson", text: "Ask what they want first", source: { type: "stall", id: stall.id } });
    expect(fromStall.source).toEqual({ type: "stall", title: "Stuck on Essay: unclear" });
    expect(titles({ type: "task", id: task.id })).toEqual(["Ask what they want first"]);
    expect(() => addBrainItem({ kind: "lesson", text: "x", source: { type: "stall", id: 99 } })).toThrow("Unknown stuck log");
  });

  it("suggested ones wait, and one that was removed isn't suggested again", () => {
    const [a, b, c] = [idea("One"), idea("Two"), idea("Three")];
    linkRecords(brainRef(a), brainRef(b));
    expect(suggestLinks(brainRef(a), [{ ...brainRef(b), reason: "x" }, { ...brainRef(c), reason: "Both count" }, { ...brainRef(c), reason: "again" }, { type: "goal", id: 5, reason: "gone" }, { ...brainRef(a), reason: "itself" }], "claude")).toBe(1);
    const [, suggested] = linksOf(brainRef(a));
    expect(suggested).toMatchObject({ suggested: true, reason: "Both count", writtenBy: "claude", record: { title: "Three" } });
    expect(waitingInBrain().map(({ id, links }) => [id, links]).sort()).toEqual([[a, 1], [c, 1]]);
    setLink(suggested.id!, "removed");
    expect(suggestLinks(brainRef(c), [{ ...brainRef(a), reason: "Both count" }], "claude")).toBe(0);
    expect(titles(brainRef(a))).toEqual(["Two"]);
    setLink(suggested.id!, "kept");
    expect(titles(brainRef(a))).toEqual(["Two", "Three"]);
  });

  it("can be looked for over everything", () => {
    const own = idea("Gold alerts");
    addPerson({ name: "Daniel", facts: ["Trades gold"] });
    createTask({ title: "Read about gold" });
    trade();
    expect(linkable(brainRef(own), "gold").map(({ type, title }) => [type, title])).toEqual([["person", "Daniel"], ["task", "Read about gold"]]);
    expect(linkable(brainRef(own), "mes").map(({ type }) => type)).toEqual(["trade"]);
    const other = idea("Another");
    expect(linkable(brainRef(own), "").map(({ id }) => id)).toEqual([other]);
  });
});

describe("the lesson of the day", () => {
  it("is the same all day, then the one that waited longest, and rests in between", () => {
    const [first, second] = [lesson("First"), lesson("Second")];
    idea("Not a lesson");
    // Written today: still fresh.
    expect(lessonOfTheDay()).toBeNull();
    day("2026-12-25");
    expect([lessonOfTheDay()?.id, lessonOfTheDay()?.id]).toEqual([first, first]);
    day("2026-12-26");
    expect(lessonOfTheDay()?.id).toBe(second);
    day("2026-12-27");
    expect(lessonOfTheDay()).toBeNull();
    day("2026-12-28");
    expect(lessonOfTheDay()?.id).toBe(first);
  });

  it("stays away longer once it's still true, and only counts once a day", () => {
    const id = lesson("First");
    day("2026-12-25");
    lessonOfTheDay();
    setStillTrue(id, true);
    setStillTrue(id, true);
    expect(getBrainItem(id).stillTrue).toBe(true);
    day("2026-12-28");
    expect(lessonOfTheDay()).toBeNull();
    day("2027-01-01");
    expect(lessonOfTheDay()).toMatchObject({ id, stillTrue: false });
    setStillTrue(id, true);
    setStillTrue(id, false);
    expect(getDb().select({ n: brainItems.stillTrueCount }).from(brainItems).where(eq(brainItems.id, id)).get()).toEqual({ n: 1 });
    expect(() => setStillTrue(idea("x"), true)).toThrow("Only a lesson");
  });
});

describe("what Claude can do", () => {
  it("drafts a lesson from a trade, which isn't in Brain until it's kept", () => {
    const source: DraftSource = { type: "trade", id: trade("Got in early again") };
    addBrainItem({ kind: "lesson", text: "Use the plan", source });
    const job = queueLesson(source);
    expect(queueLesson(source).id).toBe(job.id);
    expect(listQueue().groups).toMatchObject([{ type: "review_trade" }, { type: "draft_lesson", jobs: [{ summary: "From MES long, 23 Dec" }] }]);
    expect(lessonDraftOf(source)).toMatchObject({ text: null, queued: true });
    const detail = getJob(job.id);
    expect(detail).toMatchObject({ trade: { comments: [{ body: "Got in early again" }] }, lessons: ["Use the plan"], brain: null, candidates: [] });
    expect(() => completeJob({ id: job.id })).toThrow("needs lesson");
    completeJob({ id: job.id, lesson: { text: "Wait for the close.", note: "Two minutes early." } });

    const draft = lessonDraftOf(source)!;
    expect(draft).toMatchObject({ text: "Wait for the close.", writtenBy: "claude", queued: false });
    expect([brainCounts().lesson, texts("close")]).toEqual([1, []]);
    expect(waitingInBrain()).toMatchObject([{ id: draft.id, draft: true }]);
    expect(() => queueLesson(source)).toThrow("a draft to look at already");
    expect(keepDraft(draft.id)).toMatchObject({ draft: false, writtenBy: "claude", note: "Two minutes early." });
    expect([lessonDraftOf(source), texts("close"), waitingInBrain()]).toEqual([null, ["Wait for the close."], []]);
    // His own words from the moment he rewrites it.
    expect(updateBrainItem(draft.id, { text: "Wait for the 5-minute close." }).writtenBy).toBeNull();
  });

  it("takes a draft back, or hears why there is none", () => {
    const source: DraftSource = { type: "trade", id: trade() };
    queueLesson(source);
    cancelLesson(source);
    expect([lessonDraftOf(source), listQueue().counts.draft_lesson]).toEqual([null, 0]);
    dismissJob(queueLesson(source).id, "Nothing to learn here");
    expect(lessonDraftOf(source)).toMatchObject({ text: null, queued: false, stopped: { by: "claude", reason: "Nothing to learn here" } });
    queueLesson(source);
    expect(lessonDraftOf(source)).toMatchObject({ queued: true, stopped: null });
  });

  it("drafts from a review, with what he set out to change", () => {
    const review = saveReview({ month: "2026-12", change: "Phone out of the bedroom" });
    const job = queueLesson({ type: "review", id: review.id });
    expect(getJob(job.id).review).toEqual({ kind: "month", period: "2026-12", change: "Phone out of the bedroom", patterns: [] });
    completeJob({ id: job.id, lesson: { text: "Charge the phone in the kitchen." } });
    expect(titles(brainRef(lessonDraftOf({ type: "review", id: review.id })!.id))).toEqual(["Review of December"]);
  });

  it("expands an idea, and adds its tasks only one by one", () => {
    const id = idea("A bus app");
    expect(() => enqueueJob("expand_idea", lesson("x"))).toThrow("Unknown idea");
    const job = enqueueJob("expand_idea", id);
    completeJob({ id: job.id, expansion: { steps: ["One page"], tasks: ["Sketch it", "Name it"] } });
    expect([listTasks(), waitingInBrain()]).toEqual([[], [expect.objectContaining({ id, tasks: 2 })]]);
    const task = decideTask(id, 0, true)!;
    decideTask(id, 1, false);
    expect(listTasks().map(({ title }) => title)).toEqual(["Sketch it"]);
    expect(getBrainItem(id)).toMatchObject({ expansion: { by: "claude", tasks: [{ state: "added", taskId: task.id }, { state: "dropped" }] }, links: [{ record: { title: "Sketch it" } }] });
    expect(waitingInBrain()).toEqual([]);
    expect(() => decideTask(id, 0, true)).toThrow("added already");
    expect(() => decideTask(id, 7, true)).toThrow("isn't suggested");
    expect(taskFromIdea(id).title).toBe("A bus app");
    enqueueJob("expand_idea", id);
    cancelJob("expand_idea", id);
    expect(getBrainItem(id).expanding).toMatchObject({ queued: false, stopped: { by: "egor" } });
  });

  it("finds connections among what he has", () => {
    const id = idea("Track bus times", "For college mornings");
    const near = idea("College mornings are slow");
    const habit = createHabit({ name: "Up at seven" });
    const job = enqueueJob("find_connections", id);
    const { brain, candidates } = getJob(job.id);
    expect(brain).toMatchObject({ text: "Track bus times", linked: [] });
    expect(candidates.map(({ type, id: one }) => [type, one])).toEqual([["brain", near], ["habit", habit.id]]);
    expect(completeJob({ id: job.id, links: [{ type: "habit", id: habit.id, reason: "Both are about getting out on time" }] }).job.result).toBe("Suggested 1 link.");
    expect(linksOf(brainRef(id))).toMatchObject([{ suggested: true, record: { title: "Up at seven" } }]);
    expect(completeJob({ id: enqueueJob("find_connections", id).id, links: [] }).job.result).toBe("Found nothing new to link.");
  });
});

describe("with OpenRouter", () => {
  beforeEach(() => setAiSettings(ownerId, { on: true }));
  const sent = () => JSON.stringify(fake.asked.at(-1)!.messages);

  it("does the same three jobs, marked with its model", async () => {
    const source: DraftSource = { type: "trade", id: trade() };
    const draft = queueLesson(source);
    await expect(runJob({ type: "draft_lesson", targetId: draft.targetId })).resolves.toMatchObject({ kind: "done", message: "Lesson drafted" });
    expect(lessonDraftOf(source)).toMatchObject({ text: (ANSWERS.lesson as { text: string }).text, writtenBy: TEXT_MODEL });

    const id = idea("A bus app");
    enqueueJob("expand_idea", id);
    await expect(runJob({ type: "expand_idea", targetId: id })).resolves.toMatchObject({ message: "Idea expanded" });
    expect(getBrainItem(id).expansion).toMatchObject({ by: TEXT_MODEL, tasks: [{ state: "suggested" }, {}] });
    expect(listTasks()).toEqual([]);
  });

  it("only links what it was shown, and is never told who he knows", async () => {
    const id = idea("A bus app");
    const other = idea("A train app");
    const person = addPerson({ name: "Zebedee" });
    linkRecords(brainRef(id), { type: "person", id: person.id });
    enqueueJob("find_connections", id);
    fake.reply({ json: { links: [{ type: "brain", id: other, reason: "Both are about getting there" }, { type: "person", id: person.id, reason: "made up" }, { type: "task", id: 77, reason: "made up" }] } });
    await expect(runJob({ type: "find_connections", targetId: id })).resolves.toMatchObject({ message: "1 link to look at" });
    expect(sent()).toContain("A train app");
    expect(sent()).not.toContain("Zebedee");
  });

  it("leaves the draft queued when it finds no lesson", async () => {
    const draft = queueLesson({ type: "trade", id: trade() });
    fake.reply({ json: { text: null, note: null } });
    await expect(runJob({ type: "draft_lesson", targetId: draft.targetId })).rejects.toThrow("nothing worth a lesson");
    expect(listQueue().counts.draft_lesson).toBe(1);
  });
});

describe("Claude and REST", () => {
  const read = (result: unknown) => JSON.parse((result as { content: { text: string }[] }).content[0].text);

  it("add, search, read and link, and log it without what was written", async () => {
    const task = createTask({ title: "Ask for the feed" });
    const client = await mcpClient(newToken("write"));
    const call = async (name: string, args: object = {}) => read(await client.callTool({ name, arguments: args as Record<string, unknown> }));
    const { item } = await call("add_brain_item", { kind: "idea", text: "A bus app", note: "With live times" });
    expect(await call("search_brain", { queries: ["buses", "live"] })).toEqual({ items: [{ id: item.id, kind: "idea", text: "A bus app", date: "2026-12-24", score: expect.any(Number), matched: ["With live times"] }] });
    expect(await call("link_records", { from: { type: "brain", id: item.id }, to: { type: "task", id: task.id } })).toMatchObject({ to: { title: "Ask for the feed" } });
    expect(await call("get_brain_item", { id: item.id })).toMatchObject({ item: { note: "With live times", writtenBy: null, linked: [{ type: "task", id: task.id, suggested: false }], nextSteps: [], suggestedTasks: [] } });
    expect(getDb().select({ entity: activityLog.entity, summary: activityLog.summary }).from(activityLog).all()).toEqual([
      { entity: "brain", summary: "Added an idea to Brain" },
      { entity: "link", summary: "Linked a Brain item and a task" },
    ]);
  });

  it("has the same over REST", async () => {
    const token = newToken("write");
    const tradeId = trade();
    expect((await rest("POST", "/brain", { token, body: { kind: "lesson", text: "Wait", source: { type: "trade", id: tradeId } } })).body.item).toMatchObject({ id: 1, source: { type: "trade", title: "MES long, 23 Dec" } });
    expect((await rest("POST", "/brain/search", { token: newToken("read"), body: { queries: ["waiting"] } })).body.items).toHaveLength(1);
    expect((await rest("GET", "/brain/1", { token })).status).toBe(200);
    expect((await rest("GET", "/brain/2", { token })).status).toBe(404);
    expect((await rest("POST", "/brain", { token: newToken("read"), body: { kind: "idea", text: "No" } })).status).toBe(403);
    expect((await rest("POST", "/links", { token, body: { from: { type: "brain", id: 1 }, to: { type: "goal", id: 1 } } })).status).toBe(404);
  });

  it("keeps back what is switched off for Claude", async () => {
    const tradeId = trade();
    const item = addBrainItem({ kind: "lesson", text: "Wait", source: { type: "trade", id: tradeId } });
    const person = addPerson({ name: "Zebedee" });
    linkRecords(brainRef(item.id), { type: "person", id: person.id });
    const draft = queueLesson({ type: "trade", id: tradeId });
    const connect = enqueueJob("find_connections", item.id);
    setClaudeAccess(ownerId, "trading", false);
    setClaudeAccess(ownerId, "people", false);
    const client = await mcpClient(newToken("write"));
    const call = (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: args });
    expect(read(await call("get_brain_item", { id: item.id }))).toMatchObject({ item: { source: null, linked: [] } });
    expect(await call("link_records", { from: { type: "brain", id: item.id }, to: { type: "person", id: person.id } })).toMatchObject({ isError: true, content: [{ text: expect.stringContaining("People is switched off") }] });
    expect(await call("get_ai_job", { id: draft.id })).toMatchObject({ isError: true, content: [{ text: expect.stringContaining("Trading is switched off") }] });
    expect(read(await call("list_ai_queue", {})).groups.map((group: { type: string }) => group.type)).toEqual(["find_connections"]);
    expect(read(await call("get_ai_job", { id: connect.id }))).toMatchObject({ brain: { source: null, linked: [] }, candidates: [] });
    setClaudeAccess(ownerId, "brain", false);
    const note = addCapture("x");
    for (const [name, args] of [["search_brain", { queries: ["wait"] }], ["add_brain_item", { kind: "idea", text: "x" }], ["sort_inbox_item", { id: note.id, destination: "brain" }]] as const) {
      expect(await call(name, args)).toMatchObject({ isError: true, content: [{ text: expect.stringContaining("Brain is switched off") }] });
    }
  });
});
