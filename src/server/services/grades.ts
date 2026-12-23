// Grades (§4): what counts towards each module, its mark, and what the rest has to bring for the target.
import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { assessments, gradeTargets, type Assessment } from "@/db/schema";
import type { Tone } from "@/lib/classes";
import { DEFAULT_TARGET, formatPercent, gradeSummary, parsePercent, WHOLE, type GradeSummary } from "@/lib/grades";
import { listSeries } from "./classes";
import { invalid, notFound, parseInput, ServiceError } from "./errors";
import { id } from "./validation";

const percent = (what: string) =>
  z.union([z.string(), z.number()]).transform((value, ctx) => {
    const hundredths = parsePercent(String(value));
    if (hundredths === null) {
      ctx.addIssue({ code: "custom", message: `${what}: use a percentage from 0 to 100, or a mark such as 34/50.` });
      return z.NEVER;
    }
    return hundredths;
  });
const aboveNothing = (hundredths: number) => hundredths > 0;
const weightValue = percent("Weight").refine(aboveNothing, "The weight must be above 0.");
const markValue = percent("Mark");
const assessmentName = z.string().trim().min(1, "Give it a name.").max(60);
const moduleName = z.string().trim().min(1, "Choose a module.").max(100);

const assessmentInput = z.strictObject({ module: moduleName, name: assessmentName, weight: weightValue, mark: markValue.nullable() });
export type AssessmentInput = z.input<typeof assessmentInput>;

export const markInput = z.strictObject({
  module: moduleName.describe("The module's code or title, from list_grades."),
  assessment: assessmentName.describe("Its name. One the module doesn't have yet is added, and needs a weight."),
  mark: markValue.describe("A percentage (\"68\") or a mark out of something (\"34/50\")."),
  weight: weightValue.optional().describe("How much of the module it counts for, in percent. Needed for a new one; otherwise it changes the weight."),
});

export type AssessmentItem = Pick<Assessment, "id" | "name" | "weight" | "mark">;
export type GradeModule = GradeSummary & {
  /** Its code, or its title without one. */
  key: string;
  code: string;
  title: string;
  colour: Tone | null;
  target: number;
  assessments: AssessmentItem[];
};

const isLive = isNull(assessments.deletedAt);

/** Every module of the timetable, and any with marks whose classes are gone. Those with something in them come first. */
export function listGrades(): GradeModule[] {
  const modules = new Map<string, Pick<GradeModule, "code" | "title" | "colour">>();
  for (const { moduleCode, title, kind, colour } of listSeries()) {
    // A study group or a meeting is in the timetable, but has no grade.
    if (!moduleCode && kind === "other") continue;
    const key = moduleCode || title;
    if (!modules.has(key)) modules.set(key, { code: moduleCode, title, colour });
  }
  const db = getDb();
  const byModule = new Map<string, AssessmentItem[]>();
  for (const { id: assessmentId, module, name, weight, mark } of db.select().from(assessments).where(isLive).orderBy(asc(assessments.id)).all()) {
    byModule.set(module, [...(byModule.get(module) ?? []), { id: assessmentId, name, weight, mark }]);
    if (!modules.has(module)) modules.set(module, { code: "", title: module, colour: null });
  }
  const targets = new Map(db.select().from(gradeTargets).all().map((row) => [row.module, row.target]));
  return [...modules]
    .map(([key, module]) => {
      const own = byModule.get(key) ?? [];
      const target = targets.get(key) ?? DEFAULT_TARGET;
      return { key, ...module, target, assessments: own, ...gradeSummary(own, target) };
    })
    .sort((a, b) => Number(b.assessments.length > 0) - Number(a.assessments.length > 0) || a.title.localeCompare(b.title));
}

/** By its code or title, however it's written. */
export function getGrades(asked: string): GradeModule {
  const wanted = asked.trim().toLowerCase();
  const all = listGrades();
  const found = all.find(({ key }) => key.toLowerCase() === wanted) ?? all.find(({ title }) => title.toLowerCase() === wanted);
  if (!found) throw notFound(`Unknown module “${asked}”.`);
  return found;
}

/** Checks a module's assessment against its others: one of each name, and 100% together at most. */
function requireRoom(owner: GradeModule, one: { id?: number; name: string; weight: number }): void {
  const others = owner.assessments.filter((other) => other.id !== one.id);
  if (others.some((other) => other.name.toLowerCase() === one.name.toLowerCase())) throw new ServiceError("conflict", `${owner.title} already has “${one.name}”.`);
  const free = WHOLE - others.reduce((sum, other) => sum + other.weight, 0);
  if (one.weight > free) throw invalid(free > 0 ? `The weights would come to more than 100%. There's ${formatPercent(free)} left.` : "The weights already come to 100%.");
}

function requireAssessment(assessmentId: number): Assessment {
  const row = getDb().select().from(assessments).where(and(eq(assessments.id, assessmentId), isLive)).get();
  if (!row) throw notFound("Unknown assessment.");
  return row;
}

export function createAssessment(input: AssessmentInput): { id: number } {
  const { module: asked, ...values } = parseInput(assessmentInput, input);
  const owner = getGrades(asked);
  requireRoom(owner, values);
  return getDb().insert(assessments).values({ ...values, module: owner.key, updatedAt: new Date() }).returning({ id: assessments.id }).get();
}

export function updateAssessment(assessmentId: number, input: Omit<AssessmentInput, "module">): void {
  const { module } = requireAssessment(parseInput(id, assessmentId));
  const values = parseInput(assessmentInput.omit({ module: true }), input);
  requireRoom(getGrades(module), { id: assessmentId, ...values });
  getDb().update(assessments).set({ ...values, updatedAt: new Date() }).where(eq(assessments.id, assessmentId)).run();
}

export function deleteAssessment(assessmentId: number): void {
  requireAssessment(assessmentId);
  getDb().update(assessments).set({ deletedAt: new Date() }).where(eq(assessments.id, assessmentId)).run();
}

/** Takes back a deletion just made. */
export function restoreAssessment(assessmentId: number): void {
  const row = getDb().select().from(assessments).where(eq(assessments.id, assessmentId)).get();
  if (!row) throw notFound("Unknown assessment.");
  const owner = listGrades().find(({ key }) => key === row.module);
  if (owner) requireRoom(owner, row);
  getDb().update(assessments).set({ deletedAt: null }).where(eq(assessments.id, assessmentId)).run();
}

/** The mark of an assessment by name, for Claude and the API: a new name adds it. Takes parsed input. */
export function addMark({ module: asked, assessment, mark, weight }: z.output<typeof markInput>): { module: GradeModule; assessment: AssessmentItem } {
  const before = getGrades(asked);
  const known = before.assessments.find((one) => one.name.toLowerCase() === assessment.toLowerCase());
  if (!known && weight === undefined) throw invalid(`${before.title} has no “${assessment}” yet. Give its weight to add it.`);
  const values = { name: known?.name ?? assessment, weight: weight ?? known!.weight, mark, updatedAt: new Date() };
  requireRoom(before, { id: known?.id, ...values });
  const db = getDb();
  const saved = known
    ? db.update(assessments).set(values).where(eq(assessments.id, known.id)).returning().get()
    : db.insert(assessments).values({ ...values, module: before.key }).returning().get();
  return { module: getGrades(before.key), assessment: { id: saved.id, name: saved.name, weight: saved.weight, mark: saved.mark } };
}

export function setGradeTarget(asked: string, value: string | number): void {
  const { key } = getGrades(asked);
  const target = parseInput(percent("Target").refine(aboveNothing, "The target must be above 0."), value);
  getDb().insert(gradeTargets).values({ module: key, target }).onConflictDoUpdate({ target: gradeTargets.module, set: { target } }).run();
}
