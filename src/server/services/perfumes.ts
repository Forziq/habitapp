// Egor's perfumes (Brain → Media): what is on his shelves, what he makes of each, and Essence Vault's versions of them.
import { and, asc, eq, inArray, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { perfumeChanges, perfumeNotes, perfumes, type Perfume } from "@/db/schema";
import { TAKE_MAX } from "@/lib/media";
import { FACTS, FEELS, isKin, isVault, nameKey, perfumeTitle, PHASES, SHELVES, WEARS, type Fact, type FactBy, type NotesByPhase, type Phase, type Said, type Shelf, type VaultFound } from "@/lib/perfumes";
import { dismissOpenJobs, stoppedJobs, targetsWithOpenJob, type StoppedReview } from "./ai-queue-rows";
import { conflict, invalid, notFound, parseInput } from "./errors";
import { defined, stars } from "./validation";

const MAX_NOTES = 25;
const oneLine = (max: number) => z.string().max(max * 2).transform((text) => text.replace(/\s+/g, " ").trim()).refine((text) => text.length <= max, `Keep it to ${max} characters.`);
const noteName = oneLine(60).refine((name) => name !== "", "A note needs a name.");
const noteList = z.array(noteName).max(MAX_NOTES);

/** What is known about it. No defaults, so a partial update never resets a field that was left out. */
export const perfumeFacts = z.object({
  name: oneLine(120).refine((name) => name !== "", "Give it a name.").describe("Without the house, the strength, the word Intense or Essence Vault's number: those have fields of their own."),
  house: oneLine(80).describe("Who makes it."),
  strength: oneLine(40).describe("As on the bottle: Eau de toilette, Eau de parfum, Parfum, Extrait de parfum."),
  year: z.number().int().min(1700).max(2200).nullable().describe("The year it came out."),
  perfumer: oneLine(120),
  family: oneLine(60).describe("Its scent family, e.g. Woody amber."),
  number: z.string().regex(/^\d{1,4}$/, "The number is up to four digits.").nullable().describe("Essence Vault's number for it."),
  top: noteList.describe("Opening notes, the strongest first."),
  heart: noteList.describe("Heart notes, the strongest first."),
  base: noteList.describe("Dry-down notes, the strongest first."),
});
/** What Egor thinks of it. Claude's queue never touches these. */
export const perfumeOpinion = z.object({
  shelf: z.enum(SHELVES).describe("own: he has it. tried: never had it. owned: had it and finished it. try: to try."),
  rating: stars.nullable().describe("0.5 to 5 in halves, or null for none."),
  take: oneLine(TAKE_MAX).describe("Egor's one line about it."),
  buyAgain: z.boolean().nullable().describe("Would he buy it again? Only for one he owned."),
  feel: z.array(z.enum(FEELS)).max(FEELS.length),
  wear: z.array(z.enum(WEARS)).max(WEARS.length).describe("When he'd wear it."),
});
const line = z.object({ intense: z.boolean().describe("True for Essence Vault's Intense line.") });
const perfumeCreate = perfumeFacts.extend(perfumeOpinion.shape).extend(line.shape).partial().required({ name: true });
const perfumeUpdate = perfumeFacts.extend(perfumeOpinion.shape).extend(line.shape).partial();
export const perfumeInput = perfumeCreate;
export const perfumePatch = perfumeUpdate;
export type PerfumeInput = z.input<typeof perfumeCreate>;
export type PerfumePatch = z.input<typeof perfumeUpdate>;

/** A perfume as the look-up found it. */
export type FoundPerfume = {
  source: "scentverdict" | "scento";
  externalId: string;
  name: string;
  house: string;
  strength: string;
  year: number | null;
  intense: boolean;
  number: string | null;
};
export type FoundDetails = { perfumer?: string; year?: number; strength?: string; notes: Record<Phase, { name: string; family: string | null }[]> };

export type ChangeView = { id: number; field: Fact; before: unknown; after: unknown; source: string };
export type PerfumeView = Omit<Perfume, "createdAt" | "deletedAt"> & {
  /** "Sauvage Intense, No. 197". */
  title: string;
  vault: boolean;
  notes: NotesByPhase;
  /** In Claude's queue. */
  queued: boolean;
  /** Claude's reason, when it closed the last one without doing it. */
  closed: string | null;
  /** What Claude would change, waiting for his yes. */
  changes: ChangeView[];
};

function withoutDates<T extends { createdAt: Date; deletedAt: Date | null }>(row: T): Omit<T, "createdAt" | "deletedAt"> {
  const rest: Partial<T> = { ...row };
  delete rest.createdAt;
  delete rest.deletedAt;
  return rest as Omit<T, "createdAt" | "deletedAt">;
}

const closedBy = (stopped: StoppedReview | undefined) => (stopped?.by === "claude" ? stopped.reason : null);
const isLive = isNull(perfumes.deletedAt);
const noNotes = (): NotesByPhase => ({ top: [], heart: [], base: [] });
export const hasNotes = ({ notes }: Pick<PerfumeView, "notes">) => PHASES.some((phase) => notes[phase].length > 0);

function toViews(rows: Perfume[]): PerfumeView[] {
  const db = getDb();
  const ids = rows.map(({ id }) => id);
  const notes = new Map<number, NotesByPhase>();
  for (const { perfumeId, phase, name, family, said } of db.select().from(perfumeNotes).where(inArray(perfumeNotes.perfumeId, ids)).orderBy(asc(perfumeNotes.position)).all()) {
    if (!notes.has(perfumeId)) notes.set(perfumeId, noNotes());
    notes.get(perfumeId)![phase].push({ name, family, said });
  }
  const changes = db.select().from(perfumeChanges).where(and(eq(perfumeChanges.status, "waiting"), inArray(perfumeChanges.perfumeId, ids))).orderBy(asc(perfumeChanges.id)).all();
  const queued = targetsWithOpenJob("describe_perfume", "perfumes", ids);
  const stopped = stoppedJobs("describe_perfume", "perfumes", ids);
  return rows.map((row) => ({
    ...withoutDates(row),
    title: perfumeTitle(row),
    vault: isVault(row.house),
    notes: notes.get(row.id) ?? noNotes(),
    queued: queued.has(row.id),
    closed: closedBy(stopped.get(row.id)),
    changes: changes.filter(({ perfumeId }) => perfumeId === row.id).map(({ id, field, before, after, source }) => ({ id, field, before, after, source })),
  }));
}

/** Everything on his shelves: shelf by shelf, the best rated first, then in the order they were added. */
export function listPerfumes(shelf?: Shelf): PerfumeView[] {
  const rows = getDb().select().from(perfumes).where(and(isLive, shelf && eq(perfumes.shelf, shelf))).orderBy(asc(perfumes.id)).all();
  return toViews(rows).sort((a, b) => SHELVES.indexOf(a.shelf) - SHELVES.indexOf(b.shelf) || (b.rating ?? 0) - (a.rating ?? 0) || a.id - b.id);
}

export function requirePerfume(perfumeId: number): Perfume {
  const row = getDb().select().from(perfumes).where(and(eq(perfumes.id, perfumeId), isLive)).get();
  if (!row) throw notFound("Unknown perfume.");
  return row;
}

export const getPerfume = (perfumeId: number): PerfumeView => toViews([requirePerfume(perfumeId)])[0];

/** The same one twice: two strengths of it, or Essence Vault's two lines, are two perfumes. */
function requireNew(one: Pick<Perfume, "name" | "house" | "strength" | "intense">, except?: number): void {
  const same = (other: Perfume) => nameKey(other.name) === nameKey(one.name) && nameKey(other.house) === nameKey(one.house) && nameKey(other.strength) === nameKey(one.strength) && other.intense === one.intense;
  const twin = getDb().select().from(perfumes).where(isLive).all().find((other) => other.id !== except && same(other));
  if (twin) throw conflict(`${perfumeTitle(twin)} is on your shelves already.`);
}

/** Notes as given, once each. What he said about one that stays is kept. */
function writeNotes(perfumeId: number, phase: Phase, notes: { name: string; family?: string | null }[]): void {
  const db = getDb();
  const before = new Map(db.select().from(perfumeNotes).where(eq(perfumeNotes.perfumeId, perfumeId)).all().map((note) => [note.name.toLowerCase(), note]));
  const once = [...new Map(notes.toReversed().map((note) => [note.name.toLowerCase(), note])).values()].toReversed();
  db.delete(perfumeNotes).where(and(eq(perfumeNotes.perfumeId, perfumeId), eq(perfumeNotes.phase, phase))).run();
  once.forEach(({ name, family }, position) => {
    const known = before.get(name.toLowerCase());
    db.insert(perfumeNotes).values({ perfumeId, phase, name, position, family: family ?? known?.family ?? null, said: known?.said ?? 0 }).run();
  });
}

/** Ties Essence Vault's versions to their original by its name. With two strengths of it, to the eau de parfum. */
function linkVersions(perfumeId: number): void {
  const db = getDb();
  const all = db.select().from(perfumes).where(isLive).all();
  const mine = all.find(({ id }) => id === perfumeId)!;
  const alike = (one: Perfume) => one.id !== perfumeId && nameKey(one.name) === nameKey(mine.name);
  const link = (id: number, originalId: number | null) => db.update(perfumes).set({ originalId }).where(eq(perfumes.id, id)).run();
  if (isVault(mine.house)) {
    const linked = all.find(({ id }) => id === mine.originalId);
    const originals = all.filter((one) => alike(one) && !isVault(one.house));
    link(perfumeId, (linked ?? originals.find(({ strength }) => /parfum/i.test(strength)) ?? originals.at(0))?.id ?? null);
    return;
  }
  for (const version of all) if (alike(version) && isVault(version.house) && version.originalId === null) link(version.id, perfumeId);
}

/** Who filled each fact in. An empty one belongs to nobody, so Claude may fill it. */
export function markFacts(before: Perfume["factsBy"], given: Partial<Record<Fact, unknown>>, by: FactBy): Perfume["factsBy"] {
  const marks = { ...before };
  for (const fact of FACTS) {
    const value = given[fact];
    if (value === undefined) continue;
    if (isBlank(value)) delete marks[fact];
    else marks[fact] = by;
  }
  return marks;
}
export const isBlank = (value: unknown): boolean => value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0);

/** Writes facts with who they are from. Call inside a transaction. */
export function writeFacts(perfumeId: number, facts: Partial<Record<Fact, unknown>>, by: FactBy): void {
  const { top, heart, base, ...columns } = facts;
  const before = requirePerfume(perfumeId);
  getDb().update(perfumes).set({ ...(defined(columns) as Partial<Perfume>), factsBy: markFacts(before.factsBy, facts, by) }).where(eq(perfumes.id, perfumeId)).run();
  for (const [phase, names] of Object.entries({ top, heart, base }) as [Phase, (string | { name: string; family: string | null })[] | undefined][]) {
    if (names) writeNotes(perfumeId, phase, names.map((note) => (typeof note === "string" ? { name: note } : note)));
  }
  if (facts.name !== undefined || facts.house !== undefined) linkVersions(perfumeId);
}

/** found and details: what the look-up had. Without them everything given is Egor's own. */
export function addPerfume(input: PerfumeInput, found?: FoundPerfume & { details: FoundDetails | null; vaultFound?: VaultFound[] }): PerfumeView {
  const { name, house = "", strength = "", year = null, perfumer = "", family = "", number = null, top, heart, base, intense = false, ...opinion } = parseInput(perfumeCreate, input);
  requireNew({ name, house, strength, intense });
  return getDb().transaction((tx) => {
    const { id } = tx
      .insert(perfumes)
      .values({ name, intense, ...defined(opinion), source: found?.source ?? null, externalId: found?.externalId ?? null, vaultFound: found?.vaultFound ?? [] })
      .returning({ id: perfumes.id })
      .get();
    const { notes, ...more }: Partial<FoundDetails> = found?.details ?? {};
    writeFacts(id, { name, house, strength: strength || more.strength || "", year: year ?? more.year ?? null, perfumer: more.perfumer ?? perfumer, family, number, top: notes?.top ?? top, heart: notes?.heart ?? heart, base: notes?.base ?? base }, { by: found ? "lookup" : "owner" });
    return getPerfume(id);
  });
}

/** Changes the given fields and leaves the others as they are. */
export function updatePerfume(perfumeId: number, patch: PerfumePatch): PerfumeView {
  const changes = defined(parseInput(perfumeUpdate, patch));
  if (Object.keys(changes).length === 0) throw invalid("Nothing to change.");
  const before = requirePerfume(perfumeId);
  if (changes.name !== undefined || changes.house !== undefined || changes.strength !== undefined || changes.intense !== undefined) requireNew({ ...before, ...changes }, perfumeId);
  const { shelf, rating, take, buyAgain, feel, wear, intense, ...facts } = changes;
  return getDb().transaction((tx) => {
    const own = defined({ shelf, rating, take, buyAgain, feel, wear, intense });
    if (Object.keys(own).length > 0) tx.update(perfumes).set(own).where(eq(perfumes.id, perfumeId)).run();
    if (Object.keys(facts).length > 0) writeFacts(perfumeId, facts, { by: "owner" });
    return getPerfume(perfumeId);
  });
}

/** What he thinks of a note in this perfume, wherever in it the note is. */
export function sayNote(perfumeId: number, name: string, said: Said): void {
  requirePerfume(perfumeId);
  const value = parseInput(z.union([z.literal(1), z.literal(0), z.literal(-1)]), said);
  const { changes } = getDb().update(perfumeNotes).set({ said: value }).where(and(eq(perfumeNotes.perfumeId, perfumeId), eq(perfumeNotes.name, name))).run();
  if (changes === 0) throw notFound("That note isn’t in it.");
}

/** Hidden, so Undo brings it back with everything he said about it. */
export function deletePerfume(perfumeId: number): PerfumeView {
  const view = getPerfume(perfumeId);
  getDb().transaction((tx) => {
    tx.update(perfumes).set({ deletedAt: new Date() }).where(eq(perfumes.id, perfumeId)).run();
    dismissOpenJobs("perfumes", perfumeId, "It was deleted.");
  });
  return view;
}

export function restorePerfume(perfumeId: number): void {
  const { changes } = getDb().update(perfumes).set({ deletedAt: null }).where(eq(perfumes.id, perfumeId)).run();
  if (changes === 0) throw notFound("Unknown perfume.");
}

/** Essence Vault's versions the look-up found and he hasn't added, the Intense one first. */
export function versionsToAdd(perfume: Pick<PerfumeView, "id" | "name" | "house" | "originalId" | "vaultFound">, all: PerfumeView[]): VaultFound[] {
  const there = all.filter((one) => one.vault && (one.id === perfume.id || isKin(one, perfume)));
  return perfume.vaultFound.filter((found) => !there.some((one) => one.externalId === found.externalId || one.intense === found.intense)).sort((a, b) => Number(b.intense) - Number(a.intense));
}

/** For the app's search: by name or house. */
export function searchPerfumes(query: string, limit: number): Pick<PerfumeView, "id" | "title" | "house">[] {
  const wanted = query.toLowerCase();
  return listPerfumes()
    .filter(({ title, house }) => `${title}\n${house}`.toLowerCase().includes(wanted))
    .slice(0, limit)
    .map(({ id, title, house }) => ({ id, title, house }));
}

/** For the export: his perfumes with their notes. */
export function exportPerfumes() {
  const db = getDb();
  const rows = db.select().from(perfumes).where(isLive).all();
  const notes = db.select().from(perfumeNotes).orderBy(asc(perfumeNotes.position)).all();
  const changes = db.select().from(perfumeChanges).where(ne(perfumeChanges.status, "waiting")).all();
  return rows.map((row) => ({ ...row, notes: notes.filter((note) => note.perfumeId === row.id), changes: changes.filter((change) => change.perfumeId === row.id) }));
}
