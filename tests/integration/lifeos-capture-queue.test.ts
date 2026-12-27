import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, aiJobs, settings, users } from "@/db/schema";
import { cancelJob, completeJob, dismissJob, enqueueJob, getJob, listQueue, queueInboxSort } from "@/server/services/ai-queue";
import { addCapture, inboxCount, listInbox, listKept, restoreInboxItem, sortInboxItem } from "@/server/services/inbox";
import { claudeModulesOff, setClaudeAccess } from "@/server/services/settings";
import { completeTask, createTask, deleteTask, listTasks } from "@/server/services/tasks";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

let ownerId: number;

beforeEach(() => {
  freshDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-14T12:00:00Z")); // a Monday
  vi.stubEnv("APP_URL", "https://habit.example.test");
  ownerId = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get().id;
  getDb().insert(settings).values({ userId: ownerId }).run();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const text = (result: unknown) => (result as { content: { text: string }[] }).content[0].text;
const jobRows = () => getDb().select().from(aiJobs).all();

describe("capture and the inbox", () => {
  it("keeps notes until they're sorted, newest first", () => {
    addCapture("  buy stamps ");
    addCapture("idea: habit for stretching");
    expect(listInbox().map((item) => item.text)).toEqual(["idea: habit for stretching", "buy stamps"]);
    expect(inboxCount()).toBe(2);
    expect(() => addCapture("   ")).toThrow("Write something to capture.");
  });

  it("turns a one-line note into a task, reading its date", () => {
    const item = addCapture("Call GP friday 3pm");
    const { task, item: sorted } = sortInboxItem(item.id, "task");
    expect(task).toMatchObject({ title: "Call GP", dueDate: "2026-12-18", dueTime: "15:00", listName: "Inbox" });
    expect(sorted).toMatchObject({ sortedTo: "task", taskId: task!.id });
    expect(inboxCount()).toBe(0);
    expect(() => sortInboxItem(item.id, "brain")).toThrow("sorted already");
  });

  it("keeps a long note whole in the task's notes", () => {
    const note = "Essay plan\nintro, three points, conclusion";
    const { task } = sortInboxItem(addCapture(note).id, "task");
    expect(task).toMatchObject({ title: "Essay plan", notes: note });
  });

  it("keeps trade notes and brain items for later, and deletes softly with undo", () => {
    const trade = addCapture("EURUSD: entered early again");
    const idea = addCapture("app idea");
    const junk = addCapture("asdf");
    sortInboxItem(trade.id, "trade_note");
    sortInboxItem(idea.id, "brain");
    sortInboxItem(junk.id, "deleted");
    expect(listKept().map((item) => item.sortedTo).sort()).toEqual(["trade_note"]);
    expect(listInbox()).toEqual([]);
    restoreInboxItem(junk.id);
    expect(listInbox().map((item) => item.id)).toEqual([junk.id]);
    expect(() => restoreInboxItem(trade.id)).toThrow("Too late");
  });

  it("refuses task fields for other destinations", () => {
    const item = addCapture("x");
    expect(() => sortInboxItem(item.id, "brain", { title: "y" })).toThrow("Task fields");
  });
});

describe("the AI queue", () => {
  it("keeps one open job per type and target", () => {
    const task = createTask({ title: "Write essay" });
    const first = enqueueJob("split_task", task.id);
    expect(enqueueJob("split_task", task.id).id).toBe(first.id);
    enqueueJob("tag_energy", task.id);
    expect(jobRows()).toHaveLength(2);
    expect(listTasks()[0].splitQueued).toBe(true);
    // Once it's closed, it can be queued again.
    cancelJob("split_task", task.id);
    expect(listTasks()[0].splitQueued).toBe(false);
    expect(enqueueJob("split_task", task.id).id).not.toBe(first.id);
  });

  it("refuses done tasks and sorted items", () => {
    const task = createTask({ title: "Done" });
    completeTask(task.id);
    expect(() => enqueueJob("split_task", task.id)).toThrow("Unknown task");
    const item = addCapture("x");
    sortInboxItem(item.id, "brain");
    expect(() => enqueueJob("sort_inbox", item.id)).toThrow("Unknown inbox item");
  });

  it("lists compact rows by type and claims a job when it's read", () => {
    const task = createTask({ title: "Write essay", energy: "high" });
    enqueueJob("split_task", task.id);
    queueInboxSort([addCapture("buy stamps\nand envelopes").id]);
    const queue = listQueue();
    expect(queue.total).toBe(2);
    expect(queue.counts).toEqual({ split_task: 1, tag_energy: 0, sort_inbox: 1, review_trade: 0, review_plan: 0, review_day: 0, read_money: 0, draft_lesson: 0, expand_idea: 0, find_connections: 0, describe_perfume: 0 });
    expect(queue.groups.map((g) => [g.type, g.jobs.map((j) => j.summary)])).toEqual([
      ["split_task", ["Write essay"]],
      ["sort_inbox", ["buy stamps"]],
    ]);
    const detail = getJob(queue.groups[0].jobs[0].id);
    expect(detail.job.status).toBe("claimed");
    expect(detail.task?.title).toBe("Write essay");
    expect(detail.instructions).toMatch(/complete_ai_job/);
    expect(getJob(queue.groups[1].jobs[0].id).lists?.map((l) => l.name)).toEqual(["Inbox"]);
    expect(listQueue(["tasks"]).total).toBe(1);
  });

  it("adds a split's steps after the existing ones and closes the job", () => {
    const task = createTask({ title: "Essay", subtasks: [{ title: "Read brief" }] });
    const job = enqueueJob("split_task", task.id);
    const done = completeJob({ id: job.id, subtasks: ["Outline", "Draft intro"] });
    expect(done.task?.subtasks.map((s) => s.title)).toEqual(["Read brief", "Outline", "Draft intro"]);
    expect(done.job).toMatchObject({ status: "done", result: "Added 2 steps." });
    expect(() => completeJob({ id: job.id, subtasks: ["Again"] })).toThrow("done already");
  });

  it("checks a result fits its job, writing nothing if not", () => {
    const task = createTask({ title: "Essay" });
    const job = enqueueJob("split_task", task.id);
    expect(() => completeJob({ id: job.id, energy: "low" })).toThrow("needs subtasks");
    expect(jobRows()[0].status).toBe("queued");
    const tag = enqueueJob("tag_energy", task.id);
    expect(completeJob({ id: tag.id, energy: "low" }).task?.energy).toBe("low");
  });

  it("sorts an inbox item from the queue", () => {
    const item = addCapture("hand in essay fri");
    const [job] = queueInboxSort([item.id]);
    const outcome = completeJob({ id: job.id, destination: "task", task: { title: "Hand in essay", dueDate: "2026-12-18" } });
    expect(outcome.task).toMatchObject({ title: "Hand in essay", dueDate: "2026-12-18" });
    expect(outcome.job.result).toBe("Sorted to task “Hand in essay”.");
    expect(inboxCount()).toBe(0);
  });

  it("closes jobs whose target goes away", () => {
    const task = createTask({ title: "A", energy: "low" });
    const other = createTask({ title: "B", energy: "low" });
    enqueueJob("split_task", task.id);
    enqueueJob("split_task", other.id);
    completeTask(task.id);
    deleteTask(other.id);
    const item = addCapture("x");
    queueInboxSort([item.id]);
    sortInboxItem(item.id, "brain");
    expect(jobRows().map((j) => [j.status, j.error])).toEqual([
      ["dismissed", "The task was completed."],
      ["dismissed", "The task was deleted."],
      ["dismissed", "Sorted by hand."],
    ]);
    expect(listQueue().total).toBe(0);
  });

  it("dismisses with a reason, leaving the target alone", () => {
    const task = createTask({ title: "Buy milk" });
    const job = enqueueJob("split_task", task.id);
    expect(dismissJob(job.id, "Already one step.")).toMatchObject({ status: "dismissed", error: "Already one step." });
    expect(listTasks()[0].subtasks).toEqual([]);
  });
});

describe("Claude's access switches", () => {
  it("are all on until switched off, and only in the app", async () => {
    expect(claudeModulesOff()).toEqual([]);
    setClaudeAccess(ownerId, "tasks", false);
    expect(claudeModulesOff()).toEqual(["tasks"]);
    const { status } = await rest("PATCH", "/settings", { token: newToken("write"), body: { claudeModulesOff: [] } });
    expect(status).toBe(400);
    setClaudeAccess(ownerId, "tasks", true);
    expect(claudeModulesOff()).toEqual([]);
  });

  it("make a switched-off module's tools refuse over MCP, but not REST", async () => {
    setClaudeAccess(ownerId, "tasks", false);
    const token = newToken("write");
    const client = await mcpClient(token);
    const refused = await client.callTool({ name: "add_task", arguments: { title: "Milk" } });
    expect(refused.isError).toBe(true);
    expect(text(refused)).toBe("Claude's access to Tasks is switched off. Egor can switch it on in Settings → Integrations.");
    expect((await client.callTool({ name: "list_habits", arguments: {} })).isError).toBeFalsy();
    expect((await rest("POST", "/tasks", { token, body: { title: "Milk" } })).status).toBe(200);
  });

  it("cover queued jobs of that module", async () => {
    const task = createTask({ title: "Essay" });
    const job = enqueueJob("split_task", task.id);
    const item = addCapture("stamps");
    queueInboxSort([item.id]);
    setClaudeAccess(ownerId, "tasks", false);
    const client = await mcpClient(newToken("write"));
    const queue = JSON.parse(text(await client.callTool({ name: "list_ai_queue", arguments: {} })));
    expect(queue.groups.map((g: { type: string }) => g.type)).toEqual(["sort_inbox"]);
    expect((await client.callTool({ name: "get_ai_job", arguments: { id: job.id } })).isError).toBe(true);
  });
});

describe("through MCP", () => {
  it("captures, splits and sorts, logging each write", async () => {
    const client = await mcpClient(newToken("write", "Claude"));
    const captured = JSON.parse(text(await client.callTool({ name: "add_capture", arguments: { text: "renew passport" } })));
    const inbox = JSON.parse(text(await client.callTool({ name: "list_inbox", arguments: {} })));
    expect(inbox).toEqual({ count: 1, items: [{ id: captured.item.id, summary: "renew passport", createdAt: expect.any(String), queued: false }] });

    const task = createTask({ title: "Revise for exam" });
    const job = enqueueJob("split_task", task.id);
    const detail = JSON.parse(text(await client.callTool({ name: "get_ai_job", arguments: { id: job.id } })));
    expect(detail.task.splitQueued).toBe(true);
    const done = await client.callTool({ name: "complete_ai_job", arguments: { id: job.id, subtasks: ["List topics", "Past paper 1"] } });
    expect(JSON.parse(text(done)).task.subtasks).toHaveLength(2);

    await client.callTool({ name: "sort_inbox_item", arguments: { id: captured.item.id, destination: "brain" } });
    const log = getDb().select().from(activityLog).all();
    expect(log.map((entry) => [entry.source, entry.entity, entry.summary])).toEqual([
      ["mcp", "inbox", "Captured “renew passport”"],
      ["mcp", "ai_job", "Did “split_task”: Added 2 steps."],
      ["mcp", "inbox", "Sorted “renew passport” to brain"],
    ]);
  });

  it("answers REST too, with path ids", async () => {
    const token = newToken("write");
    const task = createTask({ title: "Essay", energy: "okay" });
    const job = enqueueJob("split_task", task.id);
    const { status, body } = await rest("POST", `/ai-queue/${job.id}/dismiss`, { token, body: { reason: "Too small" } });
    expect(status).toBe(200);
    expect(body.job.error).toBe("Too small");
    expect((await rest("GET", "/ai-queue", { token })).body.total).toBe(0);
  });
});
