import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as uploadMedia } from "@/app/api/media/upload/route";
import { getDb } from "@/db/client";
import { activityLog, aiJobs, moneyShots, settings, users } from "@/db/schema";
import { uploadUrl } from "@/server/media-links";
import { completeJob, dismissJob, enqueueJob, getJob, listQueue, type CompleteInput } from "@/server/services/ai-queue";
import { runJob } from "@/server/services/ai-run";
import { setAiSettings } from "@/server/services/ai-spend";
import * as money from "@/server/services/money";
import { deleteMoneyShot, removeClosedShots, waitingShots } from "@/server/services/money-shots";
import { setClaudeAccess } from "@/server/services/settings";
import { ANSWERS, startFakeOpenRouter, VISION_MODEL } from "../fake-openrouter";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

const TODAY = "2026-12-21";
let fake: Awaited<ReturnType<typeof startFakeOpenRouter>>;
let mediaDir: string;
let ownerId: number;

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
  vi.setSystemTime(new Date("2026-12-21T16:05:00Z"));
  ownerId = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get().id;
  getDb().insert(settings).values({ userId: ownerId }).run();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(mediaDir, { recursive: true, force: true });
});

async function upload(): Promise<number> {
  const png = await sharp({ create: { width: 40, height: 80, channels: 3, background: "#336699" } }).png().toBuffer();
  const response = await uploadMedia(new Request(`http://localhost:3000${uploadUrl({ kind: "money" })}`, { method: "POST", body: new Uint8Array(png) }));
  expect(response.status).toBe(200);
  return getDb().select().from(moneyShots).all().at(-1)!.id;
}
const jobs = () => getDb().select().from(aiJobs).all();
const shot = (id: number) => getDb().select().from(moneyShots).all().find((row) => row.id === id)!;
const storedImages = () => {
  try {
    return readdirSync(path.join(mediaDir, "money"), { recursive: true }).filter((name) => String(name).endsWith(".webp"));
  } catch {
    return [];
  }
};
const entries = () => money.entriesBetween({ from: "2026-12-01", to: "2026-12-31" });
const lunch = { amount: "8.50", date: TODAY, note: "Lunch" } as const;
const complete = (more: Partial<CompleteInput>) => completeJob({ id: jobs().at(-1)!.id, ...more });

describe("a screenshot of the banking app", () => {
  it("is queued as it arrives, with what's needed to read it", async () => {
    money.createMoneyList({ name: "Trading", colour: "violet" });
    money.createEntry({ kind: "expense", amount: "3.80", currency: "EUR", listId: 1, date: TODAY, note: "Coffee" });
    money.createEntry({ kind: "expense", amount: "9", currency: "EUR", listId: 1, date: "2026-12-01", note: "Too long ago" });
    const id = await upload();
    expect(listQueue().groups).toMatchObject([{ type: "read_money", label: "Read a money screenshot", jobs: [{ targetId: id, summary: "From Monday 21 December" }] }]);
    expect(waitingShots()).toMatchObject([{ id, day: "Today", time: "16:05", queued: true, problem: null }]);
    expect(getJob(jobs()[0].id).shot).toMatchObject({
      addedOn: TODAY,
      addedAt: "16:05",
      dayEndsAt: "04:00",
      lists: ["Personal", "Trading"],
      usualList: "Personal",
      recorded: ["21 Dec: €3.80 Coffee (Personal)"],
    });
  });

  it("becomes entries, and its image is deleted", async () => {
    money.createMoneyList({ name: "Trading", colour: "violet" });
    const id = await upload();
    expect(storedImages()).toHaveLength(2);
    const done = complete({ entries: [lunch, { amount: 20, kind: "income", currency: "GBP", list: "trading", date: "2026-12-20", note: "Sam" }] });
    expect(done.job).toMatchObject({ status: "done", result: "Added 2 entries." });
    expect(done.shot!.photo).toBeNull();
    expect(entries()).toMatchObject([
      { amountMinor: 850, kind: "expense", currency: "EUR", date: TODAY, note: "Lunch", listName: "Personal", readBy: "Claude" },
      { amountMinor: 2000, kind: "income", currency: "GBP", date: "2026-12-20", listName: "Trading", readBy: "Claude" },
    ]);
    // By itself, a moment later.
    await vi.waitFor(() => expect(shot(id).photoKey).toBeNull());
    expect(storedImages()).toEqual([]);
    expect(waitingShots()).toEqual([]);
    // The usual list is the one Egor picks himself.
    expect(money.usualListId()).toBe(1);
  });

  it("brings what each expense was for, and sees what the same shop was before", async () => {
    money.createEntry({ kind: "expense", amount: "3.80", currency: "EUR", listId: 1, date: TODAY, note: "Tesco", category: "groceries" });
    await upload();
    expect(getJob(jobs()[0].id).shot!.recorded).toEqual(["21 Dec: €3.80 Tesco (Personal, groceries)"]);
    complete({ entries: [{ ...lunch, category: "eating_out" }, { ...lunch, note: "SumUp" }] });
    const byNote = Object.fromEntries(entries().map((entry) => [entry.note, entry.category]));
    expect(byNote).toEqual({ Tesco: "groceries", Lunch: "eating_out", SumUp: null });
  });

  it("saves all of its entries or none, and keeps the image until then", async () => {
    const id = await upload();
    expect(() => complete({ entries: [lunch, { ...lunch, list: "Holidays" }] })).toThrow("Unknown list “Holidays”");
    expect(() => complete({ entries: [lunch, { ...lunch, date: "2026-12-25" }] })).toThrow("hasn't come yet");
    expect(() => complete({})).toThrow("needs entries");
    await removeClosedShots();
    expect(entries()).toEqual([]);
    expect(storedImages()).toHaveLength(2);
    expect(waitingShots()).toMatchObject([{ id, queued: true }]);
    expect(complete({ entries: [] }).job.result).toBe("Nothing new.");
  });

  it("stays, with the reason, when Claude can't read it, and can be tried again", async () => {
    const id = await upload();
    dismissJob(jobs()[0].id, "It's a photo of a cat.");
    await removeClosedShots();
    expect(waitingShots()).toMatchObject([{ id, queued: false, problem: "It's a photo of a cat." }]);
    expect(storedImages()).toHaveLength(2);
    enqueueJob("read_money", id);
    expect(waitingShots()).toMatchObject([{ queued: true, problem: null }]);
  });

  it("can be deleted before it's read", async () => {
    const id = await upload();
    deleteMoneyShot(id);
    await removeClosedShots();
    expect(storedImages()).toEqual([]);
    expect(waitingShots()).toEqual([]);
    expect(jobs()).toMatchObject([{ status: "dismissed", error: "Deleted in the app." }]);
    expect(() => enqueueJob("read_money", id)).toThrow("Unknown screenshot");
  });

  it("is deleted later if storage doesn't answer at first", async () => {
    const id = await upload();
    vi.stubEnv("MEDIA_ACCOUNT", "nowhere");
    vi.stubGlobal("fetch", async () => new Response(null, { status: 500 }));
    complete({ entries: [lunch] });
    await removeClosedShots();
    expect(shot(id).photoKey).not.toBeNull();
    vi.unstubAllGlobals();
    vi.stubEnv("MEDIA_ACCOUNT", "");
    await removeClosedShots();
    expect(shot(id).photoKey).toBeNull();
    expect(storedImages()).toEqual([]);
  });
});

describe("over MCP and REST", () => {
  it("shows Claude the image and takes the entries", async () => {
    await upload();
    const client = await mcpClient(newToken("write"));
    const id = jobs()[0].id;
    const read = (await client.callTool({ name: "get_ai_job", arguments: { id } })) as { content: { type: string }[] };
    expect(read.content.map((part) => part.type)).toEqual(["text", "image"]);
    const done = await client.callTool({ name: "complete_ai_job", arguments: { id, entries: [lunch] } });
    expect(done.isError).toBeFalsy();
    expect(entries()).toMatchObject([{ amountMinor: 850, readBy: "Claude" }]);
    expect(getDb().select().from(activityLog).all().at(-1)).toMatchObject({ action: "complete", summary: "Did “read_money”: Added 1 entry." });
  });

  it("follows the Money switch, and works over REST", async () => {
    await upload();
    const id = jobs()[0].id;
    setClaudeAccess(ownerId, "money", false);
    expect(listQueue(["money"]).total).toBe(0);
    const client = await mcpClient(newToken("write"));
    expect((await client.callTool({ name: "get_ai_job", arguments: { id } })).isError).toBe(true);
    const token = newToken("write");
    expect((await rest("GET", `/ai-queue/${id}`, { token })).body.shot).toMatchObject({ addedOn: TODAY, usualList: "Personal" });
    expect((await rest("POST", `/ai-queue/${id}/complete`, { token, body: { entries: [lunch] } })).status).toBe(200);
  });
});

describe("with OpenRouter", () => {
  beforeEach(() => void setAiSettings(ownerId, { on: true }));

  it("reads the image, never sends its key, and says who did it", async () => {
    const id = await upload();
    const key = shot(id).photoKey!;
    await expect(runJob({ type: "read_money", targetId: id })).resolves.toMatchObject({ kind: "done", message: "Added 1 entry" });
    expect(entries()).toMatchObject([{ amountMinor: 380, note: "Coffee", readBy: "OpenRouter" }]);
    const [asked] = fake.asked;
    expect(asked.messages[1].content.filter((part) => part.type === "image_url")).toHaveLength(1);
    expect(JSON.stringify(asked.messages)).not.toContain(key);
  });

  it("leaves the job queued when it can't read it", async () => {
    const id = await upload();
    fake.reply({ json: { ...ANSWERS.entries, readable: false } });
    await expect(runJob({ type: "read_money", targetId: id })).rejects.toThrow("couldn’t read");
    vi.stubEnv("OPENROUTER_MODEL", "fake/text-1");
    await expect(runJob({ type: "read_money", targetId: id })).rejects.toThrow("couldn’t be sent");
    expect(waitingShots()).toMatchObject([{ id, queued: true }]);
    expect(jobs()).toMatchObject([{ status: "queued" }]);
    expect(entries()).toEqual([]);
  });
});
