// What Egor reads (Brain). Films, shows and games join with the rest of the Media phase.

export const MEDIA_KINDS = ["film", "show", "book", "game"] as const;
export const MEDIA_STATUSES = ["backlog", "in_progress", "done"] as const;
export type MediaStatus = (typeof MEDIA_STATUSES)[number];

/** As a book's status reads. */
export const BOOK_STATUS_LABELS: Record<MediaStatus, string> = { backlog: "To read", in_progress: "Reading", done: "Read" };

export const RATINGS = [1, 2, 3, 4, 5] as const;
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
