// Claude's part in Perfumes (describe_perfume): it colours the bottle like the real one and fills in what the look-up
// didn't have. What is blank is written at once. Anything already there waits for Egor's yes, whoever filled it in.
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { aiJobs, lists, perfumeChanges, perfumes, type Perfume } from "@/db/schema";
import { SHAPES } from "@/lib/perfume-shapes";
import { FACTS, nameKey, originalBottle, perfumeLook, PLAIN_MAX, SHAPE_NAMES, type Fact, type Phase } from "@/lib/perfumes";
import { queueJobRow } from "./ai-queue-rows";
import { invalid, notFound } from "./errors";
import { getPerfume, isBlank, perfumeFacts, requirePerfume, writeFacts, type PerfumeView } from "./perfumes";
import { createTask, listTasks, updateTask } from "./tasks";

const SOURCE_MAX = 200;
const TASK_LIST = "LifeOS";
const SHAPES_FILE = "src/lib/perfume-shapes.ts";

/** What Claude answers with. Egor's stars, line, taps, liked notes and shelf aren't in it, so it can't touch them. */
export const perfumeDescription = z.strictObject({
  facts: perfumeFacts.partial().strict().default({}).describe("Only what you could confirm. Leave the rest out."),
  sources: z.partialRecord(z.enum(FACTS), z.string().trim().min(1).max(SOURCE_MAX)).default({}).describe("Where each fact comes from, by its name, e.g. {\"year\": \"parfumo.com\"}. Every fact you send needs one."),
  shape: z.enum(SHAPE_NAMES).optional().describe("The key of the nearest shape in perfume.shapes."),
  look: perfumeLook.optional().describe("The real bottle's colours, from pictures of it."),
  missingShape: z
    .strictObject({ name: z.string().trim().min(1).max(40).describe("Two or three words, e.g. star-shaped."), description: z.string().trim().min(1).max(300).describe("What it looks like, in one line, for drawing it.") })
    .optional()
    .describe("Only when no shape comes near. Send the nearest in shape as well."),
  plain: z.string().trim().min(1).max(PLAIN_MAX).optional().describe("What it smells like, for someone who knows nothing about perfume: two or three short sentences, with everyday things to compare it to. No perfume words (accord, sillage, dry-down) and no hours."),
  originalBottle: originalBottle.optional().describe("When perfume.needsOriginalBottle is true: the original's house and strength, and the shape and colours of its bottle, which stands small beside this one."),
});
export type PerfumeDescription = z.input<typeof perfumeDescription>;

/** The perfume as the job shows it. */
export type PerfumeForJob = {
  id: number;
  title: string;
  /** What is there now, blank ones included. */
  facts: Pick<PerfumeView, "name" | "house" | "strength" | "year" | "perfumer" | "family" | "number"> & Record<Phase, string[]>;
  intense: boolean;
  shape: Perfume["shape"];
  look: Perfume["look"];
  blank: Fact[];
  /** He asked for everything to be checked again. */
  redo: boolean;
  /** Essence Vault's own bottles are drawn already. */
  needsBottle: boolean;
  needsOriginalBottle: boolean;
  shapes: { key: string; name: string; about: string }[];
};

const wordsOf = ({ name, house, strength, year, perfumer, family, number, notes }: PerfumeView): PerfumeForJob["facts"] => ({
  name, house, strength, year, perfumer, family, number,
  top: notes.top.map((note) => note.name),
  heart: notes.heart.map((note) => note.name),
  base: notes.base.map((note) => note.name),
});
const factsOf = (perfume: PerfumeView): Record<Fact, unknown> => ({ ...wordsOf(perfume), shape: perfume.shape, look: perfume.look });

/** Its original has a bottle to show beside it, from his shelves or from Claude. */
function lacksOriginalBottle({ vault, originalId, originalBottle: described }: PerfumeView): boolean {
  if (!vault || described) return false;
  return originalId === null;
}

/** Whether Claude has something to do on it. An Essence Vault one's bottle is known, so only for a missing fact or its original's bottle. */
export function needsDescribing(perfume: PerfumeView): boolean {
  const { top, heart, base } = perfume.notes;
  if (perfume.vault) return perfume.strength === "" || perfume.number === null || top.length + heart.length + base.length === 0 || lacksOriginalBottle(perfume);
  return perfume.look === null;
}

export function isPerfumeHere(perfumeId: number): boolean {
  try {
    return requirePerfume(perfumeId) !== undefined;
  } catch {
    return false;
  }
}

/** Every perfume he adds joins the queue by itself. The work is only done when he asks Claude for it. */
export function queueIfNeeded(perfumeId: number): PerfumeView {
  const perfume = getPerfume(perfumeId);
  if (!needsDescribing(perfume)) return perfume;
  queueJobRow("describe_perfume", "perfumes", perfumeId);
  return getPerfume(perfumeId);
}

export function perfumeForJob(perfumeId: number): PerfumeForJob {
  const perfume = getPerfume(perfumeId);
  const all = factsOf(perfume);
  const done = getDb().select({ id: aiJobs.id }).from(aiJobs).where(and(eq(aiJobs.type, "describe_perfume"), eq(aiJobs.targetId, perfumeId), eq(aiJobs.status, "done"))).get();
  const redo = done !== undefined || !needsDescribing(perfume);
  return {
    id: perfumeId,
    title: perfume.title,
    facts: wordsOf(perfume),
    intense: perfume.intense,
    shape: perfume.shape,
    look: perfume.look,
    blank: FACTS.filter((fact) => isBlank(all[fact]) && !(perfume.vault ? fact === "shape" || fact === "look" : fact === "number")),
    redo,
    needsBottle: !perfume.vault,
    // Checked again, its original's bottle may have a better shape by now.
    needsOriginalBottle: lacksOriginalBottle(perfume) || (redo && perfume.vault && perfume.originalId === null),
    shapes: SHAPE_NAMES.map((key) => ({ key, name: SHAPES[key].name, about: SHAPES[key].about })),
  };
}

const comparable = (value: unknown): string => JSON.stringify(value, (_, one) => (typeof one === "string" ? one.toLowerCase() : one));

export type Described = { filled: Fact[]; asked: Fact[] };

/** Writes what Claude found. Call inside a transaction. */
export function describePerfume(perfumeId: number, description: z.output<typeof perfumeDescription>): Described {
  const { facts, sources, shape, look, missingShape, plain, originalBottle: original } = description;
  const unnamed = (Object.keys(facts) as Fact[]).find((fact) => !sources[fact]);
  if (unnamed) throw invalid(`Name the source of ${unnamed} in sources.`);
  if (missingShape && !shape) throw invalid("Send the nearest shape along with missingShape.");
  const db = getDb();
  const perfume = getPerfume(perfumeId);
  const now = factsOf(perfume);
  // Essence Vault's bottles are drawn already, and only they have a number.
  const given: Partial<Record<Fact, unknown>> = perfume.vault ? facts : { ...facts, number: undefined, shape, look };
  const { filled, asked }: Described = { filled: [], asked: [] };

  // A second redo replaces the answers that were still waiting.
  db.delete(perfumeChanges).where(and(eq(perfumeChanges.perfumeId, perfumeId), eq(perfumeChanges.status, "waiting"))).run();
  for (const fact of FACTS) {
    const value = given[fact];
    if (isBlank(value) || comparable(value) === comparable(now[fact])) continue;
    const source = sources[fact] ?? "";
    if (isBlank(now[fact])) {
      writeFacts(perfumeId, { [fact]: value }, { by: "claude", ...(source && { source }) });
      filled.push(fact);
    } else {
      db.insert(perfumeChanges).values({ perfumeId, field: fact, before: now[fact], after: value, source }).run();
      asked.push(fact);
    }
  }
  // This is Claude's text and nobody else's, so a new one takes the old one's place.
  if (plain) db.update(perfumes).set({ plain }).where(eq(perfumes.id, perfumeId)).run();
  if (perfume.vault && original) db.update(perfumes).set({ originalBottle: original }).where(eq(perfumes.id, perfumeId)).run();
  if (!perfume.vault && shape) {
    const wanted = missingShape?.name ?? null;
    db.update(perfumes).set({ wantedShape: wanted, wantedShapeSeen: false }).where(eq(perfumes.id, perfumeId)).run();
    if (missingShape) askForShape(getPerfume(perfumeId), missingShape);
  }
  return { filled, asked };
}

/** "star-shaped bottle" and "Star shaped" are one shape. */
const shapeKey = (name: string) => nameKey(name).split(" ").filter((word) => word !== "bottle" && word !== "shaped" && word !== "shape").join(" ");
const shapeLine = (name: string) => `Shape: ${shapeKey(name)}`;

/** A bottle that can't be drawn yet becomes a task. One for each shape: the next perfume that wants it is added there. */
function askForShape(perfume: PerfumeView, { name, description }: { name: string; description: string }): void {
  const wants = `- ${perfume.title}${perfume.house ? ` by ${perfume.house}` : ""} (perfume ${perfume.id})`;
  const open = listTasks({ search: shapeLine(name) }).find(({ notes, completed }) => !completed && notes.split("\n").includes(shapeLine(name)));
  if (open) {
    if (!open.notes.split("\n").includes(wants)) updateTask(open.id, { notes: open.notes.replace("\nWanted by:\n", `\nWanted by:\n${wants}\n`) });
    return;
  }
  const list = getDb().select({ id: lists.id, name: lists.name }).from(lists).all().find((one) => one.name.toLowerCase() === TASK_LIST.toLowerCase());
  const plain = name.replace(/\s*bottle$/i, "");
  createTask({
    title: `Draw a ${plain} bottle for ${perfume.title}`,
    listId: list?.id,
    notes: [description, "", `Add it to ${SHAPES_FILE} and its key to SHAPE_NAMES in src/lib/perfumes.ts.`, "Then press “Ask Claude to redo it” on each perfume below, so they get the new bottle.", "", "Wanted by:", wants, "", shapeLine(name)].join("\n"),
  });
}

/** He has read that a shape is missing. */
export function sawMissingShape(perfumeId: number): void {
  requirePerfume(perfumeId);
  getDb().update(perfumes).set({ wantedShapeSeen: true }).where(eq(perfumes.id, perfumeId)).run();
}

/** His answer to what Claude would change: one of them, or all that wait. */
export function answerChanges(perfumeId: number, changeId: number | "all", replace: boolean): PerfumeView {
  const waiting = getPerfume(perfumeId).changes.filter(({ id }) => changeId === "all" || id === changeId);
  if (waiting.length === 0) throw notFound("That was answered already.");
  return getDb().transaction((tx) => {
    for (const { id, field, after, source } of waiting) {
      if (replace) writeFacts(perfumeId, { [field]: after }, { by: "claude", ...(source && { source }) });
      tx.update(perfumeChanges).set({ status: replace ? "replaced" : "kept" }).where(eq(perfumeChanges.id, id)).run();
    }
    return getPerfume(perfumeId);
  });
}

/** Their names, for the queue's rows. */
export function perfumeNames(ids: number[]): Map<number, string> {
  return new Map(ids.filter(isPerfumeHere).map((id) => {
    const { title, house } = getPerfume(id);
    return [id, house ? `${title} · ${house}` : title];
  }));
}
