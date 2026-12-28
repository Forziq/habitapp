import { describe, expect, it } from "vitest";
import { bySection, cardFronts, draggedTo, genreFor, hasGenre, hasRoutes, leftText, looksLike, moveEntry, outText, routeProgress, standingOf, watchNext, type CollectionTag, type Entry } from "@/lib/collections";
import { plainTitle, seasonOf, timeText } from "@/lib/media";

const TODAY = "2026-12-28";
let nextId = 1;
const entry = (title: string, tag: CollectionTag = "essential", more: Partial<Entry> = {}): Entry => ({ id: nextId++, kind: "film", title, status: "backlog", year: 2010, minutes: 120, releasedOn: null, section: "", note: "", tag, ...more });
const next = (items: Entry[], route: "full" | "short") => {
  const found = watchNext(items, route, TODAY);
  return found && [found.item.title, ...found.before.map(({ title }) => title)];
};

describe("what to watch next", () => {
  const list = (first: Partial<Entry> = {}) => [entry("One", "essential", first), entry("Two", "optional"), entry("Aside", "extra"), entry("Three")];

  it("is the first one still to see on the route, with the extras that belong before it", () => {
    expect(next(list(), "full")).toEqual(["One"]);
    expect(next(list({ status: "done" }), "full")).toEqual(["Two"]);
    // On the short route the optional one is passed over, and the extra still belongs before the next.
    expect(next(list({ status: "done" }), "short")).toEqual(["Three", "Aside"]);
    const seen = list().map((one) => ({ ...one, status: "done" as const }));
    expect(next(seen, "full")).toBeNull();
    expect(next([...seen, entry("Left", "extra")], "full")).toBeNull();
  });

  it("is what's under way before anything else, and never something that isn't out", () => {
    expect(next([entry("One"), entry("Two", "essential", { status: "in_progress" })], "full")).toEqual(["Two"]);
    expect(next([entry("Soon", "essential", { releasedOn: "2026-12-29" }), entry("Out", "essential", { releasedOn: TODAY })], "full")).toEqual(["Out"]);
    expect(next([entry("Next year", "essential", { year: 2027 })], "full")).toBeNull();
    expect(next([entry("Soon", "extra", { year: 2027 }), entry("Out")], "full")).toEqual(["Out"]);
  });
});

describe("how far he is", () => {
  it("counts the route's titles and the hours that are left", () => {
    const items = [entry("One", "essential", { status: "done" }), entry("Two", "optional", { minutes: 90 }), entry("Three", "essential", { minutes: 150 }), entry("Aside", "extra", { minutes: 600 })];
    expect(routeProgress(items, "full")).toEqual({ done: 1, total: 3, minutesLeft: 240, atLeast: false });
    expect(routeProgress(items, "short")).toEqual({ done: 1, total: 2, minutesLeft: 150, atLeast: false });
    expect(leftText(routeProgress(items, "full"))).toBe("4 h left");
    expect(hasRoutes(items)).toBe(true);
    expect(hasRoutes(items.filter(({ tag }) => tag !== "optional"))).toBe(false);
  });

  it("says at least when a time is missing, and nothing when none is known", () => {
    const gaps = [entry("One", "essential", { minutes: null }), entry("Two", "essential", { minutes: 50 })];
    expect(leftText(routeProgress(gaps, "full"))).toBe("At least 50 min left");
    expect(leftText(routeProgress(gaps.slice(0, 1), "full"))).toBeNull();
    // One he has seen can do without.
    expect(routeProgress([entry("Seen", "essential", { minutes: null, status: "done" })], "full").atLeast).toBe(false);
  });

  it("puts a collection on a shelf by what counts", () => {
    const [one, two, aside] = [entry("One"), entry("Two", "optional"), entry("Aside", "extra")];
    const done = (item: Entry): Entry => ({ ...item, status: "done" });
    expect(standingOf([one, two, aside])).toBe("backlog");
    expect(standingOf([done(one), two, aside])).toBe("in_progress");
    expect(standingOf([one, two, done(aside)])).toBe("in_progress");
    expect(standingOf([done(one), done(two), aside])).toBe("done");
    expect(standingOf([])).toBe("backlog");
  });

  it("has the next poster in front of its card, and the ones after it behind", () => {
    const items = ["A", "B", "C", "D"].map((title) => entry(title));
    const fronts = (list: Entry[]) => cardFronts(list, "full", TODAY).map(({ title }) => title);
    expect(fronts(items)).toEqual(["A", "B", "C"]);
    items[0].status = items[1].status = "done";
    expect(fronts(items)).toEqual(["C", "D", "B"]);
    items.forEach((item) => (item.status = "done"));
    expect(fronts(items)).toEqual(["D", "C", "B"]);
    expect(fronts([])).toEqual([]);
  });
});

describe("the order", () => {
  it("moves one title, which takes the heading of where it lands", () => {
    const items = [entry("A", "essential", { section: "One" }), entry("B", "essential", { section: "One" }), entry("C", "essential", { section: "Two" }), entry("D", "essential", { section: "Two" })];
    const [a, , , d] = items;
    const show = (list: Entry[]) => list.map(({ title, section }) => `${title} ${section}`);
    expect(show(moveEntry(items, a.id, 2))).toEqual(["B One", "C Two", "A Two", "D Two"]);
    expect(show(moveEntry(items, d.id, 0))).toEqual(["D One", "A One", "B One", "C Two"]);
    expect(show(moveEntry(items, a.id, 99))).toEqual(["B One", "C Two", "D Two", "A Two"]);
    expect(moveEntry(items, a.id, 0)).toEqual(items);
    expect(moveEntry(items, 0, 2)).toEqual(items);
    expect(bySection(items).map(({ section, items: own }) => [section, own.length])).toEqual([["One", 2], ["Two", 2]]);
  });
});

it("knows which title was dragged, up, down or past its neighbour", () => {
  expect(draggedTo([1, 2, 3, 4], [2, 3, 1, 4])).toEqual({ id: 1, to: 2 });
  expect(draggedTo([1, 2, 3, 4], [4, 1, 2, 3])).toEqual({ id: 4, to: 0 });
  // Either could have been dragged past the other: the order is the same.
  expect(draggedTo([1, 2, 3], [1, 3, 2])).toEqual({ id: 2, to: 2 });
  expect(draggedTo([1, 2], [1, 2])).toBeNull();
});

it("says when something comes out", () => {
  expect(outText({ releasedOn: "2026-12-31", year: 2026 }, TODAY)).toBe("Out 31 Dec");
  expect(outText({ releasedOn: "2027-05-04", year: 2027 }, TODAY)).toBe("Out 4 May 2027");
  expect(outText({ releasedOn: null, year: 2028 }, TODAY)).toBe("Out in 2028");
});

describe("genres and names", () => {
  it("finds the genre in a theme's name", () => {
    expect(["Horror", "horror nights", "Anime", "Sci-Fi", "Comfort", "Star Wars", "War films", "Rom com"].map(genreFor)).toEqual(["Horror", "Horror", "Anime", "Science fiction", null, null, "War", null]);
    expect(hasGenre({ genres: ["Animation"], language: "ja" }, "Anime")).toBe(true);
    expect(hasGenre({ genres: ["Animation"], language: "en" }, "Anime")).toBe(false);
    expect(hasGenre({ genres: ["Sci-Fi & Fantasy"], language: "en" }, "Fantasy")).toBe(true);
  });

  it("offers a new collection what sounds like it", () => {
    const titles = ["Fast Five", "The Fast and the Furious", "Fast & Furious 6", "Furious Hours", "Breakfast"].map((title) => ({ title }));
    expect(looksLike("Fast & Furious", titles).map(({ title }) => title)).toEqual(["Fast Five", "The Fast and the Furious", "Fast & Furious 6"]);
    expect(looksLike("Fa", titles)).toEqual([]);
  });

  it("reads titles however they're written, and the season in one", () => {
    expect(plainTitle("The Fast & the Furious")).toBe(plainTitle("Fast and the Furious"));
    expect(plainTitle("Spider-Man: No Way Home")).toBe("spider man no way home");
    expect(plainTitle("Amélie")).toBe("amelie");
    expect(seasonOf("Loki, season 1")).toEqual({ show: "Loki", season: 1 });
    expect(seasonOf("What If...? (Season 2)")).toEqual({ show: "What If...?", season: 2 });
    expect(["Se7en", "Class of 07", "Apollo 13", "Open Season 2"].map((title) => seasonOf(title)?.show ?? null)).toEqual([null, null, null, "Open"]);
    expect([45, 60, 126].map(timeText)).toEqual(["45 min", "1 h", "2 h 6 min"]);
  });
});
