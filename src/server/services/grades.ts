// Grades (§4): what counts towards each module, its mark, and what the rest has to bring for the target.
import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { assessments, gradeTargets, type Assessment } from "@/db/schema";
import type { Tone } from "@/lib/classes";
import { DEFAULT_TARGET, formatPercent, gradeSummary, parsePercent, WHOLE, type GradeSummary } from "@/lib/grades";
import { listSeries } from "./classes";
import { invalid, notFound, parseInput, ServiceError } from "./errors";
import { createTask, isOpenTask, listTasks, requireTaskItem, tasksByIds, updateTask } from "./tasks";
import { calendarDate, defined, id } from "./validation";

const ALL_TASKS = 500;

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

const assessmentInput = z.strictObject({
  module: moduleName,
  name: assessmentName,
  weight: weightValue,
  mark: markValue.nullable(),
  dueDate: calendarDate.nullable().optional(),
  /** Also makes an assignment of it, due on that day. */
  addTask: z.boolean().optional(),
});
export type AssessmentInput = z.input<typeof assessmentInput>;

export const markInput = z.strictObject({
  module: moduleName.describe("The module's code or title, from list_grades."),
  assessment: assessmentName.describe("Its name. One the module doesn't have yet is added, and needs a weight."),
  mark: markValue.describe("A percentage (\"68\") or a mark out of something (\"34/50\")."),
  weight: weightValue.optional().describe("How much of the module it counts for, in percent. Needed for a new one; otherwise it changes the weight."),
});

export const splitInput = z.strictObject({
  module: moduleName.describe("The module's code or title, from list_grades."),
  assessments: z
    .array(
      z.strictObject({
        name: assessmentName,
        weight: weightValue.describe("Percent of the module: \"40\"."),
        mark: markValue.optional().describe("\"68\" or \"34/50\". Left out: none yet, or the one it has."),
        dueDate: calendarDate.nullable().optional().describe("The day of the test or the deadline. Left out: as it was."),
      }),
    )
    .min(1)
    .max(40)
    .describe("Everything that counts towards the module. One it has already goes by its name."),
  addTasks: z.boolean().default(false).describe("Also make an assignment task for each with a due date, unless it has a task or a mark. Offer it, and only send true once Egor says yes."),
  dropMarked: z.boolean().default(false).describe("Also take out what has a mark and isn't in the list. Only when Egor says so."),
});

export type AssessmentItem = Pick<Assessment, "id" | "name" | "weight" | "mark" | "dueDate" | "taskId">;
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
  const rows = db.select().from(assessments).where(isLive).orderBy(asc(assessments.id)).all();
  // A task he has deleted since doesn't count.
  const there = new Set(tasksByIds(rows.flatMap((row) => row.taskId ?? [])).map((task) => task.id));
  for (const { id: assessmentId, module, name, weight, mark, dueDate, taskId: madeTask } of rows) {
    const taskId = madeTask !== null && there.has(madeTask) ? madeTask : null;
    byModule.set(module, [...(byModule.get(module) ?? []), { id: assessmentId, name, weight, mark, dueDate, taskId }]);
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
  const { module: asked, addTask = false, ...values } = parseInput(assessmentInput, input);
  const owner = getGrades(asked);
  requireRoom(owner, values);
  return getDb().transaction((tx) => {
    const row = tx.insert(assessments).values({ ...values, module: owner.key, updatedAt: new Date() }).returning().get();
    if (addTask) makeTask(row);
    return { id: row.id };
  });
}

export function updateAssessment(assessmentId: number, input: Omit<AssessmentInput, "module">): void {
  const before = requireAssessment(parseInput(id, assessmentId));
  const { addTask = false, ...values } = parseInput(assessmentInput.omit({ module: true }), input);
  requireRoom(getGrades(before.module), { id: assessmentId, ...values });
  getDb().transaction(() => {
    const row = change(before, values);
    if (addTask) makeTask(row);
  });
}

/** Changes one, and moves its task along with its date while the two still agree. */
function change(before: Assessment, values: Partial<Pick<Assessment, "name" | "weight" | "mark" | "dueDate">>): Assessment {
  const row = getDb().update(assessments).set({ ...values, updatedAt: new Date() }).where(eq(assessments.id, before.id)).returning().get();
  if (row.dueDate !== null && row.dueDate !== before.dueDate && row.taskId !== null && isOpenTask(row.taskId) && requireTaskItem(row.taskId).dueDate === before.dueDate) updateTask(row.taskId, { dueDate: row.dueDate });
  return row;
}

/** An assignment in Tasks for something with a date. One he wrote down himself is taken instead of a second. */
function makeTask({ id: assessmentId, module, name, mark, dueDate, taskId }: Assessment): void {
  if (dueDate === null) throw invalid("Give it a date first.");
  if (mark !== null || (taskId !== null && tasksByIds([taskId]).length > 0)) return;
  const same = listTasks({ limit: ALL_TASKS }).find((task) => task.isAssignment && task.classModule === module && task.title.toLowerCase() === name.toLowerCase());
  const task = same ?? createTask({ title: name, dueDate, isAssignment: true, classModule: module });
  getDb().update(assessments).set({ taskId: task.id }).where(eq(assessments.id, assessmentId)).run();
}

export type SplitResult = {
  module: GradeModule;
  /** Of the whole module, in hundredths of a percent. */
  total: number;
  /** Have a mark and weren't in the list, so they stayed. */
  kept: string[];
  /** Have a date and no task yet. */
  withoutTask: string[];
};

/** A module's whole split at once, with or without marks. Takes parsed input. */
export function setAssessments({ module: asked, assessments: list, addTasks, dropMarked }: z.output<typeof splitInput>): SplitResult {
  const owner = getGrades(asked);
  const key = (name: string) => name.toLowerCase();
  const names = new Set(list.map((one) => key(one.name)));
  if (names.size < list.length) throw invalid("Two of them have the same name.");
  const missing = owner.assessments.filter((one) => !names.has(key(one.name)));
  const kept = dropMarked ? [] : missing.filter((one) => one.mark !== null);
  const total = [...list, ...kept].reduce((sum, one) => sum + one.weight, 0);
  if (total > WHOLE) throw invalid(`The weights come to ${formatPercent(total)}, which is over 100%.${kept.length > 0 ? ` ${kept.map((one) => `“${one.name}” (${formatPercent(one.weight)})`).join(" and ")} has a mark and isn't in the list, so it still counts.` : ""}`);
  return getDb().transaction((tx) => {
    for (const one of missing) if (!kept.includes(one)) deleteAssessment(one.id);
    for (const { name, weight, mark, dueDate } of list) {
      const known = owner.assessments.find((one) => key(one.name) === key(name));
      const values = defined({ name, weight, mark, dueDate });
      const row = known ? change(requireAssessment(known.id), values) : tx.insert(assessments).values({ ...values, module: owner.key, updatedAt: new Date() }).returning().get();
      if (addTasks && row.dueDate !== null) makeTask(row);
    }
    const after = getGrades(owner.key);
    return { module: after, total, kept: kept.map((one) => one.name), withoutTask: after.assessments.filter((one) => one.dueDate !== null && one.mark === null && one.taskId === null).map((one) => one.name) };
  });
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
  return { module: getGrades(before.key), assessment: { id: saved.id, name: saved.name, weight: saved.weight, mark: saved.mark, dueDate: saved.dueDate, taskId: saved.taskId } };
}

export function setGradeTarget(asked: string, value: string | number): void {
  const { key } = getGrades(asked);
  const target = parseInput(percent("Target").refine(aboveNothing, "The target must be above 0."), value);
  getDb().insert(gradeTargets).values({ module: key, target }).onConflictDoUpdate({ target: gradeTargets.module, set: { target } }).run();
}
