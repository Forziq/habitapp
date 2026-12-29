import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrast } from "@/lib/accent";
import { collectionPage, DESIGN_BYTES, DESIGN_STANDARD, lookCss, lookFor, looksOf, NEEDS, rightLooks, tabPage, type PageKind, type Shown } from "@/lib/page-design";
import { designFaults } from "@/lib/page-design-check";
import { DESIGN_EXAMPLE, DESIGN_GUIDE } from "@/lib/page-design-guide";
import { pageMessage } from "@/lib/page-design-messages";

const LIGHT = `<meta name="look-light" content="#ffffff #111111 #0b5c3b #ffffff">`;
const design = (kind: PageKind, inside = "", looks = LIGHT) => `${looks}<main>${NEEDS[kind].map((name) => `<${name}></${name}>`).join("")}${inside}</main>`;

describe("what a design is refused for", () => {
  it("nothing, when it has every part and its colours", () => {
    for (const kind of Object.keys(NEEDS) as PageKind[]) expect(designFaults(design(kind), kind), kind).toEqual([]);
    const free = `<link rel="preconnect" href="https://fonts.gstatic.com"><link href="https://fonts.googleapis.com/css2?family=Lexend&display=swap" rel="stylesheet"><svg xmlns="http://www.w3.org/2000/svg"><use href="#road"/></svg><style>.a{background:url(#g) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E")}</style><script>const s = "http://www.w3.org/2000/svg"; if (1 < 2 && a.href) b = 4 / 2;</script><lo-card for="3"></lo-card><lo-picture for="next"></lo-picture><a href="#top">Up</a>`;
    expect(designFaults(design("collection", free), "collection")).toEqual([]);
  });

  it("parts that are missing, there twice, or have nothing to show", () => {
    const [faults] = designFaults(design("collection").replace("<lo-next></lo-next>", ""), "collection");
    expect(faults).toMatch(/<lo-next> is missing/);
    // One that only a script would make isn't there.
    expect(designFaults(design("collection").replace("<lo-next></lo-next>", `<!-- <lo-next></lo-next> --><script>x = "<lo-next></lo-next>"</script>`), "collection")).toEqual([faults]);
    expect(designFaults(design("theme", "<lo-pick></lo-pick>"), "theme")).toEqual(["<lo-pick> is there 2 times and may be there once."]);
    expect(designFaults(design("theme", "<lo-write></lo-write>"), "theme")).toEqual([expect.stringMatching(/^<lo-write> has nothing to show/)]);
  });

  it("what the frame wouldn't run or show", () => {
    const refused = (inside: string, reason: RegExp) => expect(designFaults(design("theme", inside), "theme").join(" "), inside).toMatch(reason);
    refused(`<iframe srcdoc="x"></iframe>`, /<iframe> isn't allowed/);
    refused(`<FORM></FORM>`, /<form> isn't allowed/);
    refused(`<base target="_top">`, /<base> isn't allowed/);
    refused(`<meta http-equiv="refresh" content="0;url=#">`, /http-equiv/);
    refused(`<script src="data:text/javascript,1"></script>`, /without src/);
    refused(`<link rel="stylesheet" href="data:text/css,a">`, /only be for Google Fonts/);
    refused(`<style>@import "https://fonts.googleapis.com/css2?family=Lexend";</style>`, /not with @import/);
    refused(`<img src="https://example.org/a.png">`, /https:\/\/example\.org\/a\.png/);
    refused(`<img src=//example.org/a.png>`, /\/\/example\.org\/a\.png/);
    refused(`<script>new WebSocket("wss://example.org")</script>`, /wss:\/\/example\.org/);
    refused(`<div style="background:url(/api/uploads/1)"></div>`, /\/api\/uploads\/1/);
    refused(`<img src="https://fonts.googleapis.com.example.org/a">`, /example\.org/);
    refused("x".repeat(DESIGN_BYTES), /KB at most/);
  });

  it("colours that are missing, written wrongly, or can't be read", () => {
    expect(designFaults(design("theme", "", ""), "theme")).toEqual([expect.stringMatching(/named colours are missing/)]);
    expect(designFaults(design("theme", "", `<meta name="look-dark" content="#000 #fff red #000">`), "theme")).toEqual([expect.stringMatching(/look-dark needs four colours/)]);
    expect(designFaults(design("theme", "", `<meta name="look-dark" content="#101010 #ffffff #1b2f3a #ffffff">`), "theme")).toEqual([expect.stringMatching(/^look-dark: accent on ground is 1\.\d:1/)]);
    expect(designFaults(design("theme", "<style>:root{--ground: red}</style>"), "theme")).toEqual([expect.stringMatching(/Don't set --ground/)]);
    expect(designFaults(design("theme", "<style>:root{--ground-line: red}</style>"), "theme")).toEqual([]);
  });
});

describe("a design's looks", () => {
  it("are read however the tag is written, and only used when they're whole", () => {
    expect(looksOf(`<META content='#0B0D14, #f3f1ea #ff5fa2 #14060d' name=look-dark>`)).toEqual({});
    const html = `<meta content='#0B0D14, #f3f1ea #ff5fa2 #14060d' name='look-dark'><meta name="look-light" content="#fff">`;
    expect(looksOf(html)).toEqual({ dark: { ground: "#0b0d14", words: "#f3f1ea", accent: "#ff5fa2", "on-accent": "#14060d" }, light: null });
    expect(Object.keys(rightLooks(html))).toEqual(["dark"]);
    expect([lookFor(rightLooks(html), "light"), lookFor(rightLooks(LIGHT), "light"), lookFor(rightLooks(LIGHT), "dark")]).toEqual(["dark", "light", "light"]);
  });

  it("give quiet words that can still be read", () => {
    const css = lookCss(rightLooks(LIGHT));
    expect(css).toMatch(/^html\[data-look=light\]\{color-scheme:light;--ground:#ffffff;--words:#111111;--accent:#0b5c3b;--on-accent:#ffffff;--quiet:#[0-9a-f]{6}\}$/);
    expect(contrast(css.match(/--quiet:(#\w+)/)![1], "#ffffff")).toBeGreaterThanOrEqual(4.5);
  });
});

const TODAY = "2026-12-29";
const film = (id: number, over: Partial<Shown> = {}) => ({ id, kind: "film" as const, title: `Film ${id}`, creator: "", year: 2020, status: "backlog" as const, rating: null, minutes: 120, releasedOn: null, cover: null, section: "", tag: "essential" as const, note: "", ...over });

describe("what a page is sent", () => {
  it("a collection: the route, the count and what's next, as the app has worked them out", () => {
    const items = [film(1, { status: "done", section: "One", rating: 4.5 }), film(2, { section: "One", tag: "extra" }), film(3, { section: "One", tag: "optional", minutes: null }), film(4, { section: "Two", releasedOn: "2027-05-01", year: 2027 })];
    const page = collectionPage({ collection: { name: "Tides", line: "", style: "collection" }, items, route: "full", next: { item: items[2], before: [items[1]] }, unseen: 2, art: { 3: { wide: "/w", colours: ["#123456"] } }, today: TODAY });
    expect(page).toMatchObject({ kind: "collection", route: "full", progress: { done: 1, total: 3, left: "At least 2 h left" }, next: { id: 3, label: "Watch next", button: "Watched", to: "done", before: [2], another: false }, nothing: null, ticks: true });
    expect(page.sections).toEqual([{ name: "One", ids: [1, 2, 3], done: 1 }, { name: "Two", ids: [4], done: 0 }]);
    expect(page.titles.map(({ time, out, wide, statusText }) => [time, out, wide, statusText])).toEqual([["2 h", null, null, "Watched"], ["2 h", null, null, "To watch"], [null, null, "/w", "To watch"], ["2 h", "Out 1 May 2027", null, "To watch"]]);
    const short = collectionPage({ collection: { name: "Tides", line: "", style: "collection" }, items, route: "short", next: null, upcoming: items[3], unseen: 0, art: {}, today: TODAY });
    expect(short.sections.map(({ ids }) => ids)).toEqual([[1], [4]]);
    expect([short.next, short.nothing, short.progress.total]).toEqual([null, { title: "Film 4", line: "Out 1 May 2027" }, 2]);
  });

  it("a theme: no route, and the one it picked", () => {
    const items = [film(1), film(2, { kind: "show" })];
    const theme = { collection: { name: "Rainy", line: "", style: "theme" as const }, items, route: "full" as const, next: null, art: {}, today: TODAY };
    expect(collectionPage({ ...theme, unseen: 2 })).toMatchObject({ next: null, nothing: null, toPick: 2, route: null });
    expect(collectionPage({ ...theme, unseen: 2, picked: items[1] }).next).toEqual({ id: 2, label: "How about this one", button: "Start watching", to: "in_progress", before: [], another: true });
    expect(collectionPage({ ...theme, unseen: 0 }).nothing).toEqual({ title: "All seen", line: "" });
  });

  it("a tab: its shelves without the empty ones", () => {
    const page = tabPage({ tab: "watch", name: "Watch", shelves: [{ name: "Watching", items: [] }, { name: "To watch", items: [film(1)] }], all: [film(1), film(2, { status: "done" })], collections: [], write: [], art: {}, today: TODAY });
    expect(page).toMatchObject({ kind: "watch", sections: [{ name: "To watch", ids: [1], done: 0 }], progress: { done: 1, total: 2 }, nothing: { title: "Nothing under way" }, ticks: false });
  });
});

describe("what a page may say", () => {
  it("is a short list, and nothing beside it", () => {
    const fine = (message: unknown) => pageMessage.safeParse(message).success;
    expect([{ type: "ready" }, { type: "hidden" }, { type: "move", id: 3, status: "done" }, { type: "stars", id: 3, stars: 4.5 }, { type: "stars", id: 3, stars: null }, { type: "open", id: 3, box: { x: 0, y: -40.5, width: 100, height: 150 }, scrolled: 0 }, { type: "open", id: 3, box: null, scrolled: 12 }].every(fine)).toBe(true);
    for (const message of [null, "ready", { type: "delete", id: 3 }, { type: "move", id: 3, status: "gone" }, { type: "move", id: "3", status: "done" }, { type: "move", id: 3, status: "done", title: "x" }, { type: "stars", id: 3, stars: 9 }, { type: "open", id: 3, href: "https://example.org" }, { type: "error", message: "x".repeat(301) }]) expect(fine(message), JSON.stringify(message)).toBe(false);
  });
});

describe("the standard", () => {
  it("has an example that passes, and names every part, variable and function of the kit", () => {
    expect(designFaults(DESIGN_EXAMPLE, "collection")).toEqual([]);
    const kit = readFileSync("integrations/page-kit/kit.js", "utf8");
    const parts = [...kit.matchAll(/part: (?:[^"`,}]*\? )?["`]([^"`$]+)(?:["`] : ["`]([^"`]+))?/g)].flatMap(([, a, b]) => [a, b ?? ""]).flatMap((text) => text.split(" ")).filter(Boolean);
    const named = new Set(DESIGN_GUIDE.match(/[\w-]+/g));
    expect(parts.length).toBeGreaterThan(40);
    const missing = [...new Set(parts)].filter((part) => !named.has(part) && part !== "body" && part !== "section-");
    expect(missing).toEqual([]);
    for (const variable of new Set(kit.match(/--lo-\w+/g))) expect(DESIGN_GUIDE).toContain(variable);
    const [, functions] = kit.match(/const LO = \{([\s\S]*?)\n {2}\};/)!;
    for (const [, name] of functions.matchAll(/^ {4}(\w+)[:(]/gm)) expect(DESIGN_GUIDE, name).toContain(`LO.${name}`);
    for (const name of Object.values(NEEDS).flat()) expect(DESIGN_GUIDE).toContain(`<${name}>`);
  });

  it("keeps everything a design of the first standard may use", () => {
    const kit = readFileSync("integrations/page-kit/kit.js", "utf8");
    const parts = "layout poster-link poster words label title-link title meta note before before-link buttons button another count done left track bar group choice choice-on section section-head section-name section-count list card card-seen card-link no-poster name time extra tick tick-on disc rows row";
    for (const part of parts.split(" ")) expect(kit, part).toMatch(new RegExp(`part: [^,}]*["\`\\s]${part}["\\s]`));
    for (const name of ["--lo-poster", "--lo-gap", "--lo-corner", "--lo-shape", "data-nothing", "data-calm", "--room-top", "--room-bottom", "lo-card", "lo-picture", "loop(", "openCollection:", "move:", "stars:", "route:", "pick:", "open:"]) expect(kit).toContain(name);
    expect(DESIGN_STANDARD).toBe(1);
  });
});
