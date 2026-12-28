import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, settings, users } from "@/db/schema";
import { listBrain } from "@/server/services/brain";
import * as learning from "@/server/services/learning";
import { createTrade, getSession, getTrade, setTakeAgain, startSession, tradesToLookAt, tradingLists, tradingToday, addListItem, archiveListItem } from "@/server/services/trading";
import { FAKE_PLAYLIST, fakeVideoId, fakeYouTube } from "../fake-media";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

const youtube = vi.fn<typeof fetch>();
const videos = (n: number) => Array.from({ length: n }, (_, i) => ({ video: fakeVideoId(i + 1), title: `Lesson ${i + 1}` }));
const set = (n = 4) => learning.setPlaylist({ link: FAKE_PLAYLIST, videos: videos(n) });

beforeEach(() => {
  // Christmas Day, a Friday.
  vi.useFakeTimers({ now: new Date("2026-12-25T12:00:00Z"), toFake: ["Date"] });
  freshDb();
  const { id: userId } = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get();
  getDb().insert(settings).values({ userId, tradingMode: "paper" }).run();
  vi.stubGlobal("fetch", youtube.mockReset().mockImplementation(async (url) => Response.json(fakeYouTube(new URL(String(url))))));
  vi.spyOn(console, "error").mockImplementation(() => {});
  delete (globalThis as { playlistTriedAt?: number }).playlistTriedAt;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the playlist", () => {
  it("comes in whole from YouTube, without the ones taken down, and the key stays out of the address", async () => {
    vi.stubEnv("YOUTUBE_API_KEY", "secret-key");
    const found = await learning.choosePlaylist(`https://www.youtube.com/playlist?list=${FAKE_PLAYLIST}`);
    expect(found).toMatchObject({ playlist: { title: "Trading from the start" }, watched: 0, next: { title: "Lesson 1", position: 1 }, automatic: true });
    expect(found.videos).toHaveLength(59);
    expect(found.videos.at(-1)).toMatchObject({ title: "Lesson 60", position: 59 });
    for (const [url, init] of youtube.mock.calls) {
      expect(String(url)).not.toContain("secret-key");
      expect(new Headers(init?.headers).get("x-goog-api-key")).toBe("secret-key");
    }
  });

  it("isn't changed for one that's private or no playlist at all", async () => {
    vi.stubEnv("YOUTUBE_API_KEY", "secret-key");
    set();
    await expect(learning.choosePlaylist("PLsomebody-elses")).rejects.toThrow("doesn't show that playlist");
    await expect(learning.choosePlaylist("https://example.com")).rejects.toThrow("isn't a YouTube playlist");
    expect(learning.getLearning().playlist?.youtubeId).toBe(FAKE_PLAYLIST);
  });

  it("waits for Claude without a key, and asks YouTube nothing", async () => {
    expect(await learning.choosePlaylist(FAKE_PLAYLIST)).toMatchObject({ playlist: { youtubeId: FAKE_PLAYLIST }, videos: [], next: null, automatic: false });
    await learning.refreshDuePlaylist();
    expect(youtube).not.toHaveBeenCalled();
  });

  it("looks for new videos once a day, and keeps the list when YouTube can't be reached", async () => {
    set(2);
    learning.setWatched(learning.getLearning().videos[0].id, true);
    vi.stubEnv("YOUTUBE_API_KEY", "secret-key");
    await learning.refreshDuePlaylist();
    expect(youtube).not.toHaveBeenCalled();
    vi.setSystemTime(new Date("2026-12-26T13:00:00Z"));
    youtube.mockRejectedValueOnce(new Error("offline"));
    await learning.refreshDuePlaylist();
    expect(learning.getLearning().videos).toHaveLength(2);
    vi.setSystemTime(new Date("2026-12-26T14:00:00Z"));
    await learning.refreshDuePlaylist();
    expect(learning.getLearning()).toMatchObject({ watched: 1, next: { title: "Lesson 2" } });
    expect(learning.getLearning().videos).toHaveLength(59);
  });
});

/** His rules, without the three every journal starts with. */
const ownRules = () => tradingLists(false, "futures_forex").rules.slice(3);

describe("watching", () => {
  it("keeps the note in Brain and the rule on the list, and goes to the next", () => {
    const [first] = set().videos;
    const { learning: after, added } = learning.finishVideo({ id: first.id, note: "Sweeps need a close back inside", rule: "Wait for the 5m close" });
    expect(added).toEqual({ note: true, rule: true });
    expect(after).toMatchObject({ watched: 1, next: { position: 2 }, notes: [{ position: 1, text: "Sweeps need a close back inside" }], rules: [{ name: "Wait for the 5m close" }] });
    expect(listBrain("lesson")).toMatchObject([{ text: "Sweeps need a close back inside", note: "From video 1, “Lesson 1”" }]);
    expect(ownRules()).toMatchObject([{ name: "Wait for the 5m close", side: "futures_forex" }]);
    learning.undoFinish(first.id, added);
    expect(learning.getLearning()).toMatchObject({ watched: 0, next: { position: 1 }, notes: [], rules: [] });
    expect(listBrain("lesson")).toEqual([]);
    expect(ownRules()).toEqual([]);
  });

  it("keeps notes at their moments, and takes one off and puts it back", () => {
    const [first, second] = set().videos;
    learning.addMoment({ id: first.id, at: "4:07", text: "Sweep first, then the gap" });
    const { moment } = learning.addMoment({ id: first.id, at: 30, text: "He draws the session low" });
    learning.addMoment({ id: second.id, at: "0:10", text: "Another video" });
    expect(learning.videoPage(first.id)).toMatchObject({ after: { position: 2 }, moments: [{ at: 30 }, { at: 247, text: "Sweep first, then the gap" }] });
    learning.removeMoment(moment.id);
    expect(learning.videoPage(first.id)!.moments).toHaveLength(1);
    learning.removeMoment(moment.id, false);
    expect(learning.getLearning().moments).toHaveLength(3);
    expect(() => learning.addMoment({ id: first.id, at: "4:75", text: "x" })).toThrow("Write the time as 4:07");
    expect(() => learning.addMoment({ id: 999, at: 0, text: "x" })).toThrow("Unknown video");
    expect(learning.videoPage(999)).toBeNull();
  });

  it("leaves a rule he had already alone on Undo, and brings an archived one back", () => {
    const [first, second] = set().videos;
    const { id } = addListItem({ kind: "rule", name: "One trade" });
    const { added } = learning.finishVideo({ id: first.id, rule: "one trade" });
    expect(added.rule).toBe(false);
    learning.undoFinish(first.id, added);
    expect(ownRules()).toHaveLength(1);
    archiveListItem("rule", id, true);
    expect(learning.finishVideo({ id: second.id, rule: "One trade" }).added.rule).toBe(true);
    expect(ownRules()).toHaveLength(1);
  });

  it("can start in the middle, and a new order keeps what was watched", () => {
    const list = set().videos;
    learning.startFrom(list[2].id);
    expect(learning.getLearning()).toMatchObject({ watched: 2, next: { position: 3 } });
    learning.setPlaylist({ link: FAKE_PLAYLIST, videos: [...videos(4)].reverse().slice(0, 3) });
    expect(learning.getLearning().videos.map(({ title, watched }) => `${title} ${watched}`)).toEqual(["Lesson 4 false", "Lesson 3 false", "Lesson 2 true"]);
  });

  it("works for Claude, and is written down", async () => {
    const client = await mcpClient(newToken("write"));
    await client.callTool({ name: "set_learning_playlist", arguments: { link: FAKE_PLAYLIST, title: "Mine", videos: videos(2) } });
    const { body } = await rest("GET", "/learning", { token: newToken("read") });
    expect(body.learning).toMatchObject({ playlist: { title: "Mine" }, next: { title: "Lesson 1" } });
    await client.callTool({ name: "finish_learning_video", arguments: { id: body.learning.next.id } });
    expect(learning.getLearning().watched).toBe(1);
    expect(getDb().select().from(activityLog).all().map((one) => one.summary)).toEqual(["Set the playlist to learn from, 2 videos", "Watched “Lesson 1”"]);
  });
});

describe("looking again", () => {
  const trade = (day: string, pnl: string, more = {}) => createTrade({ source: "forex", instrument: "GBPJPY", direction: "long", entryAt: `${day} 15:00`, exitAt: `${day} 15:30`, entryPrice: "200", exitPrice: "200.5", stopPrice: "199.5", size: "0.1", pnl, ...more }).id;

  it("offers the week's trades, broken rules and losses first", () => {
    addListItem({ kind: "rule", name: "Wait" });
    trade("2026-12-10", "-20");
    const won = trade("2026-12-22", "30");
    const lost = trade("2026-12-23", "-20");
    const broke = trade("2026-12-21", "40", { rules: [{ rule: "Wait", result: "broken" }] });
    trade("2026-12-23", "50", { kind: "live" });
    createTrade({ day: "2026-12-23", instrument: "GBPJPY" });
    expect(tradesToLookAt("paper", "2026-12-25").map(({ id }) => id)).toEqual([broke, lost, won]);
    setTakeAgain({ id: lost, answer: "no" });
    expect(getTrade(lost)).toMatchObject({ takeAgain: "no", reviewStopped: null });
    setTakeAgain({ id: lost, answer: null });
    expect(getTrade(lost).takeAgain).toBeNull();
  });
});

describe("the next day's plan", () => {
  it("is written ahead and there when the day comes, with the mood still to ask", () => {
    startSession({ date: "2026-12-28", plan: "One setup, after the open.", maxTrades: 2 });
    expect(tradingToday().planDone).toBe(false);
    vi.setSystemTime(new Date("2026-12-28T09:00:00Z"));
    expect(tradingToday()).toMatchObject({ planDone: true, session: { maxTrades: 2, mood: null } });
    expect(getSession().plan).toBe("One setup, after the open.");
  });
});
