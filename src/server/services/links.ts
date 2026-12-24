// Links between any two records (§12). Egor makes them himself; Claude only suggests them, unless he asks it to link two.
import { and, asc, eq, inArray, isNull, or } from "drizzle-orm";
import { getDb } from "@/db/client";
import { brainItems, recordLinks, stuckLogs, type RecordLink } from "@/db/schema";
import { recordKey, RECORD_TYPES, type BrainSource, type RecordRef, type RecordType, type Writer } from "@/lib/brain";
import { findItems } from "./brain-index";
import { invalid, notFound } from "./errors";
import { findPeople } from "./people-index";
import { recordsLike, recordView, recordViews, type RecordView } from "./records";

export type LinkView = {
  /** null: one came from the other, which isn't a link to take away. */
  id: number | null;
  record: RecordView;
  /** Waiting for Egor to keep it or not. */
  suggested: boolean;
  /** Why, when it was suggested. */
  reason: string | null;
  writtenBy: Writer | null;
};

/** A pair is always kept the same way round, so it's there once. */
function pair(one: RecordRef, other: RecordRef): [RecordRef, RecordRef] {
  const order = RECORD_TYPES.indexOf(one.type) - RECORD_TYPES.indexOf(other.type) || one.id - other.id;
  return order <= 0 ? [one, other] : [other, one];
}

const same = (a: RecordRef, b: RecordRef) => recordKey(a) === recordKey(b);

function rowsOf({ type, id }: RecordRef): (RecordLink & { other: RecordRef })[] {
  return getDb()
    .select()
    .from(recordLinks)
    .where(or(and(eq(recordLinks.aType, type), eq(recordLinks.aId, id)), and(eq(recordLinks.bType, type), eq(recordLinks.bId, id))))
    .orderBy(asc(recordLinks.id))
    .all()
    .map((row) => ({ ...row, other: row.aType === type && row.aId === id ? { type: row.bType, id: row.bId } : { type: row.aType, id: row.aId } }));
}

/** The record a source is on: a stall is on its task, and a captured note has no page. */
export function sourceRecord(source: BrainSource | null): RecordRef | null {
  if (!source || source.type === "capture") return null;
  if (source.type !== "stall") return { type: source.type, id: source.id };
  const taskId = getDb().select({ taskId: stuckLogs.taskId }).from(stuckLogs).where(eq(stuckLogs.id, source.id)).get()?.taskId;
  return taskId ? { type: "task", id: taskId } : null;
}

/** What Brain has that came from this record. */
function takenFrom({ type, id }: RecordRef): RecordRef[] {
  if (type !== "trade" && type !== "plan" && type !== "review" && type !== "task") return [];
  const db = getDb();
  const own = and(eq(brainItems.sourceType, type), eq(brainItems.sourceId, id));
  const stalls = type === "task" ? db.select({ id: stuckLogs.id }).from(stuckLogs).where(eq(stuckLogs.taskId, id)).all().map((row) => row.id) : [];
  return db
    .select({ id: brainItems.id })
    .from(brainItems)
    .where(and(or(own, and(eq(brainItems.sourceType, "stall"), inArray(brainItems.sourceId, stalls))), eq(brainItems.draft, false), isNull(brainItems.deletedAt)))
    .orderBy(asc(brainItems.id))
    .all()
    .map((row) => ({ type: "brain" as const, id: row.id }));
}

function originsOf(ref: RecordRef): RecordRef[] {
  if (ref.type !== "brain") return takenFrom(ref);
  const item = getDb().select({ type: brainItems.sourceType, id: brainItems.sourceId }).from(brainItems).where(eq(brainItems.id, ref.id)).get();
  const from = sourceRecord(item?.type && item.id !== null ? { type: item.type, id: item.id } : null);
  return from ? [from] : [];
}

/** Everything that belongs with a record: what it came from or led to first, then links, then suggestions. */
export function linksOf(ref: RecordRef): LinkView[] {
  const origins = originsOf(ref);
  const rows = rowsOf(ref).filter((row) => row.status !== "removed" && !origins.some((origin) => same(origin, row.other)));
  const views = recordViews([...origins, ...rows.map((row) => row.other)]);
  const seen = <T,>(record: RecordRef, link: (view: RecordView) => T): T[] => {
    const view = views.get(recordKey(record));
    return view ? [link(view)] : [];
  };
  return [
    ...origins.flatMap((origin) => seen(origin, (record) => ({ id: null, record, suggested: false, reason: null, writtenBy: null }))),
    ...rows
      .sort((a, b) => Number(a.status === "suggested") - Number(b.status === "suggested") || a.id - b.id)
      .flatMap((row) => seen(row.other, (record) => ({ id: row.id, record, suggested: row.status === "suggested", reason: row.reason, writtenBy: row.writtenBy }))),
  ];
}

function requireTwo(one: RecordRef, other: RecordRef): void {
  if (same(one, other)) throw invalid("That's the same thing twice.");
  for (const ref of [one, other]) if (!recordView(ref)) throw notFound(`Unknown ${ref.type}: ${ref.id}.`);
}

/** Links two records. One that was suggested or taken away before is simply kept now. */
export function linkRecords(one: RecordRef, other: RecordRef, writtenBy: Writer | null = null): LinkView {
  requireTwo(one, other);
  const [a, b] = pair(one, other);
  const row = getDb()
    .insert(recordLinks)
    .values({ aType: a.type, aId: a.id, bType: b.type, bId: b.id, status: "kept", writtenBy })
    .onConflictDoUpdate({ target: [recordLinks.aType, recordLinks.aId, recordLinks.bType, recordLinks.bId], set: { status: "kept" } })
    .returning()
    .get();
  return { id: row.id, record: recordView(other)!, suggested: false, reason: row.reason, writtenBy: row.writtenBy };
}

/** Suggests links from one record. What is linked already, was taken away before or is gone is passed over. Returns how many are new. */
export function suggestLinks(from: RecordRef, links: (RecordRef & { reason: string })[], writtenBy: Writer): number {
  const known = new Set([recordKey(from), ...originsOf(from).map(recordKey), ...rowsOf(from).map((row) => recordKey(row.other))]);
  const views = recordViews(links);
  const fresh = links.filter((link, index) => !known.has(recordKey(link)) && views.has(recordKey(link)) && links.findIndex((other) => same(other, link)) === index);
  for (const link of fresh) {
    const [a, b] = pair(from, link);
    getDb().insert(recordLinks).values({ aType: a.type, aId: a.id, bType: b.type, bId: b.id, status: "suggested", reason: link.reason, writtenBy }).run();
  }
  return fresh.length;
}

export type LinkStatus = RecordLink["status"];

/** Keeps a suggested link, takes one away, or puts it back as it was. */
export function setLink(linkId: number, status: LinkStatus): void {
  const { changes } = getDb().update(recordLinks).set({ status }).where(eq(recordLinks.id, linkId)).run();
  if (changes === 0) throw notFound("Unknown link.");
}

/** How many suggested links wait on each of these records. One between two of them waits on both pages. */
export function suggestionsOn(type: RecordType, ids: number[]): Map<number, number> {
  const waiting = getDb().select().from(recordLinks).where(eq(recordLinks.status, "suggested")).all();
  const live = recordViews(waiting.flatMap((row) => [{ type: row.aType, id: row.aId }, { type: row.bType, id: row.bId }]));
  const counts = new Map<number, number>();
  for (const { aType, aId, bType, bId } of waiting) {
    if (!live.has(recordKey({ type: aType, id: aId })) || !live.has(recordKey({ type: bType, id: bId }))) continue;
    if (aType === type && ids.includes(aId)) counts.set(aId, (counts.get(aId) ?? 0) + 1);
    if (bType === type && ids.includes(bId)) counts.set(bId, (counts.get(bId) ?? 0) + 1);
  }
  return counts;
}

const PER_TYPE = 5;
const BY_NAME = ["task", "goal", "habit", "trade", "plan", "review", "media"] as const satisfies readonly RecordType[];

/** What a record can be linked to: Brain and people by any word about them, the rest by name. Without a question, the latest of Brain. */
export function linkable(from: RecordRef, query: string): RecordView[] {
  const text = query.trim();
  if (text === "") return recordsLike(["brain"], "", PER_TYPE + 1).filter((record) => !same(record, from)).slice(0, PER_TYPE);
  const found: RecordRef[] = [
    ...findItems([text], PER_TYPE + 1).map(({ id }) => ({ type: "brain" as const, id })),
    ...findPeople([text], PER_TYPE).map(({ id }) => ({ type: "person" as const, id })),
  ];
  const views = recordViews(found);
  return [...found.flatMap((ref) => views.get(recordKey(ref)) ?? []), ...recordsLike(BY_NAME, text, PER_TYPE)].filter((record) => !same(record, from));
}
