// Forex Factory's weekly export, for the news on the Trading tab. It holds this week only and no results.
// It's copyrighted: it stays behind the login, only the latest copy is kept, and none of it goes in the repo.
import { z } from "zod";
import { and, eq, gte, isNull, lte, ne, or } from "drizzle-orm";
import { getDb } from "@/db/client";
import { newsFeed, trades, type Trade } from "@/db/schema";
import { dublinParts } from "@/lib/day";
import { DEFAULT_NEWS_FILTER, everything, inView, joinNews, NEAR_MS, newsAround, newsDuring, NEWS_VIEWS, passes, readFeed, type HeldNews, type NewsEvent, type NewsFilter } from "@/lib/news";
import { env } from "@/server/env";
import { reportError } from "@/server/report-error";
import { currentNewsFilter, currentWeekStart } from "./settings";

/** Forecasts change now and then. The export allows a couple of downloads every five minutes, so this is well within it. */
const REFRESH_MS = 3 * 3_600_000;
const RETRY_MS = 20 * 60_000;
const TIMEOUT_MS = 15_000;
const MAX_BYTES = 2_000_000;
const ROW = 1;

// On globalThis: the scheduler and the pages are separate bundles in one process.
const shared = globalThis as unknown as { newsTriedAt?: number };

export type News = {
  events: NewsEvent[];
  /** ISO. null: nothing has come in yet. */
  fetchedAt: string | null;
};

export function storedNews(): News {
  const row = getDb().select().from(newsFeed).get();
  return { events: row?.events ?? [], fetchedAt: row?.fetchedAt.toISOString() ?? null };
}

export function saveNews(body: unknown, now = new Date()): void {
  const values = { events: readFeed(body), fetchedAt: now };
  getDb().transaction(() => {
    getDb().insert(newsFeed).values({ id: ROW, ...values }).onConflictDoUpdate({ target: newsFeed.id, set: values }).run();
    noteHeldNews(values.events, now);
  });
}

/** The news a trade was held through, when it's saved: what the feed says now, and what was noted before and is still inside its times. */
export function heldNewsOf(trade: Pick<Trade, "kind" | "source" | "instrument" | "entryAt" | "entryTimeKnown" | "exitAt" | "exitPrice"> & { heldNews?: HeldNews[] | null }, now = new Date()): HeldNews[] | null {
  const noted = (trade.heldNews ?? []).map((one): NewsEvent => ({ ...one, type: "misc", date: "", tentative: false, forecast: null, previous: null }));
  return joinNews(newsDuring(trade, noted, now), newsDuring(trade, storedNews().events, now));
}

/** The high impact news around a trade. What was noted before stays when the calendar has moved on. */
export function nearNewsOf(trade: Parameters<typeof heldNewsOf>[0] & { nearNews?: HeldNews[] | null }): HeldNews[] | null {
  return newsAround(trade, storedNews().events) ?? trade.nearNews ?? null;
}

/** After a refresh: notes the week's news on the trades it came out in. It only ever adds, since the feed forgets last week. */
function noteHeldNews(events: NewsEvent[], now: Date): void {
  if (events.length === 0) return;
  const db = getDb();
  const rows = db
    .select()
    .from(trades)
    .where(and(isNull(trades.deletedAt), ne(trades.kind, "backtest"), ne(trades.source, "solana"), eq(trades.entryTimeKnown, true), lte(trades.entryAt, new Date(Date.parse(events[events.length - 1].at) + NEAR_MS)), or(isNull(trades.exitAt), gte(trades.exitAt, new Date(Date.parse(events[0].at) - NEAR_MS)))))
    .all();
  for (const row of rows) {
    const heldNews = joinNews(row.heldNews, newsDuring(row, events, now));
    const nearNews = newsAround(row, events) ?? row.nearNews;
    if ((heldNews?.length ?? 0) > (row.heldNews?.length ?? 0) || JSON.stringify(nearNews) !== JSON.stringify(row.nearNews)) db.update(trades).set({ heldNews, nearNews }).where(eq(trades.id, row.id)).run();
  }
}

/** Fetches the export when the stored one is a few hours old. One that fails keeps the old one and waits a while. */
export async function refreshDueNews(now = new Date()): Promise<void> {
  if (!env.newsFeedUrl) return;
  const { fetchedAt } = storedNews();
  if (fetchedAt && now.getTime() - Date.parse(fetchedAt) < REFRESH_MS) return;
  if (shared.newsTriedAt && now.getTime() - shared.newsTriedAt < RETRY_MS) return;
  shared.newsTriedAt = now.getTime();
  try {
    const response = await fetch(env.newsFeedUrl, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: "application/json" }, cache: "no-store" });
    if (!response.ok) throw new Error(`The news feed answered ${response.status}.`);
    const text = await response.text();
    if (text.length > MAX_BYTES) throw new Error("The news feed is too large.");
    saveNews(JSON.parse(text), now);
  } catch (error) {
    reportError("[news] fetching the calendar failed", error);
  }
}

export const newsInput = z.strictObject({
  when: z.enum(NEWS_VIEWS).optional().describe("Default: the view Egor picked."),
  filter: z.enum(["mine", "none"]).default("mine").describe("mine: the impacts, types and currencies he picked. none: every event."),
});

/** For Claude: the events of a day or the week, by Egor's filter or all of them. */
export function listNews({ when, filter }: z.output<typeof newsInput>, now = new Date()): News & { filter: NewsFilter } {
  const mine = currentNewsFilter() ?? DEFAULT_NEWS_FILTER;
  const used = { ...(filter === "mine" ? mine : everything(mine.view)), ...(when && { view: when }) };
  const today = dublinParts(now).date;
  const { events, fetchedAt } = storedNews();
  return { filter: used, fetchedAt, events: events.filter((event) => passes(event, used) && inView(event, used.view, today, currentWeekStart())) };
}
