// The economic calendar beside the trading journal: what the weekly feed says, which kind of event each one is, and Egor's filter.
import { z } from "zod";
import { addDays, dublinParts, startOfWeek, type WeekStart } from "./day";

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
