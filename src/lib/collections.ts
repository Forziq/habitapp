// Themes and collections (Brain → Media). A collection is an order to go through: what's next, how far he is and how much
// is left. A theme is a filter, and can fill itself with a genre.
import { dayMonth, fullDate } from "./dates";
import { plainTitle, type MediaKind, type MediaStatus } from "./media";

export const COLLECTION_STYLES = ["theme", "collection"] as const;
export type CollectionStyle = (typeof COLLECTION_STYLES)[number];
export const STYLE_WORDS: Record<CollectionStyle, string> = { theme: "theme", collection: "collection" };

/** essential: the short route. optional: the rest of the full one. extra: beside it, never counted. */
export const COLLECTION_TAGS = ["essential", "optional", "extra"] as const;
export type CollectionTag = (typeof COLLECTION_TAGS)[number];
export const TAG_LABELS: Record<CollectionTag, string> = { essential: "Essential", optional: "Optional", extra: "Extra" };

export const ROUTES = ["full", "short"] as const;
export type Route = (typeof ROUTES)[number];

export const NAME_MAX = 60;
export const LINE_MAX = 160;
export const SECTION_MAX = 60;
export const NOTE_MAX = 300;
export const ITEMS_MAX = 150;

// Genres ------------------------------------------------------------------------------------------

export const GENRES = ["Action", "Adventure", "Animation", "Anime", "Comedy", "Crime", "Documentary", "Drama", "Family", "Fantasy", "History", "Horror", "Music", "Mystery", "Romance", "Science fiction", "Thriller", "War", "Western"] as const;
export type Genre = (typeof GENRES)[number];

/** TMDB's names for films and for shows, where they aren't the same as ours. */
const TMDB_NAMES: Partial<Record<Genre, string[]>> = {
  Action: ["Action", "Action & Adventure"],
  Adventure: ["Adventure", "Action & Adventure"],
  Family: ["Family", "Kids"],
  Fantasy: ["Fantasy", "Sci-Fi & Fantasy"],
  "Science fiction": ["Science Fiction", "Sci-Fi & Fantasy"],
  War: ["War", "War & Politics"],
};
/** Other words a theme might be called by. */
const ALSO: Partial<Record<Genre, string[]>> = {
  Animation: ["animated", "cartoon", "cartoons"],
  Comedy: ["comedies", "funny"],
  Documentary: ["documentaries", "docs"],
  Drama: ["dramas"],
  Family: ["kids"],
  History: ["historical"],
  Horror: ["scary"],
  Mystery: ["mysteries"],
  Romance: ["romantic", "romcom"],
  "Science fiction": ["scifi", "sci fi"],
  Thriller: ["thrillers"],
  Western: ["westerns"],
};

/** Anime is animation made in Japanese: TMDB has no genre for it. */
export function hasGenre({ genres, language }: { genres: readonly string[]; language: string | null }, genre: Genre): boolean {
  if (genre === "Anime") return genres.includes("Animation") && language === "ja";
  return (TMDB_NAMES[genre] ?? [genre]).some((name) => genres.includes(name));
}

/** The genre a theme's name sounds like, or null: "Horror nights" is Horror, "Comfort" is none. */
export function genreFor(name: string): Genre | null {
  const words = ` ${plainTitle(name)} `;
  return GENRES.find((genre) => [genre.toLowerCase(), ...(ALSO[genre] ?? [])].some((word) => words.includes(` ${word} `))) ?? null;
}

// Going through a collection ----------------------------------------------------------------------

/** One title in a collection, in its order. */
export type Entry = { id: number; kind: MediaKind; title: string; status: MediaStatus; year: number | null; minutes: number | null; releasedOn: string | null; section: string; tag: CollectionTag; note: string };
type Counted = Pick<Entry, "status" | "tag">;

/** Whether a title counts on a route. Extras never do. */
export const onRoute = ({ tag }: Pick<Entry, "tag">, route: Route): boolean => tag === "essential" || (tag === "optional" && route === "full");

/** There's a choice only when there's something to leave out. */
export const hasRoutes = (items: readonly Pick<Entry, "tag">[]): boolean => items.some(({ tag }) => tag === "essential") && items.some(({ tag }) => tag === "optional");

/** Out already. Without a date its year has to do. */
export const isOut = ({ releasedOn, year }: Pick<Entry, "releasedOn" | "year">, today: string): boolean => (releasedOn ? releasedOn <= today : year === null || year <= Number(today.slice(0, 4)));

type Placed = Counted & Pick<Entry, "releasedOn" | "year">;
/** What to watch next: what's under way, or the first one still to see that is out. `before`: the extras that belong ahead of it. */
export function watchNext<T extends Placed>(items: readonly T[], route: Route, today: string): { item: T; before: T[] } | null {
  const open = items.filter((item) => onRoute(item, route) && item.status !== "done" && isOut(item, today));
  const item = open.find(({ status }) => status === "in_progress") ?? open.at(0);
  if (!item) return null;
  const at = items.indexOf(item);
  const last = items.slice(0, at).findLastIndex((one) => onRoute(one, route));
  return { item, before: items.slice(last + 1, at).filter((one) => one.tag === "extra" && one.status !== "done" && isOut(one, today)) };
}

export type RouteProgress = { done: number; total: number; /** What is still to see. */ minutesLeft: number; /** Some of it has no time, so it's more than that. */ atLeast: boolean };

export function routeProgress(items: readonly (Counted & Pick<Entry, "minutes">)[], route: Route): RouteProgress {
  const counted = items.filter((item) => onRoute(item, route));
  const left = counted.filter(({ status }) => status !== "done");
  return {
    done: counted.length - left.length,
    total: counted.length,
    minutesLeft: left.reduce((sum, { minutes }) => sum + (minutes ?? 0), 0),
    atLeast: left.some(({ minutes }) => minutes === null),
  };
}

/** "78 h left", "At least 78 h left", or null when nothing is known or nothing is left. */
export function leftText({ minutesLeft, atLeast }: RouteProgress): string | null {
  if (minutesLeft === 0) return null;
  const left = minutesLeft < 60 ? `${minutesLeft} min` : `${Math.round(minutesLeft / 60)} h`;
  return atLeast ? `At least ${left} left` : `${left} left`;
}

/** The shelf a collection stands on: done once everything that counts is. */
export function standingOf(items: readonly Counted[]): MediaStatus {
  const counted = items.filter((item) => onRoute(item, "full"));
  if (counted.length > 0 && counted.every(({ status }) => status === "done")) return "done";
  return items.some(({ status }) => status !== "backlog") ? "in_progress" : "backlog";
}

/** "Out 17 Dec", or "Out in 2027" when only its year is known. */
export function outText({ releasedOn, year }: Pick<Entry, "releasedOn" | "year">, today: string): string {
  if (!releasedOn) return `Out in ${year}`;
  return `Out ${releasedOn.slice(0, 4) === today.slice(0, 4) ? dayMonth(releasedOn) : fullDate(releasedOn)}`;
}

/** The titles whose posters make its card: the next one in front, then what comes after it, then whatever else there is. */
export function cardFronts<T extends Placed>(items: readonly T[], route: Route, today: string, most = 3): T[] {
  const next = watchNext(items, route, today)?.item;
  if (!next) return items.filter((item) => onRoute(item, route)).slice(-most).reverse();
  const at = items.indexOf(next);
  const after = items.slice(at + 1).filter((item) => onRoute(item, route) && item.status !== "done");
  const rest = items.filter((item) => item !== next && !after.includes(item)).reverse();
  return [next, ...after, ...rest].slice(0, most);
}

/** For "Pick one for me". */
export function anyOf<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

/** Neighbours under the same heading, in order. */
export function bySection<T extends Pick<Entry, "section">>(items: readonly T[]): { section: string; items: T[] }[] {
  const groups: { section: string; items: T[] }[] = [];
  for (const item of items) {
    const last = groups.at(-1);
    if (last?.section === item.section) last.items.push(item);
    else groups.push({ section: item.section, items: [item] });
  }
  return groups;
}

/** Puts one title at another place, counted from 0. It takes the heading of what stood there, so a section stays in one piece. */
export function moveEntry<T extends Pick<Entry, "id" | "section">>(items: readonly T[], id: number, to: number): T[] {
  const from = items.findIndex((item) => item.id === id);
  if (from === -1) return [...items];
  const place = Math.max(0, Math.min(items.length - 1, to));
  if (place === from) return [...items];
  const moved = { ...items[from], section: items[place].section };
  const rest = items.filter((item) => item.id !== id);
  return [...rest.slice(0, place), moved, ...rest.slice(place)];
}

/** Which title was dragged, and where it went: the one whose leaving makes both orders the same. */
export function draggedTo(before: readonly number[], after: readonly number[]): { id: number; to: number } | null {
  const first = before.findIndex((id, i) => id !== after[i]);
  if (first === -1) return null;
  // Everything after it moved up one when it went down the list. Otherwise it came up from below.
  const id = after[first] === before[first + 1] ? before[first] : after[first];
  return { id, to: after.indexOf(id) };
}

/** The titles he has that a new collection probably wants: its name is in theirs, or they start with the same word. */
export function looksLike<T extends { title: string }>(name: string, items: readonly T[]): T[] {
  const wanted = plainTitle(name);
  if (wanted.length < 3) return [];
  const [first] = wanted.split(" ");
  return items.filter(({ title }) => {
    const plain = plainTitle(title);
    return ` ${plain} `.includes(` ${wanted} `) || (first.length > 2 && plain.split(" ")[0] === first);
  });
}
