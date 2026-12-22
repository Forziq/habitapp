import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { newsFeed, settings, users } from "@/db/schema";
import { DEFAULT_NEWS_FILTER } from "@/lib/news";
import { listNews, refreshDueNews, saveNews, storedNews } from "@/server/services/news";
import { updateSettings } from "@/server/services/settings";
import { fakeNews } from "../fake-news";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

const NOON = new Date("2026-12-23T12:00:00Z");
const later = (hours: number) => new Date(NOON.getTime() + hours * 3_600_000);
const answer = vi.fn<typeof fetch>();
let ownerId: number;

beforeEach(() => {
  freshDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON);
  vi.stubGlobal("fetch", answer.mockReset().mockImplementation(async () => Response.json(fakeNews(NOON))));
  vi.spyOn(console, "error").mockImplementation(() => {});
  delete (globalThis as { newsTriedAt?: number }).newsTriedAt;
  ownerId = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get().id;
  getDb().insert(settings).values({ userId: ownerId }).run();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the weekly export", () => {
  it("is fetched when there is none, and again after three hours, in one row", async () => {
    await refreshDueNews(NOON);
    await refreshDueNews(later(2));
    expect(answer).toHaveBeenCalledTimes(1);
    await refreshDueNews(later(3));
    expect(answer).toHaveBeenCalledTimes(2);
    expect(getDb().select().from(newsFeed).all()).toHaveLength(1);
    expect(storedNews().fetchedAt).toBe(later(3).toISOString());
  });

  it("keeps the last copy when it can't be read, and doesn't ask again at once", async () => {
    await refreshDueNews(NOON);
    const before = storedNews();
    answer.mockResolvedValue(new Response("busy", { status: 429 }));
    await refreshDueNews(later(4));
    await refreshDueNews(new Date(later(4).getTime() + 60_000));
    expect(answer).toHaveBeenCalledTimes(2);
    answer.mockResolvedValue(Response.json({ error: "no list" }));
    await refreshDueNews(later(5));
    expect(answer).toHaveBeenCalledTimes(3);
    expect(storedNews()).toEqual(before);
  });

  it("isn't fetched at all when it's off", async () => {
    vi.stubEnv("NEWS_FEED_URL", "off");
    await refreshDueNews(NOON);
    expect(answer).not.toHaveBeenCalled();
  });
});

describe("what is shown", () => {
  const titles = (input: Parameters<typeof listNews>[0]) => listNews(input).events.map((event) => event.title);

  it("goes by Egor's filter, which starts as the one he had", () => {
    saveNews(fakeNews(NOON));
    expect(titles({ filter: "mine" })).toEqual(["Tokyo Core CPI y/y", "Core PCE Price Index m/m", expect.stringMatching(/^BOE Gov/)]);
    expect(titles({ filter: "mine", when: "tomorrow" })).toEqual(["Bank Holiday", "BOJ Summary of Opinions", "Unemployment Claims"]);
    expect(titles({ filter: "none" })).toHaveLength(6);
    updateSettings(ownerId, { newsFilter: { ...DEFAULT_NEWS_FILTER, currencies: ["CAD"], view: "week" } });
    expect(titles({ filter: "mine" })).toEqual(["GDP m/m"]);
    expect(() => updateSettings(ownerId, { newsFilter: { ...DEFAULT_NEWS_FILTER, currencies: ["XXX"] } as never })).toThrow();
  });

  it("is there for Claude and over REST", async () => {
    saveNews(fakeNews(NOON));
    const { status, body } = await rest("GET", "/trading/news?when=tomorrow", { token: newToken("read") });
    expect(status).toBe(200);
    expect(body.events[0]).toMatchObject({ title: "Bank Holiday", impact: "holiday", time: null });
    const client = await mcpClient(newToken("read"));
    const said = (await client.callTool({ name: "get_news", arguments: { filter: "none" } })) as { content: { text: string }[] };
    expect(JSON.parse(said.content[0].text).events).toHaveLength(6);
  });
});
