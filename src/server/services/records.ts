// Any record, whatever table it's in, as a line with a link: what the links between records (§12) are drawn with.
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { AnySQLiteColumn } from "drizzle-orm/sqlite-core";
import { getDb } from "@/db/client";
import { brainItems, goals, habits, lists, mediaItems, people, reviews, tasks, tradePlans, trades } from "@/db/schema";
import { BRAIN_WORDS, brainHref, recordKey, type BrainKind, type RecordRef, type RecordType } from "@/lib/brain";
import type { ClaudeModule } from "@/lib/claude-access";
import { dayMonth, monthName } from "@/lib/dates";
import { MEDIA_KIND_NAMES, mediaHref, type MediaKind } from "@/lib/media";
import { personHref } from "@/lib/people";
import { quarterName, reviewHref, type ReviewKind } from "@/lib/reviews";
import { periodName } from "@/lib/goals";
import { tradeName } from "@/lib/trading";
import { currentDay } from "./settings";
import { tradingDay } from "./trading-shared";

export type RecordView = RecordRef & {
  title: string;
  /** What it is, and a word more where that helps. */
  detail: string;
  href: string;
  /** Which icon it has. */
  icon: Exclude<RecordType, "brain" | "media"> | BrainKind | MediaKind;
};

/** The module whose switch decides whether Claude may see a record. */
export const RECORD_MODULES: Record<RecordType, ClaudeModule | null> = { brain: "brain", task: "tasks", habit: "habits", goal: "goals", trade: "trading", plan: "trading", review: null, person: "people", media: "brain" };

/** Which records of a type to read: those with these ids, or the latest whose words contain the text. */
type Wanted = { ids: number[] } | { text: string; limit: number };
/** icon: only where a type has several. */
type Row = Omit<RecordView, "type" | "icon"> & Partial<Pick<RecordView, "icon">>;
type Reader = (wanted: Wanted) => Row[];

const which = (wanted: Wanted, id: AnySQLiteColumn, ...words: AnySQLiteColumn[]) =>
  "ids" in wanted ? inArray(id, wanted.ids) : or(...words.map((column) => sql`instr(lower(${column}), lower(${wanted.text})) > 0`));
const most = (wanted: Wanted) => ("ids" in wanted ? -1 : wanted.limit);

function reviewTitle(kind: ReviewKind, period: string): string {
  if (kind === "quarter") return `Review for ${quarterName(period)}`;
  return kind === "month" ? `Review of ${monthName(period, currentDay())}` : `Review of the week from ${dayMonth(period)}`;
}

const REVIEW_DETAIL: Record<ReviewKind, string> = { week: "Weekly review", month: "Monthly review", quarter: "Quarterly review" };

const READERS: Record<RecordType, Reader> = {
  brain: (wanted) =>
    getDb()
      .select({ id: brainItems.id, kind: brainItems.kind, text: brainItems.text })
      .from(brainItems)
      .where(and(which(wanted, brainItems.id, brainItems.text), isNull(brainItems.deletedAt), eq(brainItems.draft, false)))
      .orderBy(desc(brainItems.id))
      .limit(most(wanted))
      .all()
      .map(({ id, kind, text }) => ({ id, icon: kind, title: text, detail: BRAIN_WORDS[kind].one, href: brainHref({ id, kind }) })),
  task: (wanted) =>
    getDb()
      .select({ id: tasks.id, title: tasks.title, listId: tasks.listId, list: lists.name, completedAt: tasks.completedAt })
      .from(tasks)
      .innerJoin(lists, eq(lists.id, tasks.listId))
      .where(and(which(wanted, tasks.id, tasks.title), isNull(tasks.deletedAt), "ids" in wanted ? undefined : isNull(tasks.completedAt)))
      .orderBy(desc(tasks.id))
      .limit(most(wanted))
      .all()
      .map(({ id, title, listId, list, completedAt }) => ({ id, title, detail: `Task · ${completedAt ? "done" : list}`, href: `/tasks/${listId}?task=${id}` })),
  habit: (wanted) =>
    getDb()
      .select({ id: habits.id, name: habits.name })
      .from(habits)
      .where(and(which(wanted, habits.id, habits.name), "ids" in wanted ? undefined : isNull(habits.archivedAt)))
      .orderBy(desc(habits.id))
      .limit(most(wanted))
      .all()
      .map(({ id, name }) => ({ id, title: name, detail: "Habit", href: `/habits/${id}` })),
  goal: (wanted) =>
    getDb()
      .select({ id: goals.id, name: goals.name, period: goals.period })
      .from(goals)
      .where(and(which(wanted, goals.id, goals.name), isNull(goals.deletedAt)))
      .orderBy(desc(goals.period), desc(goals.id))
      .limit(most(wanted))
      .all()
      .map(({ id, name, period }) => ({ id, title: name, detail: `Goal · ${periodName(period, currentDay())}`, href: `/grow/goals/${id}` })),
  trade: (wanted) =>
    getDb()
      .select({ id: trades.id, instrument: trades.instrument, direction: trades.direction, source: trades.source, entryAt: trades.entryAt })
      .from(trades)
      .where(and(which(wanted, trades.id, trades.instrument, trades.lesson), isNull(trades.deletedAt)))
      .orderBy(desc(trades.entryAt), desc(trades.id))
      .limit(most(wanted))
      .all()
      .map(({ id, entryAt, ...trade }) => ({ id, title: `${tradeName(trade, "Trade")}, ${dayMonth(tradingDay(entryAt))}`, detail: "Trade", href: `/track/trading/${id}` })),
  plan: (wanted) =>
    getDb()
      .select({ id: tradePlans.id, instrument: tradePlans.instrument, direction: tradePlans.direction, source: tradePlans.source, day: tradePlans.day })
      .from(tradePlans)
      .where(and(which(wanted, tradePlans.id, tradePlans.instrument), isNull(tradePlans.deletedAt)))
      .orderBy(desc(tradePlans.day), desc(tradePlans.id))
      .limit(most(wanted))
      .all()
      .map(({ id, day, ...plan }) => ({ id, title: `${tradeName(plan, "Planned trade")}, ${dayMonth(day)}`, detail: "Planned trade", href: `/track/trading/plan/${id}` })),
  review: (wanted) => {
    const rows = getDb().select({ id: reviews.id, kind: reviews.kind, period: reviews.period }).from(reviews).where("ids" in wanted ? inArray(reviews.id, wanted.ids) : undefined).orderBy(desc(reviews.period)).all();
    const all = rows.map(({ id, kind, period }) => ({ id, title: reviewTitle(kind, period), detail: REVIEW_DETAIL[kind], href: reviewHref(kind, period) }));
    return "ids" in wanted ? all : all.filter(({ title }) => title.toLowerCase().includes(wanted.text.toLowerCase())).slice(0, wanted.limit);
  },
  person: (wanted) =>
    getDb()
      .select({ id: people.id, name: people.name })
      .from(people)
      .where(and(which(wanted, people.id, people.name, people.description), isNull(people.deletedAt)))
      .orderBy(people.name)
      .limit(most(wanted))
      .all()
      .map(({ id, name }) => ({ id, title: name, detail: "Person", href: personHref(id) })),
  media: (wanted) =>
    getDb()
      .select({ id: mediaItems.id, kind: mediaItems.kind, title: mediaItems.title })
      .from(mediaItems)
      .where(and(which(wanted, mediaItems.id, mediaItems.title, mediaItems.creator), isNull(mediaItems.deletedAt)))
      .orderBy(desc(mediaItems.id))
      .limit(most(wanted))
      .all()
      .map(({ id, kind, title }) => ({ id, icon: kind, title, detail: MEDIA_KIND_NAMES[kind], href: mediaHref({ id, kind }) })),
};

const toView = (type: RecordType, row: Row): RecordView => ({ icon: type as Exclude<RecordType, "brain" | "media">, ...row, type });

/** The records these point at, by recordKey. One that is gone isn't there. */
export function recordViews(refs: RecordRef[]): Map<string, RecordView> {
  const found = new Map<string, RecordView>();
  for (const type of new Set(refs.map((ref) => ref.type))) {
    const ids = [...new Set(refs.filter((ref) => ref.type === type).map(({ id }) => id))];
    for (const row of READERS[type]({ ids })) found.set(recordKey({ type, id: row.id }), toView(type, row));
  }
  return found;
}

export const recordView = (ref: RecordRef): RecordView | null => recordViews([ref]).get(recordKey(ref)) ?? null;

/** Records of some types with this text in their name, the latest first. Without a text, simply the latest. */
export function recordsLike(types: readonly RecordType[], text: string, limit: number): RecordView[] {
  return types.flatMap((type) => READERS[type]({ text, limit }).map((row) => toView(type, row)));
}
