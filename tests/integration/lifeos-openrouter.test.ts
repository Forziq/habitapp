import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, aiJobs, aiUsage, settings, users } from "@/db/schema";
import { PASTE_MAX_LENGTH, formatDollars } from "@/lib/ai";
import { storeImage } from "@/server/media";
import { addFoundTasks, readTasks } from "@/server/services/ai-paste";
import { completeJob, enqueueJob, getJob, listQueue } from "@/server/services/ai-queue";
import { runJob, saveSteps } from "@/server/services/ai-run";
import { aiStatus, setAiSettings } from "@/server/services/ai-spend";
import { addCapture, listInbox } from "@/server/services/inbox";
import { createList } from "@/server/services/lists";
import { createTask, listTasks } from "@/server/services/tasks";
import { createPlan, getPlan } from "@/server/services/trade-plans";
import { addComment, addListItem, createTrade, getTrade } from "@/server/services/trading";
import { getTradingDay, saveTradingDay } from "@/server/services/trading-days";
import { ANSWERS, startFakeOpenRouter, TEXT_MODEL, VISION_MODEL, type Asked } from "../fake-openrouter";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

let fake: Awaited<ReturnType<typeof startFakeOpenRouter>>;
let ownerId: number;
let mediaDir: string;

beforeAll(async () => {
  fake = await startFakeOpenRouter();
});
afterAll(() => fake.stop());

beforeEach(() => {
  mediaDir = mkdtempSync(path.join(tmpdir(), "habit-media-"));
  vi.stubEnv("MEDIA_DIR", mediaDir);
  vi.stubEnv("MEDIA_ACCOUNT", "");
  vi.stubEnv("BACKUP_ACCOUNT", "");
  vi.stubEnv("SESSION_SECRET", "test-secret-test-secret-test-secret-1234");
  vi.stubEnv("OPENROUTER_URL", fake.url);
  vi.stubEnv("OPENROUTER_API_KEY", "fake-key");
  vi.stubEnv("OPENROUTER_MODEL", VISION_MODEL);
  vi.spyOn(console, "error").mockImplementation(() => {});
  freshDb();
  fake.asked.length = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-21T16:00:00Z")); // a Monday
  ownerId = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get().id;
  getDb().insert(settings).values({ userId: ownerId }).run();
  setAiSettings(ownerId, { on: true });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(mediaDir, { recursive: true, force: true });
});

const jobs = () => getDb().select().from(aiJobs).all();
const job = (type: string) => jobs().findLast((row) => row.type === type)!;
const costs = () => getDb().select().from(aiUsage).all();
const textOf = (asked: Asked) => asked.messages[1].content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
const imagesOf = (asked: Asked) => asked.messages[1].content.filter((part) => part.type === "image_url");
const image = async () => storeImage("trade", await sharp({ create: { width: 40, height: 20, channels: 3, background: "#336699" } }).png().toBuffer());
const review = (more: object = {}) => ({ json: { ...ANSWERS.review, ...more } });

describe("the switch and the cap", () => {
  it("is off for a new account, and hidden until the server has a key", async () => {
    getDb().update(settings).set({ aiOn: false }).run();
    expect(aiStatus()).toMatchObject({ available: true, on: false, ready: false });
    await expect(readTasks("Buy milk")).rejects.toThrow("switched off");

    vi.stubEnv("OPENROUTER_API_KEY", "");
    expect(aiStatus()).toMatchObject({ available: false, on: false, ready: false, model: null });
    expect(() => setAiSettings(ownerId, { on: true })).toThrow("no OpenRouter key");
    expect(fake.asked).toEqual([]);
  });

  it("goes quiet if the key is taken off the server while it's on", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "");
    expect(aiStatus()).toMatchObject({ on: false, ready: false });
    await expect(readTasks("Buy milk")).rejects.toThrow("switched off");
  });

  it("needs a model", async () => {
    vi.stubEnv("OPENROUTER_MODEL", "");
    expect(aiStatus()).toMatchObject({ on: true, ready: false, model: null });
    await expect(readTasks("Buy milk")).rejects.toThrow("No model");
  });

  it("adds up what each call cost and stops at the cap until the next month in Dublin", async () => {
    setAiSettings(ownerId, { capCents: 100 });
    fake.reply({ json: ANSWERS.tasks, cost: 0.6 });
    await readTasks("one");
    expect(aiStatus()).toMatchObject({ ready: true, spentMicros: 600_000, averageMicros: 600_000 });
    fake.reply({ json: ANSWERS.tasks, cost: 0.5 });
    await readTasks("two");
    expect(aiStatus()).toMatchObject({ ready: false, spentMicros: 1_100_000, capCents: 100 });
    await expect(readTasks("three")).rejects.toThrow("limit is reached");
    expect(fake.asked).toHaveLength(2);

    vi.setSystemTime(new Date("2026-12-31T23:59:00Z"));
    expect(aiStatus().ready).toBe(false);
    vi.setSystemTime(new Date("2027-01-01T00:00:00Z"));
    expect(aiStatus()).toMatchObject({ ready: true, spentMicros: 0 });
  });

  it("only takes a sensible cap", () => {
    expect(() => setAiSettings(ownerId, { capCents: 0 })).toThrow("Use $1 to $100.");
    expect(() => setAiSettings(ownerId, { capCents: 10_100 })).toThrow("Use $1 to $100.");
  });

  it("counts an answer that couldn't be used: it was paid for", async () => {
    fake.reply({ content: "Sorry, I can't.", cost: 0.01 });
    await expect(readTasks("one")).rejects.toThrow("couldn’t be used");
    fake.reply({ json: ANSWERS.tasks, finish: "length", cost: 0.01 });
    await expect(readTasks("two")).rejects.toThrow("couldn’t be used");
    expect(aiStatus().spentMicros).toBe(20_000);
  });

  it("works the cost out from the model's prices if the answer doesn't say", async () => {
    fake.reply({ body: { choices: [{ finish_reason: "stop", message: { content: JSON.stringify(ANSWERS.tasks) } }], usage: { prompt_tokens: 1000, completion_tokens: 500 } } });
    await readTasks("one");
    expect(aiStatus().spentMicros).toBe(2000);
  });

  it("says what went wrong, and a refusal costs nothing", async () => {
    fake.reply({ status: 402 });
    await expect(readTasks("one")).rejects.toThrow("out of credit");
    fake.reply({ body: { error: { code: 429, message: "slow down" } } });
    await expect(readTasks("one")).rejects.toThrow("busy");
    vi.stubEnv("OPENROUTER_API_KEY", "wrong");
    await expect(readTasks("one")).rejects.toThrow("didn’t accept the key");
    expect(costs()).toEqual([]);
  });

  it("asks one question at a time, so two at once can't both slip under the cap", async () => {
    setAiSettings(ownerId, { capCents: 100 });
    fake.reply({ json: ANSWERS.tasks, cost: 1.2 });
    const [first, second] = await Promise.allSettled([readTasks("one"), readTasks("two")]);
    expect(first.status).toBe("fulfilled");
    expect(second).toMatchObject({ status: "rejected", reason: { message: expect.stringContaining("limit is reached") } });
    expect(fake.asked).toHaveLength(1);
    // One that fails doesn't hold up the next.
    setAiSettings(ownerId, { capCents: 1000 });
    fake.reply({ status: 503 });
    const [failed, next] = await Promise.allSettled([readTasks("three"), readTasks("four")]);
    expect([failed.status, next.status]).toEqual(["rejected", "fulfilled"]);
  });

  it("shows small amounts in full", () => {
    expect([0, 400, 9_999, 10_000, 1_840_000].map(formatDollars)).toEqual(["$0.00", "$0.0004", "$0.0100", "$0.01", "$1.84"]);
  });
});

describe("the question", () => {
  it("asks for strict JSON, from companies that don't train on it, and sends no key but the header's", async () => {
    await readTasks("Buy milk");
    const [asked] = fake.asked;
    expect(asked).toMatchObject({ model: VISION_MODEL, provider: { require_parameters: true, data_collection: "deny" }, reasoning: { effort: "low" } });
    const { strict, schema } = asked.response_format.json_schema;
    expect(strict).toBe(true);
    expect(schema).toMatchObject({ type: "object", additionalProperties: false, required: ["tasks"] });
    // Strict modes refuse limits, and want every field required.
    expect(JSON.stringify(schema)).not.toMatch(/maxLength|minLength|maximum|minimum|pattern|\$schema/);
    expect(JSON.stringify(asked)).not.toContain("fake-key");
  });

  it("leaves reasoning out for a model without it", async () => {
    vi.stubEnv("OPENROUTER_MODEL", TEXT_MODEL);
    await readTasks("Buy milk");
    expect(fake.asked[0].reasoning).toBeUndefined();
  });
});

describe("running a queued job", () => {
  it("shows a split first, and saves it only when Egor accepts it", async () => {
    const task = createTask({ title: "Write essay", energy: "high", subtasks: [{ title: "Find sources" }] });
    enqueueJob("split_task", task.id);
    const result = await runJob({ type: "split_task", targetId: task.id });
    expect(result).toEqual({ kind: "steps", title: "Write essay", steps: ["Open the document", "Write down three headings", "Fill in the first one"] });
    expect(textOf(fake.asked[0])).toContain("Find sources");
    // Nothing is saved, and Claude can still take the job.
    expect(listTasks()[0].subtasks).toHaveLength(1);
    expect(job("split_task")).toMatchObject({ status: "queued", claimedAt: null });

    saveSteps(task.id, ["Open the document", "My own step"]);
    expect(listTasks()[0].subtasks.map((step) => step.title)).toEqual(["Find sources", "Open the document", "My own step"]);
    expect(job("split_task").status).toBe("done");
    expect(() => saveSteps(task.id, ["Again"])).toThrow("isn’t queued any more");
  });

  it("tags energy", async () => {
    const task = createTask({ title: "Book dentist" });
    await expect(runJob({ type: "tag_energy", targetId: task.id })).resolves.toMatchObject({ kind: "done", message: "Energy: low" });
    expect(listTasks()[0].energy).toBe("low");
    expect(job("tag_energy")).toMatchObject({ status: "done", result: "Energy: low." });
    expect(costs()).toMatchObject([{ kind: "tag_energy", model: VISION_MODEL, costMicros: 400 }]);
  });

  it("sorts a note into a task on the list it names", async () => {
    createList("College");
    const note = addCapture("essay for marketing friday, it's urgent");
    enqueueJob("sort_inbox", note.id);
    fake.reply({ json: { destination: "task", title: "Marketing essay", list: "college", dueDate: "2026-12-25", dueTime: "25:99", priority: "high", brainKind: null } });
    await expect(runJob({ type: "sort_inbox", targetId: note.id })).resolves.toMatchObject({ message: "Added task “Marketing essay”", deletedItem: null });
    expect(listTasks()[0]).toMatchObject({ title: "Marketing essay", listName: "College", dueDate: "2026-12-25", dueTime: null, priority: 3 });
    expect(listInbox()).toEqual([]);
  });

  it("says which note it deleted, so that can be undone", async () => {
    const note = addCapture("asdf");
    enqueueJob("sort_inbox", note.id);
    fake.reply({ json: { ...ANSWERS.place, destination: "deleted", title: null } });
    await expect(runJob({ type: "sort_inbox", targetId: note.id })).resolves.toEqual({ kind: "done", message: "Deleted", deletedItem: note.id });
  });

  it("reviews a trade with its screenshots, says who wrote it, and leaves Egor's own fields alone", async () => {
    const shot = await image();
    const account = addListItem({ kind: "account", name: "Secret prop account" });
    const trade = createTrade({ instrument: "MES", direction: "long", entryAt: "2026-12-21 14:30", pnl: "100", accountId: account.id }, [shot]);
    fake.reply(review({ tradeFields: { ...ANSWERS.review["tradeFields" as never] as object, entryPrice: "6000.25", stopPrice: "not clear", pnl: "999" } }));
    await runJob({ type: "review_trade", targetId: trade.id });

    const [asked] = fake.asked;
    expect(imagesOf(asked)).toHaveLength(1);
    // Signed links, keys and the account's name aren't OpenRouter's business.
    expect(JSON.stringify(asked.messages[1].content[0])).not.toMatch(new RegExp(`${shot.key}|/api/media|Secret prop`));
    const after = getTrade(trade.id);
    expect(after).toMatchObject({ entryPrice: "6000.25", stopPrice: null, pnl: "100.00", fromScreenshot: ["entryPrice"], reviewQueued: false });
    expect(after.coach).toMatchObject({ didWell: "The stop was where the idea was wrong.", model: VISION_MODEL, textOnly: false });
  });

  it("says it used the text only when the model can't see screenshots", async () => {
    vi.stubEnv("OPENROUTER_MODEL", TEXT_MODEL);
    const trade = createTrade({ instrument: "MES" }, [await image()]);
    await runJob({ type: "review_trade", targetId: trade.id });
    expect(imagesOf(fake.asked[0])).toEqual([]);
    expect(fake.asked[0].messages[0].content).toContain("images can't be shown to you");
    expect(getTrade(trade.id)).toMatchObject({ fromScreenshot: [], coach: { model: TEXT_MODEL, textOnly: true } });

    // Without any screenshots there was nothing to miss.
    const bare = createTrade({ instrument: "NQ" });
    await runJob({ type: "review_trade", targetId: bare.id });
    expect(getTrade(bare.id).coach!.textOnly).toBe(false);
  });

  it("reviews a plan and a day, and cuts an answer that is too long", async () => {
    const plan = createPlan({ instrument: "MES", status: "not_filled" }, [await image()]);
    fake.reply(review({ wentWrong: "word ".repeat(300), planFields: { ...ANSWERS.review["planFields" as never] as object, priceAfter: "hit_target", targetPrice: "6010" } }));
    await runJob({ type: "review_plan", targetId: plan.id });
    const reviewed = getPlan(plan.id);
    expect(reviewed.coach!.wentWrong.length).toBeLessThanOrEqual(600);
    expect(reviewed.coach!.wentWrong).toMatch(/word…$/);
    expect(reviewed.targetPrice).toBe("6010");

    saveTradingDay({ comment: "Quiet." });
    const day = getTradingDay().wrapUp!;
    await runJob({ type: "review_day", targetId: day.id });
    expect(getTradingDay().wrapUp).toMatchObject({ reviewQueued: false, coach: { model: VISION_MODEL } });
  });

  it("doesn't mark Claude's own reviews as OpenRouter's", () => {
    const trade = createTrade({ instrument: "MES" });
    completeJob({ id: job("review_trade").id, wentWrong: "a", didWell: "b", nextTime: "c" });
    expect(getTrade(trade.id).coach!.model).toBeUndefined();
  });

  it("puts the job back as it was if nothing comes of it", async () => {
    const trade = createTrade({ instrument: "MES" });
    fake.reply({ content: "not json" });
    await expect(runJob({ type: "review_trade", targetId: trade.id })).rejects.toThrow("couldn’t be used");
    expect(job("review_trade")).toMatchObject({ status: "queued", claimedAt: null });
    expect(getTrade(trade.id).coach).toBeNull();

    // Claude had read it already: it stays Claude's.
    getJob(job("review_trade").id);
    fake.reply({ status: 503 });
    await expect(runJob({ type: "review_trade", targetId: trade.id })).rejects.toThrow("didn’t answer");
    expect(job("review_trade").status).toBe("claimed");
  });

  it("queues a fresh review when Egor adds something while one is being written", async () => {
    const trade = createTrade({ instrument: "MES" });
    const running = runJob({ type: "review_trade", targetId: trade.id });
    addComment({ id: trade.id, body: "Added while it ran" });
    await running;
    expect(getTrade(trade.id)).toMatchObject({ comments: [{ body: "Added while it ran" }], reviewQueued: true, coach: { model: VISION_MODEL } });
  });

  it("only runs what is queued", async () => {
    const task = createTask({ title: "Tagged", energy: "low" });
    await expect(runJob({ type: "tag_energy", targetId: task.id })).rejects.toThrow("isn’t queued any more");
    await expect(runJob({ type: "nonsense" as never, targetId: task.id })).rejects.toThrow();
    expect(fake.asked).toEqual([]);
    expect(listQueue().total).toBe(0);
  });
});

describe("pasted text", () => {
  it("comes back as tasks to check, and nothing is saved", async () => {
    createList("Work");
    const found = await readTasks("Dear all, the essay is due on 15 January at 5pm. SECRET-WORD");
    expect(found.map((task) => task.title)).toEqual(["Hand in the marketing essay", "Book a slot with the tutor", "Buy a graphing calculator"]);
    expect(found[0]).toMatchObject({ dueDate: "2027-01-15", dueTime: "17:00", priority: 3, energy: "high", notes: "2,000 words, Harvard referencing. Submit as a PDF." });
    expect(listTasks()).toEqual([]);
    const system = fake.asked[0].messages[0].content;
    expect(system).toContain("Today is Monday 2026-12-21. The time is 16:00. The time zone is Europe/Dublin.");
    expect(system).toContain("Inbox, Work");

    expect(addFoundTasks(found.slice(0, 2))).toBe(2);
    expect(listTasks().map((task) => [task.title, task.listName])).toEqual([["Book a slot with the tutor", "Inbox"], ["Hand in the marketing essay", "Work"]]);
    // The pasted text itself isn't kept anywhere.
    const { $client } = getDb() as unknown as { $client: { serialize(): Buffer } };
    const dump = $client.serialize().toString("latin1");
    expect(dump).not.toContain("SECRET-WORD");
  });

  it("reads a date in words, or one left in the title, the way quick add does", async () => {
    const task = { dueDate: null, dueTime: null, priority: "none", list: "No such list", notes: null, energy: null };
    fake.reply({
      json: {
        tasks: [
          { ...task, title: "Call the bank", dueDate: "next Friday", dueTime: "09:30" },
          { ...task, title: "Quiz prep wed 3pm" },
          { ...task, title: "Tidy up", dueDate: "2026-02-31", dueTime: "10:00" },
          { ...task, title: "   " },
        ],
      },
    });
    const found = await readTasks("x");
    expect(found).toMatchObject([
      { title: "Call the bank", dueTime: "09:30" },
      { title: "Quiz prep", dueDate: "2026-12-23", dueTime: "15:00" },
      { title: "Tidy up" },
    ]);
    expect(found[0].dueDate).toMatch(/^202[67]-\d\d-\d\d$/);
    expect(found[2].dueDate === null).toBe(found[2].dueTime === null);
  });

  it("refuses nothing and too much, and says when there are no tasks", async () => {
    await expect(readTasks("   ")).rejects.toThrow("Paste some text first.");
    await expect(readTasks("x".repeat(PASTE_MAX_LENGTH + 1))).rejects.toThrow("Keep it under 20,000 characters.");
    expect(fake.asked).toEqual([]);
    fake.reply({ json: { tasks: [] } });
    await expect(readTasks("Lovely weather")).rejects.toThrow("No tasks found");
  });

  it("adds all or none", () => {
    expect(() => addFoundTasks([])).toThrow("Pick at least one");
    expect(() => addFoundTasks([{ title: "Fine" }, { title: "" }])).toThrow("Task 2");
    expect(listTasks()).toEqual([]);
  });
});

describe("over REST and MCP", () => {
  it("tells the status, and has no way to spend or to switch it on", async () => {
    await readTasks("Buy milk");
    const token = newToken("write");
    const status = { available: true, on: true, ready: true, model: VISION_MODEL, spentUsd: 0.0004, capUsd: 5 };
    expect((await rest("GET", "/ai-status", { token })).body).toEqual(status);
    const client = await mcpClient(token);
    const result = (await client.callTool({ name: "get_ai_status", arguments: {} })) as { content: { text: string }[] };
    expect(JSON.parse(result.content[0].text)).toEqual(status);

    await rest("PATCH", "/settings", { token, body: { aiOn: false, aiCapCents: 10_000 } });
    expect(aiStatus()).toMatchObject({ on: true, capCents: 500 });
    expect(getDb().select().from(activityLog).all().filter((row) => /ai/i.test(row.entity))).toEqual([]);
  });
});
