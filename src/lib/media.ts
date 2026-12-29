// What Egor watches, reads and plays (Brain).

export const MEDIA_KINDS = ["film", "show", "book", "game"] as const;
export const MEDIA_STATUSES = ["backlog", "in_progress", "done"] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];
/** Who said how long a title takes. */
export const MINUTES_FROM = ["tmdb", "claude", "owner"] as const;
/**
 * How far looking a title up has come. waiting: in the queue. unsure: several could be it, or none quite is, so he's asked.
 * missing: nobody knows it. done: looked up, or he said not to.
 */
export const DETAIL_STATES = ["waiting", "done", "unsure", "missing"] as const;
/** A title's scene: to be drawn, drawn and not looked at yet, kept, or only the colours. */
export const SCENE_STATES = ["waiting", "drawn", "kept", "none"] as const;
/** The same as its page's menu needs it. queued: Claude draws it next. none: he can ask for one. */
export type Background = "drawn" | "kept" | "queued" | "none";
/** How many Claude draws before Egor has a look. */
export const SCENE_BATCH = 6;
export const SCENE_NOTE_MAX = 300;
export type DetailState = (typeof DETAIL_STATES)[number];
/** What was filled in from TMDB, so it can be asked for again in time and never passes for something typed. */
export const TMDB_FIELDS = ["creator", "year", "minutes", "cover"] as const;
export type TmdbField = (typeof TMDB_FIELDS)[number];
export type MediaStatus = (typeof MEDIA_STATUSES)[number];

type Words = {
  one: string;
  many: string;
  /** Who or what is named beside the title. */
  creator: string;
  status: Record<MediaStatus, string>;
  start: string;
};

/** How each kind is spoken about. */
export const MEDIA_WORDS: Record<MediaKind, Words> = {
  film: { one: "film", many: "Films", creator: "Director", status: { backlog: "To watch", in_progress: "Watching", done: "Watched" }, start: "Start watching" },
  show: { one: "show", many: "Shows", creator: "Channel or service", status: { backlog: "To watch", in_progress: "Watching", done: "Watched" }, start: "Start watching" },
  book: { one: "book", many: "Books", creator: "Author", status: { backlog: "To read", in_progress: "Reading", done: "Read" }, start: "Start reading" },
  game: { one: "game", many: "Games", creator: "Studio", status: { backlog: "To play", in_progress: "Playing", done: "Played" }, start: "Start playing" },
};
/** A kind by itself, as a tag or a choice. */
export const MEDIA_KIND_NAMES: Record<MediaKind, string> = { film: "Film", show: "Show", book: "Book", game: "Game" };
/** What Media is split into. Films and shows are one tab, with either of them a filter inside it. */
export const MEDIA_TABS = ["watch", "book", "game"] as const;
export type MediaTab = (typeof MEDIA_TABS)[number];
export const TAB_NAMES: Record<MediaTab, string> = { watch: "Watch", book: "Books", game: "Games" };
export const tabOf = (kind: MediaKind): MediaTab => (kind === "film" || kind === "show" ? "watch" : kind);
/** For all kinds together. */
export const MEDIA_STATUS_LABELS: Record<MediaStatus, string> = { backlog: "Backlog", in_progress: "In progress", done: "Done" };

/** A book's page has its reading log, so it has an address of its own. */
export const mediaHref = ({ id, kind }: { id: number; kind: MediaKind }) => (kind === "book" ? `/brain/books/${id}` : `/brain/media/${id}`);

/** The same, opened from a collection: its page says why it's in it, and leads back there. */
export const placedHref = (item: { id: number; kind: MediaKind }, collectionId: number) => `${mediaHref(item)}?in=${collectionId}`;
export const collectionHref = (collectionId: number) => `/brain/collections/${collectionId}`;

/** The public page a title's details came from. */
export function mediaSource(externalId: string | null): { name: string; href: string } | null {
  const [, type, tmdb] = externalId?.match(/^tmdb:(movie|tv):(\d+)$/) ?? [];
  if (tmdb) return { name: "TMDB", href: `https://www.themoviedb.org/${type}/${tmdb}` };
  const [, source, key] = externalId?.match(/^(tvmaze|wikipedia):(\d+)$/) ?? [];
  if (source === "tvmaze") return { name: "TVmaze", href: `https://www.tvmaze.com/shows/${key}` };
  if (source === "wikipedia") return { name: "Wikipedia", href: `https://en.wikipedia.org/?curid=${key}` };
  return externalId ? { name: "Open Library", href: `https://openlibrary.org${externalId}` } : null;
}

/** "2 h 6 min", "45 min". */
export function timeText(minutes: number): string {
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  return hours === 0 ? `${rest} min` : rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** A title without its accents, punctuation, "the" in front and "&", so two ways to write it are the same. */
export function plainTitle(title: string): string {
  const words = title
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/&/g, " and ")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  return (words.length > 1 && words[0] === "the" ? words.slice(1) : words).join(" ");
}

/** "Loki, season 1" is the first season of Loki. */
export function seasonOf(title: string): { show: string; season: number } | null {
  const [, show, season] = title.match(/^(.+?)[\s,:(–-]+(?:season|series|s)\s?(\d{1,2})\)?$/i) ?? [];
  return show ? { show, season: Number(season) } : null;
}

export const RATINGS = [1, 2, 3, 4, 5] as const;
/** What pressing a star gives: the whole star first, half of it the second time, and nothing the third. */
export function pressStar(value: number | null, star: number): number | null {
  return value === star ? star - 0.5 : value === star - 0.5 ? null : star;
}
/** How much of a star is filled: 0, 0.5 or 1. */
export const starFill = (value: number | null, star: number): number => Math.max(0, Math.min(1, (value ?? 0) - star + 1));
export const SUMMARY_MAX = 5000;
export const POSITION_MAX = 60;
export const TAKE_MAX = 200;
/** A ticked day without a summary is offered this many days, then let go. */
export const WAITING_DAYS = 7;

export type BookRef = { id: number; title: string; status: MediaStatus };

/** What the app asks once a habit or task linked to a book is done. */
export type ReadingPrompt = {
  book: { id: number; title: string };
  /** The day it counts for. */
  date: string;
  /** The habit or task that was ticked. */
  from: string;
  habitId: number | null;
  taskId: number | null;
  /** What was written for that tick before, to change rather than write twice. */
  entry: { summary: string; position: string } | null;
};

/** One way to say how many days: "1 day", "12 days". */
export function dayCount(days: number): string {
  return `${days} ${days === 1 ? "day" : "days"}`;
}

/** The part of a text around the first match, for a search result. */
export function excerpt(text: string, query: string, around = 40): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const at = flat.toLowerCase().indexOf(query.trim().toLowerCase());
  const from = at <= around ? 0 : flat.indexOf(" ", at - around) + 1;
  const to = Math.min(flat.length, Math.max(at, 0) + query.trim().length + around * 2);
  return `${from > 0 ? "…" : ""}${flat.slice(from, to)}${to < flat.length ? "…" : ""}`;
}
