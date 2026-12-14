import { createHash } from "node:crypto";
import { asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { classLinks, classSeries, linkClasses } from "@/db/schema";
import { describeDifference, findDifferences, markSeen, type ChangeLine, type Difference } from "@/lib/class-changes";
import { appWeeks, pickTexts, upcoming, type AppWeeks, type At } from "@/lib/class-link";
import type { ClassKind, Tone } from "@/lib/classes";
import { ServiceError, parseInput } from "./errors";
import { dublinNow, linkValue, segmentsOf, setTexts, setWeeks } from "./linked-classes";

// What the timetable link changed and the user hasn't looked at yet, and their answers to it.

export type ClassChange = {
  /** Names the change as it is now. If the link changes it again it gets another one. */
  id: string;
  moduleCode: string;
  title: string;
  kind: ClassKind;
  colour: Tone;
  /** applied: the timetable shows the new side already. waiting: it clashes with a change of the user's own. */
  status: Difference["status"];
  /** The first day it's about. */
  date: string;
  /** Which days it's about, when the sides don't say: "From Mon 18 Jan on". */
  scope: string;
  /** What the timetable has, or had before it followed the link. */
  current: ChangeLine[];
  /** What the link says. */
  next: ChangeLine[];
};

export const classAnswers = z
  .array(z.strictObject({ id: z.string().max(40).describe("As returned by list_class_changes."), choice: z.enum(["current", "new"]) }))
  .min(1, "There's nothing to answer.")
  .max(1000);
export type ClassAnswer = z.input<typeof classAnswers>[number];

type Row = { id: number; weekOnes: string[] } & Pick<typeof linkClasses.$inferSelect, "value" | "seen">;
type Open = { id: string; row: Row; found: Difference };

function linkRows(): Row[] {
  return getDb()
    .select({ id: linkClasses.id, value: linkClasses.value, seen: linkClasses.seen, weekOnes: classLinks.weekOnes })
    .from(linkClasses)
    .innerJoin(classLinks, eq(classLinks.id, linkClasses.linkId))
    .where(isNull(classLinks.deletedAt))
    .orderBy(asc(linkClasses.id))
    .all()
    .map((row) => {
      const value = linkValue(row.value);
      return { ...row, value, seen: { ...row.seen, lecturer: row.seen.lecturer ?? value.lecturer } };
    });
}

function openChanges(at: At): Open[] {
  return linkRows().flatMap((row) => {
    const link = upcoming(row.value, at);
    const parts = segmentsOf(row.id, at).map(({ app }) => app).filter((app) => app.weeks.length > 0);
    return findDifferences(row.seen, link, parts, at).map((found) => ({
      id: createHash("sha256").update(JSON.stringify([row.id, found])).digest("base64url").slice(0, 22),
      row,
      found,
    }));
  });
}

/** Everything the user hasn't answered, in the order of the days it's about. */
export function listClassChanges(now = new Date()): ClassChange[] {
  const at = dublinNow(now);
  return openChanges(at)
    .map(({ id, row, found }): ClassChange => {
      const last = getDb().select().from(classSeries).where(eq(classSeries.linkClassId, row.id)).orderBy(asc(classSeries.id)).all().at(-1);
      const { moduleCode, title, kind } = found.kind === "added" || !last ? row.value : last;
      return { id, moduleCode, title, kind, colour: last?.colour ?? "slate", status: found.status, ...describeDifference(found, at.date) };
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
}

/** Gives the timetable one side of a change. */
function carryOut({ row, found }: Open, side: "current" | "next", at: At): void {
  const texts = found.kind === "added" ? pickTexts(row.value) : pickTexts(row.seen);
  if (found.kind === "texts") {
    const [from, to] = side === "next" ? [null, found.to] : [found.to, found.from];
    return setTexts(row.id, found.texts, to, from, at);
  }
  const app: AppWeeks = Object.assign({}, ...segmentsOf(row.id, at).map((segment) => appWeeks(segment.app)));
  const changes = Object.fromEntries(
    Object.entries(found[side]).map(([week, one]) => {
      const own = app[week];
      if (one === null || one.date < at.date || (one.date === at.date && one.start <= at.time)) return [week, null];
      if (found.kind !== "weeks" || own === undefined || own === "off") return [week, one];
      // Only the part it's about; the other one may have its own change.
      const time = found.parts.includes("time") ? one : own;
      return [week, { date: time.date, start: time.start, end: time.end, room: found.parts.includes("room") ? one.room : own.room }];
    }),
  );
  setWeeks(row.id, changes, texts, row.weekOnes, at);
}

/** Carries out what the user chose, all or nothing. */
export function answerClassChanges(input: ClassAnswer[], now = new Date()): { answered: number } {
  const answers = parseInput(classAnswers, input);
  const at = dublinNow(now);
  return getDb().transaction((db) => {
    const open = new Map(openChanges(at).map((change) => [change.id, change]));
    if (answers.some(({ id }) => !open.has(id))) throw new ServiceError("conflict", "Your timetable changed again in the meantime. Have another look.");
    for (const { id, choice } of answers) {
      const change = open.get(id)!;
      const { row, found } = change;
      // The timetable has one of the sides already.
      if (choice === "new" && found.status === "waiting") carryOut(change, "next", at);
      if (choice === "current" && found.status === "applied") carryOut(change, "current", at);
      const { seen } = db.select({ seen: linkClasses.seen }).from(linkClasses).where(eq(linkClasses.id, row.id)).get()!;
      db.update(linkClasses).set({ seen: markSeen(seen, upcoming(row.value, at), found) }).where(eq(linkClasses.id, row.id)).run();
    }
    return { answered: answers.length };
  });
}
