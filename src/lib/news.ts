// The economic calendar beside the trading journal: what the weekly feed says, which kind of event each one is, and Egor's filter.
import { z } from "zod";
import { addDays, dublinParts, startOfWeek, type WeekStart } from "./day";
import { parsePair } from "./forex";
import type { TradeKind, TradeSource } from "./trading";

export const NEWS_IMPACTS = ["high", "medium", "low", "holiday"] as const;
export type NewsImpact = (typeof NEWS_IMPACTS)[number];
export const NEWS_IMPACT_LABELS: Record<NewsImpact, string> = { high: "High", medium: "Medium", low: "Low", holiday: "Holidays" };

export const NEWS_CURRENCIES = ["AUD", "CAD", "CHF", "CNY", "EUR", "GBP", "JPY", "NZD", "USD"] as const;
export type NewsCurrency = (typeof NEWS_CURRENCIES)[number];

export const NEWS_TYPES = ["growth", "inflation", "employment", "central_bank", "bonds", "housing", "consumer_surveys", "business_surveys", "speeches", "misc"] as const;
export type NewsType = (typeof NEWS_TYPES)[number];
export const NEWS_TYPE_LABELS: Record<NewsType, string> = {
  growth: "Growth",
  inflation: "Inflation",
  employment: "Employment",
  central_bank: "Central bank",
  bonds: "Bonds",
  housing: "Housing",
  consumer_surveys: "Consumer surveys",
  business_surveys: "Business surveys",
  speeches: "Speeches",
  misc: "Misc",
};

export const NEWS_VIEWS = ["today", "tomorrow", "week"] as const;
export type NewsView = (typeof NEWS_VIEWS)[number];
export const NEWS_VIEW_LABELS: Record<NewsView, string> = { today: "Today", tomorrow: "Tomorrow", week: "This week" };

export const newsFilter = z.strictObject({
  impacts: z.array(z.enum(NEWS_IMPACTS)),
  types: z.array(z.enum(NEWS_TYPES)),
  currencies: z.array(z.enum(NEWS_CURRENCIES)),
  view: z.enum(NEWS_VIEWS),
});
export type NewsFilter = z.output<typeof newsFilter>;

/** What Egor had set on Forex Factory. */
export const DEFAULT_NEWS_FILTER: NewsFilter = { impacts: ["high", "medium", "holiday"], types: [...NEWS_TYPES], currencies: ["GBP", "JPY", "USD"], view: "today" };
export const everything = (view: NewsView): NewsFilter => ({ impacts: [...NEWS_IMPACTS], types: [...NEWS_TYPES], currencies: [...NEWS_CURRENCIES], view });

export type NewsEvent = {
  title: string;
  /** A currency, or "All" for something like an OPEC meeting. */
  currency: string;
  impact: NewsImpact;
  type: NewsType;
  /** ISO, UTC. */
  at: string;
  /** The day and time in Dublin. time is null for all day, or when nobody knows yet. */
  date: string;
  time: string | null;
  /** Its time isn't fixed: it can come out at any moment that day. */
  tentative: boolean;
  forecast: string | null;
  previous: string | null;
};

const feedEvent = z.object({
  title: z.string().trim().min(1).max(200),
  country: z.string().trim().min(1).max(10),
  date: z.iso.datetime({ offset: true }),
  impact: z.string().max(40),
  forecast: z.string().trim().max(40).default(""),
  previous: z.string().trim().max(40).default(""),
});

/**
 * The feed doesn't say what kind an event is, so its name decides. The first that fits counts: a "BOJ Core CPI"
 * is about inflation, though a central bank publishes it.
 */
const TYPE_RULES: [NewsType, RegExp][] = [
  ["speeches", /\b(speaks|speech|testif(y|ies)|remarks)\b/i],
  ["bonds", /\b(auction|bond purchases?|TIC)\b/i],
  ["business_surveys", /\b(PMI|ifo|ZEW|tankan|NFIB|CBI|sentix|philly fed|empire state|richmond|chicago)\b|manufacturing index|(business|economic|investor) (climate|confidence|outlook|sentiment|expectations|optimism)|order expectations/i],
  ["housing", /\b(HPI|NHPI|NAHB|RICS|rightmove)\b|house price|housing|home sales|homebuilder|building (permits|approvals|consents)|mortgage|construction/i],
  ["inflation", /\b(CPI|PPI|PCE|SPPI|WPI|RPI|HICP|inflation|deflator)\b|prices? index|(import|export|commodity|producer|consumer|shop) prices/i],
  ["consumer_surveys", /consumer (confidence|sentiment|climate)|household confidence|\b(UoM|GfK)\b|optimism/i],
  ["employment", /employment|payrolls?|jobless|claim(s|ant)|\b(jobs?|JOLTS|wages?|labou?r)\b|earnings|participation rate/i],
  ["central_bank", /\b(BOE|BOJ|BOC|ECB|RBA|RBNZ|SNB|PBOC|FOMC|MPC|Fed|Buba|Beige Book)\b|monetary|(cash|overnight|policy|bank|funds|refinancing|prime|deposit|call) rate|money supply|rate statement/i],
  ["growth", /\b(GDP|GDT|capex)\b|retail|industrial|production|orders|trade balance|current account|spending|income|investment|sales|inventories|leading|economic activity|output|visitor arrivals/i],
];

export function newsType(title: string): NewsType {
  if (/crude oil|natural gas/i.test(title)) return "misc";
  return TYPE_RULES.find(([, rule]) => rule.test(title))?.[0] ?? "misc";
}

const IMPACT_OF: Record<string, NewsImpact> = { high: "high", medium: "medium", low: "low" };

/** The feed as the app keeps it, earliest first. An entry that makes no sense is left out; a feed that isn't one throws. */
export function readFeed(body: unknown): NewsEvent[] {
  return z
    .array(z.unknown())
    .max(2000)
    .parse(body)
    .flatMap((raw): NewsEvent[] => {
      const { data } = feedEvent.safeParse(raw);
      if (!data) return [];
      const at = new Date(data.date);
      const { date, hour, minute } = dublinParts(at);
      const impact = IMPACT_OF[data.impact.toLowerCase()] ?? "holiday";
      // Real times are on a round five minutes. The feed uses 02:01, 02:02… to keep undated events in order.
      const tentative = impact !== "holiday" && minute % 5 !== 0;
      return [
        {
          title: data.title,
          currency: data.country,
          impact,
          type: newsType(data.title),
          at: at.toISOString(),
          date,
          time: impact === "holiday" || tentative ? null : `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
          tentative,
          forecast: data.forecast || null,
          previous: data.previous || null,
        },
      ];
    })
    .sort((a, b) => a.at.localeCompare(b.at));
}

const isKnown = (currency: string): currency is NewsCurrency => (NEWS_CURRENCIES as readonly string[]).includes(currency);

/** What concerns every currency is always in, and a holiday has no type to go by. */
export function passes(event: NewsEvent, { impacts, types, currencies }: Omit<NewsFilter, "view">): boolean {
  return impacts.includes(event.impact) && (event.impact === "holiday" || types.includes(event.type)) && (!isKnown(event.currency) || currencies.includes(event.currency));
}

/** today: the calendar's day in Dublin, not the app's, because a market's day doesn't wait for 04:00. */
export function inView(event: Pick<NewsEvent, "date">, view: NewsView, today: string, weekStart: WeekStart): boolean {
  if (view === "today") return event.date === today;
  if (view === "tomorrow") return event.date === addDays(today, 1);
  const start = startOfWeek(today, weekStart);
  return event.date >= start && event.date <= addDays(start, 6);
}

/**
 * The day on the news card, of the events the filter lets through. next: the first still to come, today or later.
 * listed: today's, that one first. Without a time an event is neither next nor out: a speech can come at any
 * moment, and a holiday is all day.
 */
export function dayNews(events: NewsEvent[], today: string, now: number): { next: NewsEvent | undefined; holidays: NewsEvent[]; listed: NewsEvent[] } {
  const next = events.find((event) => event.time !== null && Date.parse(event.at) > now);
  const ofToday = events.filter((event) => event.date === today);
  const out = ofToday.filter((event) => event.time !== null && Date.parse(event.at) <= now).reverse();
  return {
    next,
    holidays: ofToday.filter((event) => event.impact === "holiday"),
    listed: [...(next?.date === today ? [next] : []), ...ofToday.filter((event) => event.time === null && event.impact !== "holiday"), ...out],
  };
}

/** An event that came out while a trade was open. */
export type HeldNews = { title: string; currency: string; impact: "high" | "medium"; /** ISO. */ at: string; /** HH:MM in Dublin. */ time: string };

/** Futures that move on American news: the CME's indices, metals, energy, bonds and currencies, with or without a contract month. */
const US_FUTURES = /^(M?ES|M?NQ|M?YM|RTY|M2K|M?GC|SI|SIL|M?HG|PL|M?CL|M?NG|RB|HO|Z[BNFTCSW]|UB|TN|M?6[ABCEJNS]|M?BT|M?ET)(?=$|[\s\d]|[FGHJKMNQUVXZ]\d)/;

/** The currencies whose news moves a trade: a pair's own two, or the dollar for American futures and gold. */
export function newsCurrencies({ source, instrument }: { source: TradeSource; instrument: string | null }): string[] {
  if (!instrument || source === "solana") return [];
  const name = instrument.trim().toUpperCase();
  if (source === "futures") return US_FUTURES.test(name) ? ["USD"] : [];
  if (/^(XAU|GOLD)/.test(name)) return ["USD"];
  const pair = parsePair(name);
  return pair ? [pair.base, pair.quote] : [];
}

type Held = { kind: TradeKind; source: TradeSource; instrument: string | null; entryAt: Date; entryTimeKnown: boolean; exitAt: Date | null; exitPrice: string | null };

/** The high and medium news with a set time that came out while the trade was open. Practice on past charts has none. */
export function newsDuring(trade: Held, events: NewsEvent[], now: Date): HeldNews[] {
  // Without its times nobody can say what it was held through.
  if (trade.kind === "backtest" || !trade.entryTimeKnown || (trade.exitAt === null && trade.exitPrice !== null)) return [];
  const currencies = newsCurrencies(trade);
  if (currencies.length === 0) return [];
  const [from, to] = [trade.entryAt.toISOString(), (trade.exitAt ?? now).toISOString()];
  return events.flatMap(({ title, currency, impact, at, time }) =>
    (impact === "high" || impact === "medium") && time !== null && at >= from && at <= to && currencies.includes(currency) ? [{ title, currency, impact, at, time }] : [],
  );
}

/** How far around a trade news is noted: the widest window a firm's rule can have. */
export const NEAR_MS = 60 * 60_000;

/** The high impact news around a closed trade, for a firm's news rule. Null when the calendar isn't of its week, or its times aren't known. */
export function newsAround(trade: Held, events: NewsEvent[]): HeldNews[] | null {
  if (trade.kind === "backtest" || !trade.entryTimeKnown || trade.exitAt === null || events.length === 0) return null;
  const week = startOfWeek(events[0].date, "sunday");
  const [first, last] = [trade.entryAt, trade.exitAt].map((at) => dublinParts(at).date);
  if (first < week || last > addDays(week, 6)) return null;
  const wide = { ...trade, entryAt: new Date(trade.entryAt.getTime() - NEAR_MS), exitAt: new Date(trade.exitAt.getTime() + NEAR_MS) };
  return newsDuring(wide, events, wide.exitAt).filter((event) => event.impact === "high");
}

/** What was known and what is found now, in the order it came out, each once. */
export function joinNews(known: HeldNews[] | null, found: HeldNews[]): HeldNews[] | null {
  const all = new Map([...(known ?? []), ...found].map((one) => [`${one.at} ${one.currency} ${one.title}`, one]));
  return all.size === 0 ? null : [...all.values()].sort((a, b) => a.at.localeCompare(b.at));
}
