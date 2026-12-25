import { describe, expect, it } from "vitest";
import { dayNews, DEFAULT_NEWS_FILTER, everything, inView, newsType, passes, readFeed } from "@/lib/news";

const raw = (more: object = {}) => ({ title: "Final GDP q/q", country: "USD", date: "2026-12-23T08:30:00-05:00", impact: "High", forecast: "4.3%", previous: "", ...more });

describe("the feed", () => {
  it("is read in Dublin time, earliest first, without what makes no sense", () => {
    const events = readFeed([raw(), raw({ title: "BOJ Gov Speaks", country: "JPY", date: "2026-12-22T20:05:00-05:00" }), { title: "Broken" }, raw({ date: "soon" })]);
    expect(events.map((event) => [event.title, event.date, event.time])).toEqual([["BOJ Gov Speaks", "2026-12-23", "01:05"], ["Final GDP q/q", "2026-12-23", "13:30"]]);
    expect(events[1]).toMatchObject({ impact: "high", type: "growth", forecast: "4.3%", previous: null, at: "2026-12-23T13:30:00.000Z" });
    // In summer time too.
    expect(readFeed([raw({ date: "2026-07-01T08:30:00-04:00" })])[0].time).toBe("13:30");
  });

  it("has events without a time: holidays, and those nobody can date yet", () => {
    const [holiday, tentative] = readFeed([raw({ impact: "Holiday", date: "2026-12-24T00:00:00Z" }), raw({ date: "2026-12-24T07:02:00Z" })]);
    expect(holiday).toMatchObject({ impact: "holiday", time: null, tentative: false });
    expect(tentative).toMatchObject({ time: null, tentative: true });
  });

  it("isn't taken for one when it's something else", () => {
    expect(() => readFeed({ error: "busy" })).toThrow();
  });
});

describe("the kind of an event", () => {
  it.each([
    ["FOMC Member Smith Speaks", "speeches"],
    ["30-y Bond Auction", "bonds"],
    ["Flash Manufacturing PMI", "business_surveys"],
    ["Philly Fed Manufacturing Index", "business_surveys"],
    ["Construction PMI", "business_surveys"],
    ["Existing Home Sales", "housing"],
    ["Halifax HPI m/m", "housing"],
    ["BOJ Core CPI y/y", "inflation"],
    ["Core PCE Price Index m/m", "inflation"],
    ["CB Consumer Confidence", "consumer_surveys"],
    ["Non-Farm Employment Change", "employment"],
    ["Average Hourly Earnings m/m", "employment"],
    ["Unemployment Claims", "employment"],
    ["Official Bank Rate", "central_bank"],
    ["Monetary Policy Statement", "central_bank"],
    ["Federal Funds Rate", "central_bank"],
    ["Core Retail Sales m/m", "growth"],
    ["Federal Budget Balance", "misc"],
    ["Crude Oil Inventories", "misc"],
  ])("%s", (title, type) => expect(newsType(title)).toBe(type));
});

describe("the filter", () => {
  const [event] = readFeed([raw()]);
  it("needs the impact, the type and the currency", () => {
    expect(passes(event, DEFAULT_NEWS_FILTER)).toBe(true);
    expect(passes(event, { ...DEFAULT_NEWS_FILTER, impacts: ["low"] })).toBe(false);
    expect(passes(event, { ...DEFAULT_NEWS_FILTER, types: ["bonds"] })).toBe(false);
    expect(passes(event, { ...DEFAULT_NEWS_FILTER, currencies: ["GBP"] })).toBe(false);
    expect(passes({ ...event, impact: "low", currency: "CHF" }, everything("today"))).toBe(true);
  });

  it("keeps what concerns every currency, and holidays whatever the types", () => {
    expect(passes({ ...event, currency: "All" }, { ...DEFAULT_NEWS_FILTER, currencies: [] })).toBe(true);
    expect(passes({ ...event, impact: "holiday" }, { ...DEFAULT_NEWS_FILTER, types: [] })).toBe(true);
  });

  it("shows a day, the next one or the week", () => {
    const on = (date: string, view: "today" | "tomorrow" | "week") => inView({ date }, view, "2026-12-23", "monday");
    expect([on("2026-12-23", "today"), on("2026-12-24", "today"), on("2026-12-24", "tomorrow")]).toEqual([true, false, true]);
    expect(["2026-12-20", "2026-12-21", "2026-12-27", "2026-12-28"].map((date) => on(date, "week"))).toEqual([false, true, true, false]);
  });
});

describe("the day on the card", () => {
  const events = readFeed([
    raw({ title: "Tokyo CPI", date: "2026-12-25T01:00:00Z" }),
    raw({ title: "Governor Speaks", date: "2026-12-25T07:02:00Z" }),
    raw({ title: "Bank Holiday", impact: "Holiday", date: "2026-12-25T13:00:00Z" }),
    raw({ title: "Home Sales", date: "2026-12-25T15:00:00Z" }),
    raw({ title: "GDP", date: "2026-12-28T13:30:00Z" }),
  ]);
  const on = (now: string) => dayNews(events, now.slice(0, 10), Date.parse(now));
  const titles = (list: { title: string }[]) => list.map(({ title }) => title);

  it("has the bank holidays, which have no time and are neither next nor out", () => {
    const { holidays, listed, next } = on("2026-12-25T12:00:00Z");
    expect(titles(holidays)).toEqual(["Bank Holiday"]);
    expect(titles(listed)).toEqual(["Home Sales", "Governor Speaks", "Tokyo CPI"]);
    expect(next?.title).toBe("Home Sales");
  });

  it("keeps them all day, and looks ahead when nothing else is left", () => {
    const { holidays, listed, next } = on("2026-12-25T22:00:00Z");
    expect(holidays).toHaveLength(1);
    expect(titles(listed)).toEqual(["Governor Speaks", "Home Sales", "Tokyo CPI"]);
    expect(next?.title).toBe("GDP");
    expect(on("2026-12-26T12:00:00Z")).toMatchObject({ holidays: [], listed: [] });
  });
});
