import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findPages, PAGES, pageAt, tabPages } from "@/components/shell/pages";
import { addVisit, oftenVisited, readVisits, type Visits } from "@/lib/recent-pages";

const labels = (query: string) => findPages(query).map(({ label }) => label);
const DAY = 24 * 3_600_000;
const NOW = Date.UTC(2026, 11, 27, 12);

describe("finding a page by its name", () => {
  it("takes the start of a word, in any order and any case", () => {
    expect(labels("perf")[0]).toBe("Perfumes");
    expect(labels("SUB")[0]).toBe("Subscriptions");
    expect(labels("statement import")).toEqual(["Import a statement"]);
  });

  it("knows other words for it, after the pages that are called that", () => {
    expect(labels("cologne")).toEqual(["Perfumes"]);
    expect(labels("timetable")).toEqual(["Classes"]);
    expect(labels("trading")[0]).toBe("Trading");
    expect(labels("trades")).toContain("Solana");
  });

  it("leaves a task he's typing alone", () => {
    for (const text of ["", "s", "call the dentist", "Nothing called this", "book dentist tomorrow"]) expect(labels(text), text).toEqual([]);
  });

  it("only has pages that exist, each once", () => {
    const routes = readdirSync("src/app/(app)", { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith("page.tsx")).map((file) => `/${file.replace(/\/?page\.tsx$/, "")}`);
    const asPattern = routes.map((route) => new RegExp(`^${route.replace(/\[[^\]]+\]/g, "[^/]+")}$`));
    for (const { href } of PAGES) expect(asPattern.some((pattern) => pattern.test(href.split("?")[0])), href).toBe(true);
    expect(new Set(PAGES.map(({ href }) => href)).size).toBe(PAGES.length);
  });
});

describe("what a tab lists", () => {
  it("has every kind of media under Brain, so Media itself isn't a stop on the way", () => {
    const brain = tabPages("brain", "futures_forex").map(({ label }) => label);
    expect(brain).toEqual(["People", "Lessons", "Ideas", "Memories", "Films", "Shows", "Books", "Games", "Perfumes"]);
  });

  it("opens Trading on the side that was open last", () => {
    expect(tabPages("track", "solana").find(({ label }) => label === "Trading")?.href).toBe("/track/trading/solana");
  });
});

describe("the page an address counts for", () => {
  it("tells the kinds of media apart, and counts his lists as Tasks", () => {
    expect(pageAt("/brain/media", "perfume")?.label).toBe("Perfumes");
    expect(pageAt("/brain/media", null)?.label).toBe("Media");
    expect(pageAt("/tasks/7", null)?.label).toBe("Tasks");
  });

  it("is none for a record, and for what a tab opens by itself", () => {
    for (const path of ["/", "/track", "/brain", "/grow", "/brain/perfumes/3", "/habits/2"]) expect(pageAt(path, null), path).toBeNull();
  });
});

describe("recent pages", () => {
  const visited = (times: Record<string, number[]>): Visits =>
    Object.entries(times).flatMap(([href, days]) => days.map((ago) => ({ href, at: NOW - ago * DAY }))).sort((a, b) => a.at - b.at).reduce<Visits>((visits, { href, at }) => addVisit(visits, href, at), {});

  it("are the ones he goes back to, the most used first", () => {
    expect(oftenVisited(visited({ "/once": [0], "/some": [2, 1, 0], "/often": [4, 3, 2, 1, 0] }), NOW)).toEqual(["/often", "/some"]);
  });

  it("make room when he stops opening them", () => {
    const visits = visited({ "/old": [40, 39, 38, 37, 36], "/new": [1, 0] });
    expect(oftenVisited(visits, NOW)).toEqual(["/new"]);
  });

  it("count going in and out within ten minutes once", () => {
    const first = addVisit({}, "/a", NOW);
    expect(addVisit(first, "/a", NOW + 60_000)).toBe(first);
    expect(addVisit(first, "/a", NOW + 11 * 60_000)["/a"].score).toBeCloseTo(2, 1);
  });

  it("start again when what was saved can't be read", () => {
    for (const saved of [null, "", "nonsense", "null", "[1]", '{"/a":{"score":"x","at":1}}', '{"/a":null}']) expect(readVisits(saved), String(saved)).toEqual({});
  });
});
