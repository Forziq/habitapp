// Brain (§12): ideas, lessons and memories, what they can be linked to, and when a lesson comes round again.
import { addDays } from "./day";

export const BRAIN_KINDS = ["idea", "lesson", "memory"] as const;
export type BrainKind = (typeof BRAIN_KINDS)[number];

/** How the Ideas shelf can be sorted. */
export const IDEA_SORTS = ["newest", "oldest", "az", "category"] as const;
export type IdeaSort = (typeof IDEA_SORTS)[number];
export const IDEA_SORT_LABELS: Record<IdeaSort, string> = { newest: "Newest first", oldest: "Oldest first", az: "A to Z", category: "By category" };

/** The sentence itself. Anything longer goes in the note under it. */
export const BRAIN_TEXT_MAX = 300;
export const BRAIN_NOTE_MAX = 5000;
export const LINK_REASON_MAX = 200;

/** Each kind has a shelf, which is also its place in the address. */
export const BRAIN_WORDS: Record<BrainKind, { one: string; many: string; shelf: string; add: string; ask: string }> = {
  idea: { one: "Idea", many: "Ideas", shelf: "ideas", add: "Add an idea", ask: "What’s the idea?" },
  lesson: { one: "Lesson", many: "Lessons", shelf: "lessons", add: "Add a lesson", ask: "What did you learn?" },
  memory: { one: "Memory", many: "Memories", shelf: "memories", add: "Add a memory", ask: "What do you want to remember?" },
};

export const kindOfShelf = (shelf: string): BrainKind | undefined => BRAIN_KINDS.find((kind) => BRAIN_WORDS[kind].shelf === shelf);
export const brainHref = ({ id, kind }: { id: number; kind: BrainKind }) => `/brain/${BRAIN_WORDS[kind].shelf}/${id}`;

/** Where one can come from. stall: one "I'm stuck" on a task. */
export const BRAIN_SOURCES = ["trade", "plan", "review", "stall", "task", "capture"] as const;
export type BrainSource = { type: (typeof BRAIN_SOURCES)[number]; id: number };
/** What Claude can draft a lesson from. */
export const DRAFT_SOURCES = ["trade", "plan", "review"] as const satisfies readonly BrainSource["type"][];
export type DraftSource = { type: (typeof DRAFT_SOURCES)[number]; id: number };

/** Everything that can be linked to anything else. plan: a planned trade. media: a film, show, book or game. */
export const RECORD_TYPES = ["brain", "task", "habit", "goal", "trade", "plan", "review", "person", "media"] as const;
export type RecordType = (typeof RECORD_TYPES)[number];
export type RecordRef = { type: RecordType; id: number };
export const recordKey = ({ type, id }: RecordRef) => `${type}:${id}`;

/** Who wrote something Egor didn't: Claude, or the name of the OpenRouter model. */
export type Writer = string;
export const CLAUDE: Writer = "claude";
export const addedBy = (writer: Writer) => `Added by ${writer === CLAUDE ? "Claude" : "OpenRouter"}`;

/** What Claude made of an idea. Its tasks are only suggestions until Egor adds one. */
export type SuggestedTask = { title: string; state: "suggested" | "added" | "dropped"; taskId: number | null };
export type Expansion = { steps: string[]; tasks: SuggestedTask[]; by: Writer; at: string };

/** A captured note as a sentence and what goes under it: its first line, unless that is too long to be one. */
export function splitNote(note: string): { text: string; note: string } {
  const text = note.trim();
  const end = text.indexOf("\n");
  const first = (end === -1 ? text : text.slice(0, end)).trim();
  if (first.length > BRAIN_TEXT_MAX) return { text: `${first.slice(0, BRAIN_TEXT_MAX - 1).trimEnd()}…`, note: text };
  return { text: first, note: end === -1 ? "" : text.slice(end + 1).trim() };
}

/** Days until a lesson can come round again: longer each time Egor says it's still true. */
const GAPS = [3, 7, 14, 30, 60];
export type Shown = { lastShownOn: string | null; stillTrueCount: number };

export function comesBackOn({ lastShownOn, stillTrueCount }: Shown): string | null {
  return lastShownOn && addDays(lastShownOn, GAPS[Math.min(stillTrueCount, GAPS.length - 1)]);
}

/** Today's lesson: the one that waited longest of those whose time has come. One that was never shown goes first. */
export function lessonToShow<L extends Shown & { id: number }>(lessons: L[], today: string): L | null {
  const shownToday = lessons.find((lesson) => lesson.lastShownOn === today);
  if (shownToday) return shownToday;
  const due = lessons.filter((lesson) => (comesBackOn(lesson) ?? today) <= today);
  return due.sort((a, b) => (a.lastShownOn ?? "").localeCompare(b.lastShownOn ?? "") || a.id - b.id)[0] ?? null;
}
