// Pages of Media that Claude designs in a chat: a collection's, a theme's, or one of its tabs. A design is HTML in the
// database, shown in a locked frame (api/media-page). The app works out everything it shows here, with the same rules as
// its own page, and the kit in the frame only draws it (integrations/page-kit).
import { contrast, mixed } from "./accent";
import { bySection, hasRoutes, isOut, leftText, onRoute, outText, routeProgress, type CollectionStyle, type Route } from "./collections";
import { MEDIA_KIND_NAMES, MEDIA_WORDS, timeText, type MediaKind, type MediaStatus, type MediaTab } from "./media";

/** Goes up when a design made by the old one would no longer pass. */
export const DESIGN_STANDARD = 1;
export const DESIGN_BYTES = 200 * 1024;
export const VERSIONS_KEPT = 20;
export const WISH_MAX = 300;
export const LINE_MAX = 160;
export const TASTE_MAX = 200;
export const TASTE_LINES = 40;

export type DesignTarget = { collectionId: number } | { tab: MediaTab };
export type PageKind = CollectionStyle | MediaTab;

/** The kit's parts a page can't do without, each there once. One with nothing to show draws nothing. */
export const NEEDS: Record<PageKind, readonly string[]> = {
  collection: ["lo-next", "lo-progress", "lo-route", "lo-titles"],
  theme: ["lo-pick", "lo-progress", "lo-titles"],
  watch: ["lo-next", "lo-collections", "lo-titles"],
  book: ["lo-next", "lo-write", "lo-collections", "lo-titles"],
  game: ["lo-next", "lo-collections", "lo-titles"],
};

/** What the kit found when a design was opened. */
export type DesignCheck = {
  versionId: number;
  at: string;
  /** Why the app's own page is there instead. Null: the design works. */
  broken: string | null;
  /** It was slow rather than wrong, so it gets another chance next time. */
  late: boolean;
  /** Small things for Claude to put right. */
  faults: string[];
};

// Colours -----------------------------------------------------------------------------------------

export const LOOKS = ["light", "dark"] as const;
export type Look = (typeof LOOKS)[number];
/** The four colours a design names for each look, in the order of its meta tag. */
export const NAMED = ["ground", "words", "accent", "on-accent"] as const;
export type NamedColours = Record<(typeof NAMED)[number], string>;
export type Looks = Partial<Record<Look, NamedColours>>;

const META = /<meta\b[^>]*>/gi;
const attribute = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i"))?.slice(1).find((value) => value !== undefined);

/** `<meta name="look-dark" content="#0b0d14 #f3f1ea #ff5fa2 #14060d">`: ground, words, accent, words on the accent. Null where the tag isn't right. */
export function looksOf(html: string): Partial<Record<Look, NamedColours | null>> {
  const found: Partial<Record<Look, NamedColours | null>> = {};
  for (const [tag] of html.matchAll(META)) {
    const look = LOOKS.find((one) => attribute(tag, "name") === `look-${one}`);
    if (!look) continue;
    const colours = (attribute(tag, "content") ?? "").trim().toLowerCase().split(/[\s,]+/);
    const right = colours.length === NAMED.length && colours.every((colour) => /^#[0-9a-f]{6}$/.test(colour));
    found[look] = right ? (Object.fromEntries(NAMED.map((name, i) => [name, colours[i]])) as NamedColours) : null;
  }
  return found;
}

export function rightLooks(html: string): Looks {
  return Object.fromEntries(Object.entries(looksOf(html)).filter(([, colours]) => colours));
}

/** The look a design is shown in: the app's, or the only one it has. */
export const lookFor = (looks: Looks, wanted: Look): Look => (looks[wanted] ? wanted : wanted === "light" ? "dark" : "light");

const READS = 4.5;
/** Quieter words, as near to the ground as they can go and still be read. */
function quiet({ ground, words }: NamedColours): string {
  for (let part = 0.38; part > 0; part -= 0.02) {
    const colour = mixed(words, ground, part);
    if (contrast(colour, ground) >= READS) return colour;
  }
  return words;
}

/** The named colours as variables, for the design and the kit. */
export function lookCss(looks: Looks): string {
  return LOOKS.flatMap((look) => {
    const colours = looks[look];
    if (!colours) return [];
    const values = NAMED.map((name) => `--${name}:${colours[name]}`);
    return [`html[data-look=${look}]{color-scheme:${look};${values.join(";")};--quiet:${quiet(colours)}}`];
  }).join("");
}

/** The app's own bars and buttons round a design, in its colours. `only`: the one look it has. */
export function barsLook(looks: Looks): { css: string; only: Look | null } {
  const { light, dark } = looks;
  const one = light ?? dark;
  if (!one) return { css: "", only: null };
  const both = (name: (colours: NamedColours) => string) => (light && dark ? `light-dark(${name(light)},${name(dark)})` : name(one));
  const [ground, words, soft, accent] = [both((c) => c.ground), both((c) => c.words), both(quiet), both((c) => c.accent)];
  // Twice the class, so it wins over what a page's colours usually do to these (page-wash.css).
  return {
    css: `:root:root{--page-top:${ground};--page-foot:${ground};--page-sky:linear-gradient(${ground},${ground});--accent-words:${accent}}.lifeos.lifeos:has([data-design]){--ink:${words};--ink-2:${soft};--ink-3:${soft}}`,
    only: light && dark ? null : light ? "light" : "dark",
  };
}

/** Which named pairs can't be read, in words. */
export function unread(look: Look, colours: NamedColours): string[] {
  const pairs = [["words", "ground"], ["accent", "ground"], ["on-accent", "accent"]] as const;
  return pairs.flatMap(([a, b]) => {
    const ratio = contrast(colours[a], colours[b]);
    return ratio >= READS ? [] : [`look-${look}: ${a} on ${b} is ${ratio.toFixed(1)}:1 and has to be ${READS}:1 or more.`];
  });
}

// What a page shows -------------------------------------------------------------------------------

/** What the app has about a title, as every list of Media does. */
export type Shown = {
  id: number; kind: MediaKind; title: string; creator: string; year: number | null; status: MediaStatus; rating: number | null; minutes: number | null; releasedOn: string | null;
  cover: { thumb: string; full: string } | null;
  section?: string; tag?: "essential" | "optional" | "extra"; note?: string;
};
/** A title's wide picture and its poster's colours, only asked for when a page is designed. */
export type Art = Record<number, { wide: string | null; colours: string[] }>;

export type PageTitle = {
  id: number; kind: MediaKind; kindName: string; title: string; creator: string; year: number | null;
  minutes: number | null; /** "2 h 6 min". */ time: string | null;
  section: string; tag: "essential" | "optional" | "extra"; note: string;
  status: MediaStatus; /** "Watched". */ statusText: string; stars: number | null;
  /** "Out 17 Dec". Null: it's out. */ out: string | null;
  poster: { small: string; large: string } | null; wide: string | null; colours: string[];
};
export type PageNext = { id: number; label: string; /** The button's words, and what pressing it makes of the title. */ button: string; to: MediaStatus; before: number[]; /** Another one can be asked for. */ another: boolean };
export type PageCollection = { id: number; name: string; done: number; total: number; fronts: number[] };

export type PageState = {
  kind: PageKind; name: string; line: string;
  titles: PageTitle[];
  /** On the route he's on, or the shelves of a tab. */
  sections: { name: string; ids: number[]; done: number }[];
  next: PageNext | null;
  /** In place of a next one: "All seen", or what isn't out yet. */
  nothing: { title: string; line: string } | null;
  progress: { done: number; total: number; left: string | null };
  /** Null: there is no choice. */
  route: Route | null;
  /** A theme's: how many are still to see. */
  toPick: number;
  collections: PageCollection[];
  write: { title: string; line: string }[];
  /** Whether a poster has its tick. */
  ticks: boolean;
};

const toPageTitle = (item: Shown, art: Art, today: string): PageTitle => ({
  id: item.id, kind: item.kind, kindName: MEDIA_KIND_NAMES[item.kind], title: item.title, creator: item.creator, year: item.year,
  minutes: item.minutes, time: item.minutes ? timeText(item.minutes) : null,
  section: item.section ?? "", tag: item.tag ?? "essential", note: item.note ?? "",
  status: item.status, statusText: MEDIA_WORDS[item.kind].status[item.status], stars: item.rating,
  out: isOut(item, today) ? null : outText(item, today),
  poster: item.cover && { small: item.cover.thumb, large: item.cover.full },
  wide: art[item.id]?.wide ?? null, colours: art[item.id]?.colours ?? [],
});

/** A film is watched in one tap. What takes longer is started first. */
export function nextStep({ kind, status }: Pick<Shown, "kind" | "status">, oneTap = kind === "film"): Pick<PageNext, "button" | "to"> {
  const words = MEDIA_WORDS[kind];
  return status === "in_progress" || oneTap ? { button: words.status.done, to: "done" } : { button: words.start, to: "in_progress" };
}

const doneOf = (items: readonly Pick<Shown, "status">[]) => items.filter(({ status }) => status === "done").length;

type Placed = Shown & Required<Pick<Shown, "section" | "tag" | "note">>;
type CollectionPage = {
  collection: { name: string; line: string; style: CollectionStyle };
  items: readonly Placed[];
  route: Route;
  next: { item: Placed; before: readonly Placed[] } | null;
  /** The next one that isn't out yet. */
  upcoming?: Placed;
  /** The one a theme has picked, and how many it can pick from. */
  picked?: Placed;
  unseen: number;
  art: Art;
  today: string;
};

/** A collection's or theme's page, from what its own screen has worked out. */
export function collectionPage({ collection, items, route, next, upcoming, picked, unseen, art, today }: CollectionPage): PageState {
  const ordered = collection.style === "collection";
  const chosen = next?.item ?? picked;
  const { done, total, ...left } = routeProgress(items, ordered ? route : "full");
  const shown = ordered && route === "short" ? items.filter((item) => onRoute(item, "short")) : items;
  return {
    kind: collection.style, name: collection.name, line: collection.line,
    titles: items.map((item) => toPageTitle(item, art, today)),
    sections: bySection(shown).map(({ section, items: own }) => ({ name: section, ids: own.map(({ id }) => id), done: doneOf(own) })),
    next: chosen ? { id: chosen.id, label: picked ? "How about this one" : chosen.status === "in_progress" ? "Watching now" : "Watch next", ...nextStep(chosen), before: next?.before.map(({ id }) => id) ?? [], another: picked !== undefined && unseen > 1 } : null,
    nothing: chosen || (!ordered && unseen > 0) ? null : upcoming ? { title: upcoming.title, line: outText(upcoming, today) } : { title: "All seen", line: "" },
    progress: { done, total, left: leftText({ done, total, ...left }) },
    route: ordered && hasRoutes(items) ? route : null,
    toPick: ordered ? 0 : unseen,
    collections: [], write: [], ticks: true,
  };
}

type TabPage = {
  tab: MediaTab; name: string;
  /** The ones on its shelves. */
  shelves: { name: string; items: readonly Shown[] }[];
  /** With the ones that only stand in a collection. */
  all: readonly Shown[];
  hero?: { item: Shown; label: string; oneTap: boolean; another: boolean };
  collections: PageCollection[];
  write: { title: string; line: string }[];
  art: Art;
  today: string;
};

/** A book he's in asks what he read, and stays under way. */
const heroStep = (item: Shown, oneTap: boolean): Pick<PageNext, "button" | "to"> =>
  item.kind === "book" && item.status === "in_progress" ? { button: "Add what you read", to: "in_progress" } : nextStep(item, oneTap);

/** The Watch, Books or Games tab, from what Media has worked out. */
export function tabPage({ tab, name, shelves, all, hero, collections, write, art, today }: TabPage): PageState {
  return {
    kind: tab, name, line: "",
    titles: all.map((item) => toPageTitle(item, art, today)),
    sections: shelves.filter(({ items }) => items.length > 0).map(({ name: shelf, items }) => ({ name: shelf, ids: items.map(({ id }) => id), done: doneOf(items) })),
    next: hero ? { id: hero.item.id, label: hero.label, ...heroStep(hero.item, hero.oneTap), before: [], another: hero.another } : null,
    nothing: hero ? null : { title: "Nothing under way", line: "" },
    progress: { done: doneOf(all), total: all.length, left: null },
    route: null, toPick: 0, collections, write, ticks: false,
  };
}
