import { and, asc, count, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, max, notInArray, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { focusSessions, inboxItems, lists, stuckLogs, subtasks, taskImages, taskSeries, tasks, type Task, type TaskSeries } from "@/db/schema";
import { addDays, daysBetween } from "@/lib/day";
import { ENERGY_LEVELS, type Energy } from "@/lib/energy";
import { MAX_INTERVAL_DAYS, firstOccurrence, followDate, nextOccurrence, sameRule, type Recurrence } from "@/lib/recurrence";
import { parseQuickAdd } from "@/lib/quick-add";
import type { BookRef } from "@/lib/media";
import { bookRefs, requireLinkable } from "./books";
import { dismissOpenJobs, queueJobRow, targetsWithOpenJob } from "./ai-queue-rows";
import { invalid, notFound, parseInput, ServiceError } from "./errors";
import { inboxId, listLists, requireList } from "./lists";
import { currentDay } from "./settings";
import { copyTaskImages, forgetFiles, imagesOfTasks, type TaskImage } from "./task-images";
import { noteMove } from "./task-moves";
import { REMINDER_OFFSETS, calendarDate, defined, id, idList, timeOfDay } from "./validation";

/** Deleted tasks stay in the database this long before they are removed for good. */
export const DELETED_TASK_TTL_MS = 30 * 86_400_000;
export const MAX_BULK_TASKS = 200;
export const MAX_SUBTASKS = 50;
export const MAX_TITLE = 200;
export const MAX_NOTES = 2000;
/** Assignments show on Today from this many days before they're due. */
export const ASSIGNMENT_DAYS = 14;

export type Subtask = { id: number; title: string; done: boolean };

export type TaskItem = {
  id: number;
  listId: number;
  listName: string;
  title: string;
  notes: string;
  /** Pictures that go with the notes, oldest first. */
  images: TaskImage[];
  priority: number;
  dueDate: string | null;
  dueTime: string | null;
  reminderOffsetMin: number | null;
  completed: boolean;
  /** How it repeats, or null. */
  recurrence: Recurrence | null;
  subtasks: Subtask[];
  /** Set on the form or by Claude (tag_energy), or null. */
  energy: Energy | null;
  isAssignment: boolean;
  /** For an assignment: the class module's code, or its title when it has none. */
  classModule: string | null;
  /** A split is queued for Claude. */
  splitQueued: boolean;
  /** The book it's about: completing it asks what was read. */
  book: BookRef | null;
};

export type AssignmentItem = { task: TaskItem; daysLeft: number };

/** Whether a change to a repeating task stops at this one or carries on to the ones after it. */
export const editScope = z.enum(["this", "future"]);
export type EditScope = z.infer<typeof editScope>;

export type TaskView =
  | { kind: "inbox" }
  | { kind: "today" }
  | { kind: "upcoming" }
  | { kind: "list"; listId: number };

export const recurrenceRule = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("daily") }),
  z.strictObject({
    type: z.literal("weekdays"),
    weekdays: z
      .number()
      .int()
      .min(1, "Pick at least one day.")
      .max(127)
      .describe("Bitmask of days: Mon 1, Tue 2, Wed 4, Thu 8, Fri 16, Sat 32, Sun 64. Mon+Wed+Fri is 21."),
  }),
  z.strictObject({
    type: z.literal("monthly"),
    day: z.number().int().min(1, "Use a day from 1 to 31.").max(31, "Use a day from 1 to 31.").describe("Day of the month. Shorter months use their last day."),
  }),
  z.strictObject({
    type: z.literal("interval"),
    days: z
      .number()
      .int()
      .min(1, `Repeat every 1 to ${MAX_INTERVAL_DAYS} days.`)
      .max(MAX_INTERVAL_DAYS, `Repeat every 1 to ${MAX_INTERVAL_DAYS} days.`)
      .describe("Every N days. 14 is every 2 weeks."),
  }),
]) satisfies z.ZodType<Recurrence>;

const subtaskInput = z.strictObject({
  id: id.optional().describe("An existing step, from the task's subtasks. Leave it out to add a new one."),
  title: z.string().trim().min(1, "Give the step a name.").max(200),
  done: z.boolean().optional(),
});

/** No defaults here, so a partial update never resets a field that was left out. */
export const taskFields = z.object({
  title: z.string().trim().min(1, "Give the task a title.").max(MAX_TITLE),
  notes: z.string().max(MAX_NOTES),
  listId: id.describe("List to put the task in. New tasks go to the Inbox if this is left out."),
  priority: z.number().int().min(0).max(3).describe("0 none, 1 low, 2 medium, 3 high."),
  dueDate: calendarDate.nullable().describe("YYYY-MM-DD, or null for no due date."),
  dueTime: timeOfDay.nullable().describe("HH:MM in Dublin time, or null for an all-day task. Needs a due date."),
  reminderOffsetMin: z
    .number()
    .refine((n) => (REMINDER_OFFSETS as readonly number[]).includes(n), "Invalid reminder.")
    .nullable()
    .describe(
      "Reminder in minutes before the due time (09:00 for all-day tasks): 0, 15, 60 or 1440. null for none. Needs a due date.",
    ),
  recurrence: recurrenceRule
    .nullable()
    .describe(
      "How the task repeats, or null for not at all. Completing it adds the next one, counted from the due date. Without a due date it starts on the first day the rule falls on.",
    ),
  subtasks: z
    .array(subtaskInput)
    .max(MAX_SUBTASKS, `Use at most ${MAX_SUBTASKS} steps.`)
    .describe("The task's checklist, in order. This replaces the whole list: steps that are left out are removed."),
  energy: z
    .enum(ENERGY_LEVELS)
    .nullable()
    .describe("How much energy it takes: low, okay or high. A task saved without one is queued for Claude to tag (tag_energy)."),
  isAssignment: z.boolean().describe(`A college assignment: shown on Today with a countdown from ${ASSIGNMENT_DAYS} days before it's due.`),
  classModule: z
    .string()
    .trim()
    .max(100)
    .nullable()
    .describe("For an assignment: the class module it's for, its code (as in list_classes) or its title when it has no code."),
  bookId: id.nullable().describe("The book it's about (from list_media), or null for none. Completing the task then asks what he read, and the answer is kept with the book. The next one of a repeating task takes it over."),
});
export const taskCreateInput = taskFields.partial().required({ title: true });
export const taskUpdateInput = taskFields.partial();

export const quickAddText = z.string().trim().min(1, "Give the task a title.").max(300);

export type TaskInput = z.input<typeof taskCreateInput>;
export type TaskPatch = z.input<typeof taskUpdateInput>;
/** What a task shares with its series. Energy, the assignment fields and the book are the task's own. */
type TaskValues = Omit<z.output<typeof taskFields>, "recurrence" | "subtasks" | "energy" | "isAssignment" | "classModule" | "bookId">;
type TaskOwn = { energy: Energy | null; isAssignment: boolean; classModule: string | null; mediaId: number | null };

/** An assignment's module only means something while it's an assignment. */
function ownValues({ energy, isAssignment, classModule, mediaId }: TaskOwn): TaskOwn {
  return { energy, isAssignment, classModule: isAssignment ? classModule || null : null, mediaId };
}

/** A task without energy waits for Claude to tag it. */
function queueEnergyTag(taskId: number, energy: Energy | null): void {
  if (energy === null) queueJobRow("tag_energy", "tasks", taskId);
  else dismissOpenJobs("tasks", taskId, "Energy was set in the app.", "tag_energy");
}
type SubtaskInput = z.output<typeof subtaskInput>;

export type TaskFilter = {
  status?: "open" | "completed" | "all";
  listId?: number;
  dueFrom?: string;
  dueTo?: string;
  search?: string;
  limit?: number;
};

const notDeleted = isNull(tasks.deletedAt);
const isOpen = and(notDeleted, isNull(tasks.completedAt));
const isCompleted = and(notDeleted, isNotNull(tasks.completedAt));

const byDue = [
  asc(tasks.dueDate),
  sql`${tasks.dueTime} IS NULL`,
  asc(tasks.dueTime),
  desc(tasks.priority),
  asc(tasks.id),
];

const taskColumns = {
  id: tasks.id,
  listId: tasks.listId,
  listName: lists.name,
  title: tasks.title,
  notes: tasks.notes,
  priority: tasks.priority,
  dueDate: tasks.dueDate,
  dueTime: tasks.dueTime,
  reminderOffsetMin: tasks.reminderOffsetMin,
  completedAt: tasks.completedAt,
  recurrence: taskSeries.rule,
  energy: tasks.energy,
  isAssignment: tasks.isAssignment,
  classModule: tasks.classModule,
  mediaId: tasks.mediaId,
};

type TaskRow = { completedAt: Date | null; mediaId: number | null } & Omit<TaskItem, "completed" | "subtasks" | "images" | "splitQueued" | "book">;

function toItems(rows: TaskRow[]): TaskItem[] {
  if (rows.length === 0) return [];
  const steps = new Map<number, Subtask[]>();
  const found = getDb()
    .select()
    .from(subtasks)
    .where(and(isNull(subtasks.deletedAt), inArray(subtasks.taskId, rows.map((row) => row.id))))
    .orderBy(asc(subtasks.sortOrder), asc(subtasks.id))
    .all();
  for (const { taskId, id: stepId, title, done } of found) {
    steps.set(taskId, [...(steps.get(taskId) ?? []), { id: stepId, title, done }]);
  }
  const splitting = targetsWithOpenJob("split_task", "tasks", rows.map((row) => row.id));
  const books = bookRefs(rows.map((row) => row.mediaId));
  const images = imagesOfTasks(rows.map((row) => row.id));
  return rows.map(({ completedAt, mediaId, ...rest }) => ({
    ...rest,
    images: images.get(rest.id) ?? [],
    completed: completedAt !== null,
    subtasks: steps.get(rest.id) ?? [],
    splitQueued: splitting.has(rest.id),
    book: (mediaId !== null && books.get(mediaId)) || null,
  }));
}

function selectTasks() {
  return getDb()
    .select(taskColumns)
    .from(tasks)
    .innerJoin(lists, eq(lists.id, tasks.listId))
    .leftJoin(taskSeries, eq(taskSeries.id, tasks.seriesId));
}

function requireTask(taskId: number): Task {
  const row = getDb().select().from(tasks).where(and(eq(tasks.id, taskId), notDeleted)).get();
  if (!row) throw notFound("Unknown task.");
  return row;
}

function getTask(taskId: number): TaskItem {
  return toItems(selectTasks().where(eq(tasks.id, taskId)).all())[0];
}

function getSeries(seriesId: number): TaskSeries {
  return getDb().select().from(taskSeries).where(eq(taskSeries.id, seriesId)).get()!;
}

/** Replaces the checklist. Steps that are left out are soft deleted, like tasks. */
function saveSubtasks(taskId: number, steps: SubtaskInput[]): void {
  const db = getDb();
  const ofTask = and(eq(subtasks.taskId, taskId), isNull(subtasks.deletedAt));
  const existing = new Set(db.select({ id: subtasks.id }).from(subtasks).where(ofTask).all().map((row) => row.id));
  const kept = steps.flatMap((step) => (step.id === undefined ? [] : [step.id]));
  if (kept.some((stepId) => !existing.has(stepId))) throw notFound("Unknown step.");
  if (new Set(kept).size !== kept.length) throw invalid("Each step can only be listed once.");
  db.update(subtasks).set({ deletedAt: new Date() }).where(and(ofTask, notInArray(subtasks.id, kept))).run();
  steps.forEach(({ id: stepId, title, done }, sortOrder) => {
    if (stepId === undefined) db.insert(subtasks).values({ taskId, title, done, sortOrder }).run();
    else db.update(subtasks).set({ title, done, sortOrder }).where(eq(subtasks.id, stepId)).run();
  });
}

type SeriesValues = Omit<TaskValues, "dueDate">;

function startSeries(taskId: number, rule: Recurrence, { dueDate, ...values }: TaskValues): void {
  const db = getDb();
  const series = db.insert(taskSeries).values({ ...values, rule }).returning({ id: taskSeries.id }).get();
  db.update(tasks).set({ seriesId: series.id, seriesDate: dueDate }).where(eq(tasks.id, taskId)).run();
}

/** The tasks stay, but none of them repeats any more. */
function endSeries(seriesId: number): void {
  const db = getDb();
  db.update(tasks).set({ seriesId: null, seriesDate: null }).where(eq(tasks.seriesId, seriesId)).run();
  db.delete(taskSeries).where(eq(taskSeries.id, seriesId)).run();
}

/** Tasks of the same series for later dates. */
function laterInSeries(task: Task) {
  return getDb()
    .select({ id: tasks.id, completedAt: tasks.completedAt })
    .from(tasks)
    .where(and(notDeleted, eq(tasks.seriesId, task.seriesId!), gt(tasks.seriesDate, task.seriesDate!)))
    .all();
}

/** Adds the task that follows a completed one, with its pictures and its checklist unticked. null if there is nothing to add. */
function addNextInSeries(task: Task): TaskItem | null {
  if (task.seriesId === null || task.seriesDate === null || laterInSeries(task).length > 0) return null;
  const { rule, listId, title, notes, priority, dueTime, reminderOffsetMin } = getSeries(task.seriesId);
  const date = nextOccurrence(rule, task.seriesDate, currentDay());
  const own = ownValues(task);
  const next = getDb()
    .insert(tasks)
    .values({ listId, title, notes, priority, dueDate: date, dueTime, reminderOffsetMin, ...own, sortOrder: task.sortOrder, seriesId: task.seriesId, seriesDate: date })
    .returning({ id: tasks.id })
    .get();
  saveSubtasks(next.id, getTask(task.id).subtasks.map((step) => ({ title: step.title })));
  copyTaskImages(task.id, next.id);
  if (own.energy === null) queueEnergyTag(next.id, null);
  return getTask(next.id);
}

/** A due time or reminder only makes sense with a due date; clearing the date clears them. */
function checkDue<T extends Pick<TaskValues, "dueDate" | "dueTime" | "reminderOffsetMin">>(
  merged: T,
  given: TaskPatch,
): T {
  if (merged.dueDate !== null) return merged;
  if (given.dueTime != null || given.reminderOffsetMin != null) {
    throw invalid("A due time or reminder needs a due date.");
  }
  return { ...merged, dueTime: null, reminderOffsetMin: null };
}

function purgeDeletedTasks(): void {
  const db = getDb();
  const before = new Date(Date.now() - DELETED_TASK_TTL_MS);
  // What points at a purged task stays, without the link.
  const purged = db.select({ id: tasks.id }).from(tasks).where(lt(tasks.deletedAt, before));
  db.update(inboxItems).set({ taskId: null }).where(inArray(inboxItems.taskId, purged)).run();
  db.update(focusSessions).set({ taskId: null }).where(inArray(focusSessions.taskId, purged)).run();
  db.update(stuckLogs).set({ taskId: null }).where(inArray(stuckLogs.taskId, purged)).run();
  const keys = db.select({ key: taskImages.key }).from(taskImages).where(inArray(taskImages.taskId, purged)).all().map((row) => row.key);
  db.delete(tasks).where(lt(tasks.deletedAt, before)).run();
  void forgetFiles(keys);
  db.delete(subtasks).where(lt(subtasks.deletedAt, before)).run();
  const inUse = db.select({ id: tasks.seriesId }).from(tasks).where(isNotNull(tasks.seriesId));
  db.delete(taskSeries).where(notInArray(taskSeries.id, inUse)).run();
}

export function listTasks(filter: TaskFilter = {}): TaskItem[] {
  const { status = "open", listId, dueFrom, dueTo, search, limit = 100 } = filter;
  if (listId !== undefined) requireList(listId);
  const conditions: (SQL | undefined)[] = [
    status === "open" ? isOpen : status === "completed" ? isCompleted : notDeleted,
    listId === undefined ? undefined : eq(tasks.listId, listId),
    dueFrom === undefined ? undefined : gte(tasks.dueDate, dueFrom),
    dueTo === undefined ? undefined : lte(tasks.dueDate, dueTo),
    search ? sql`instr(lower(${tasks.title} || char(10) || ${tasks.notes}), lower(${search})) > 0` : undefined,
  ];
  return toItems(
    selectTasks()
      .where(and(...conditions))
      .orderBy(sql`${tasks.dueDate} IS NULL`, ...byDue)
      .limit(limit)
      .all(),
  );
}

/** Open tasks due today or earlier, earliest first. */
export function tasksDueBy(today: string): TaskItem[] {
  return toItems(selectTasks().where(and(isOpen, lte(tasks.dueDate, today))).orderBy(...byDue).all());
}

/** The day's tasks in due order: open ones due by then, and those ticked during it that were. */
export function tasksForDay(today: string, start: Date, end: Date): TaskItem[] {
  const doneInDay = and(gte(tasks.completedAt, start), lt(tasks.completedAt, end));
  return toItems(selectTasks().where(and(notDeleted, lte(tasks.dueDate, today), or(isNull(tasks.completedAt), doneInDay))).orderBy(...byDue).all());
}

/** The tasks with these ids, in this order. Deleted ones are left out. */
export function tasksByIds(ids: number[]): TaskItem[] {
  if (ids.length === 0) return [];
  const found = new Map(toItems(selectTasks().where(and(notDeleted, inArray(tasks.id, ids))).all()).map((task) => [task.id, task]));
  return ids.flatMap((taskId) => found.get(taskId) ?? []);
}

export function completionTimes(ids: number[]): Map<number, Date> {
  if (ids.length === 0) return new Map();
  const rows = getDb().select({ id: tasks.id, at: tasks.completedAt }).from(tasks).where(inArray(tasks.id, ids)).all();
  return new Map(rows.flatMap((row) => (row.at ? [[row.id, row.at] as const] : [])));
}

export type FinishedTask = { id: number; title: string; completedAt: Date };

/** Tasks ticked off between two moments, of every list or one, oldest first. */
export function finishedTasks(start: Date, end: Date, listId?: number): FinishedTask[] {
  return getDb()
    .select({ id: tasks.id, title: tasks.title, completedAt: tasks.completedAt })
    .from(tasks)
    .where(and(notDeleted, listId === undefined ? undefined : eq(tasks.listId, listId), gte(tasks.completedAt, start), lt(tasks.completedAt, end)))
    .orderBy(asc(tasks.completedAt), asc(tasks.id))
    .all()
    .map((task) => ({ ...task, completedAt: task.completedAt! }));
}

export function countUpcoming(today: string): number {
  return getDb().select({ value: count() }).from(tasks).where(and(isOpen, gt(tasks.dueDate, today))).get()!.value;
}

/** One of the Tasks screens, or null if the list doesn't exist. */
export function taskView(view: TaskView, today: string): { title: string; tasks: TaskItem[]; completed: TaskItem[] } | null {
  if (view.kind === "today") return { title: "Today", tasks: tasksDueBy(today), completed: [] };
  if (view.kind === "upcoming") {
    const upcoming = selectTasks().where(and(isOpen, gt(tasks.dueDate, today))).orderBy(...byDue).all();
    return { title: "Upcoming", tasks: toItems(upcoming), completed: [] };
  }
  const listId = view.kind === "inbox" ? inboxId() : view.listId;
  const list = getDb().select().from(lists).where(eq(lists.id, listId)).get();
  if (!list) return null;
  const inList = eq(tasks.listId, listId);
  return {
    title: list.name,
    tasks: toItems(selectTasks().where(and(isOpen, inList)).orderBy(asc(tasks.sortOrder), asc(tasks.id)).all()),
    completed: toItems(selectTasks().where(and(isCompleted, inList)).orderBy(desc(tasks.completedAt)).limit(50).all()),
  };
}

export function createTask(input: TaskInput): TaskItem {
  const { recurrence = null, subtasks: steps = [], energy = null, isAssignment = false, classModule = null, bookId = null, ...given } = defined(parseInput(taskCreateInput, input));
  if (bookId !== null) requireLinkable(bookId);
  const own = ownValues({ energy, isAssignment, classModule, mediaId: bookId });
  if (recurrence) given.dueDate ??= firstOccurrence(recurrence, currentDay());
  const values = checkDue(
    {
      notes: "",
      priority: 0,
      dueDate: null,
      dueTime: null,
      reminderOffsetMin: null,
      ...given,
      listId: given.listId ?? inboxId(),
    },
    given,
  );
  requireList(values.listId);

  return getDb().transaction((tx) => {
    const last =
      tx.select({ value: max(tasks.sortOrder) }).from(tasks).where(eq(tasks.listId, values.listId)).get()?.value ?? -1;
    const row = tx
      .insert(tasks)
      .values({ ...values, ...own, sortOrder: last + 1 })
      .returning({ id: tasks.id })
      .get();
    saveSubtasks(row.id, steps);
    if (recurrence) startSeries(row.id, recurrence, values);
    if (own.energy === null) queueEnergyTag(row.id, null);
    return getTask(row.id);
  });
}

/** Adds a task typed in one line, e.g. "Hand in essay fri 3pm #college !high". Anything not typed comes from the defaults. */
export function quickAddTask(text: string, defaults: { listId?: number; dueDate?: string | null } = {}): TaskItem {
  const { title, listId, understood, ...fields } = parseQuickAdd(parseInput(quickAddText, text), {
    now: new Date(),
    today: currentDay(),
    lists: listLists(),
    defaultDate: defaults.dueDate,
  });
  if (title === "" && understood !== "") throw invalid("Say what the task is as well as when.");
  return createTask({ ...fields, title, listId: listId ?? defaults.listId });
}

/** Adds every task or, if one is invalid, none of them. */
export function createTasks(inputs: TaskInput[]): TaskItem[] {
  if (inputs.length > MAX_BULK_TASKS) throw invalid(`Add at most ${MAX_BULK_TASKS} tasks at once.`);
  return getDb().transaction(() =>
    inputs.map((input, index) => {
      try {
        return createTask(input);
      } catch (error) {
        if (error instanceof ServiceError) throw new ServiceError(error.code, `Task ${index + 1}: ${error.message}`);
        throw error;
      }
    }),
  );
}

/**
 * Changes the given fields and leaves the others as they are. For a repeating task `scope` says
 * whether the ones after it change too; by default only a new rule does that. The checklist is
 * always this task's own, and the next one starts from it.
 */
export function updateTask(taskId: number, patch: TaskPatch, scope?: EditScope): TaskItem {
  const { recurrence, subtasks: steps, energy, isAssignment, classModule, bookId, ...changes } = defined(parseInput(taskUpdateInput, patch));
  const ownGiven = energy !== undefined || isAssignment !== undefined || classModule !== undefined || bookId !== undefined;
  if (Object.keys(changes).length === 0 && recurrence === undefined && steps === undefined && !ownGiven) throw invalid("Nothing to change.");

  const task = requireTask(taskId);
  const series = task.seriesId === null ? null : getSeries(task.seriesId);
  if (bookId !== undefined && bookId !== null && bookId !== task.mediaId) requireLinkable(bookId);
  const newRule = recurrence !== undefined && !sameRule(recurrence, series?.rule ?? null) ? recurrence : undefined;
  const forward = series !== null && (scope === "future" || newRule !== undefined);
  if (newRule !== undefined && series && scope === "this") throw invalid("A new repeat rule also changes the ones after this.");
  if (task.completedAt && (forward || newRule)) throw invalid("This one is done. Change the next one instead.");

  const { title, notes, listId, priority, dueDate, dueTime, reminderOffsetMin } = task;
  const before: TaskValues = { title, notes, listId, priority, dueDate, dueTime, reminderOffsetMin };
  const merged = { ...before, ...changes };
  if (newRule) merged.dueDate ??= firstOccurrence(newRule, currentDay());
  const values = checkDue(merged, changes);
  requireList(values.listId);

  const own = ownValues({
    energy: energy === undefined ? task.energy : energy,
    isAssignment: isAssignment ?? task.isAssignment,
    classModule: classModule === undefined ? task.classModule : classModule,
    mediaId: bookId === undefined ? task.mediaId : bookId,
  });

  return getDb().transaction((tx) => {
    tx.update(tasks)
      .set({ ...values, ...own, updatedAt: new Date() })
      .where(eq(tasks.id, taskId))
      .run();
    if (!task.completedAt) noteMove(taskId, task.dueDate, values.dueDate, currentDay());
    if (steps) saveSubtasks(taskId, steps);
    // Cleared by hand: Claude may tag it again. Set by hand: Claude needn't.
    if (energy !== undefined && energy !== task.energy && !task.completedAt) queueEnergyTag(taskId, energy);

    if (newRule && !series) startSeries(taskId, newRule, values);
    else if (series && forward) {
      if (newRule === null || values.dueDate === null) endSeries(series.id);
      else changeSeries(series, task, before, values, newRule);
    }
    return getTask(taskId);
  });
}

/** Passes on what changed in this task. Anything else keeps what the series had, not what just this one had. */
function changeSeries(series: TaskSeries, task: Task, before: TaskValues, after: TaskValues, newRule?: Recurrence): void {
  const changed = Object.fromEntries(
    Object.entries(after).filter(([key, value]) => key !== "dueDate" && value !== before[key as keyof TaskValues]),
  ) as Partial<SeriesValues>;
  const moved = after.dueDate !== before.dueDate;
  const rule = newRule ?? (moved ? followDate(series.rule, task.seriesDate, after.dueDate!) : series.rule);
  const db = getDb();
  db.update(taskSeries).set({ ...changed, rule }).where(eq(taskSeries.id, series.id)).run();
  if (moved || newRule) db.update(tasks).set({ seriesDate: after.dueDate }).where(eq(tasks.id, task.id)).run();
}

/** Completes a task. A repeating one adds the next, which is returned too. */
export function completeTask(taskId: number): { task: TaskItem; next: TaskItem | null } {
  return getDb().transaction((tx) => {
    const task = requireTask(taskId);
    if (task.completedAt) return { task: getTask(taskId), next: null };
    const now = new Date();
    tx.update(tasks).set({ completedAt: now, updatedAt: now }).where(eq(tasks.id, taskId)).run();
    dismissOpenJobs("tasks", taskId, "The task was completed.");
    const next = addNextInSeries(task);
    return { task: getTask(taskId), next };
  });
}

/** Reopens a task. If completing it had added the next one of its series, that one goes again. */
export function reopenTask(taskId: number): TaskItem {
  return getDb().transaction((tx) => {
    const task = requireTask(taskId);
    if (!task.completedAt) return getTask(taskId);
    const now = new Date();
    tx.update(tasks).set({ completedAt: null, updatedAt: now }).where(eq(tasks.id, taskId)).run();
    if (task.seriesId !== null) {
      const later = laterInSeries(task);
      if (later.length === 1 && !later[0].completedAt) {
        tx.update(tasks).set({ deletedAt: now }).where(eq(tasks.id, later[0].id)).run();
      }
    }
    return getTask(taskId);
  });
}

/** Moves the task to tomorrow (the app day after today), keeping its time and reminder. */
export function snoozeTask(taskId: number): void {
  getDb().transaction((tx) => {
    const task = tx.select({ dueDate: tasks.dueDate }).from(tasks).where(and(eq(tasks.id, taskId), isOpen)).get();
    if (!task) return;
    const today = currentDay();
    const dueDate = addDays(today, 1);
    tx.update(tasks).set({ dueDate, updatedAt: new Date() }).where(eq(tasks.id, taskId)).run();
    noteMove(taskId, task.dueDate, dueDate, today);
  });
}

/** ids: the list's open tasks in their new order. Tasks from other lists are ignored. */
export function reorderTasks(listId: number, ids: number[]): void {
  const order = parseInput(idList, ids);
  getDb().transaction((tx) => {
    order.forEach((taskId, index) => {
      tx.update(tasks)
        .set({ sortOrder: index })
        .where(and(eq(tasks.id, taskId), eq(tasks.listId, listId)))
        .run();
    });
  });
}

/** Soft delete: the task disappears everywhere but can be restored until it is purged. */
export function deleteTask(taskId: number): TaskItem {
  purgeDeletedTasks();
  requireTask(taskId);
  const item = getTask(taskId);
  getDb().transaction((tx) => {
    tx.update(tasks).set({ deletedAt: new Date() }).where(eq(tasks.id, taskId)).run();
    dismissOpenJobs("tasks", taskId, "The task was deleted.");
  });
  return item;
}

/** Adds steps after the ones the task has, e.g. Claude's split. */
export function appendSubtasks(taskId: number, titles: string[]): TaskItem {
  requireTask(taskId);
  const existing = getTask(taskId).subtasks;
  const steps = parseInput(taskFields.shape.subtasks, [...existing.map(({ id: stepId, title, done }) => ({ id: stepId, title, done })), ...titles.map((title) => ({ title }))]);
  getDb().transaction((tx) => {
    saveSubtasks(taskId, steps);
    tx.update(tasks).set({ updatedAt: new Date() }).where(eq(tasks.id, taskId)).run();
  });
  return getTask(taskId);
}

/** Open assignments due from today to ASSIGNMENT_DAYS days ahead, soonest first. */
export function upcomingAssignments(today: string): AssignmentItem[] {
  const rows = selectTasks()
    .where(and(isOpen, eq(tasks.isAssignment, true), gte(tasks.dueDate, today), lte(tasks.dueDate, addDays(today, ASSIGNMENT_DAYS))))
    .orderBy(...byDue)
    .all();
  return toItems(rows).map((task) => ({ task, daysLeft: daysBetween(today, task.dueDate!) }));
}

export function setEnergy(taskId: number, energy: Energy): TaskItem {
  requireTask(taskId);
  getDb().update(tasks).set({ energy, updatedAt: new Date() }).where(eq(tasks.id, taskId)).run();
  return getTask(taskId);
}

/** The task as the API shows it, or an error if it's gone. */
export function requireTaskItem(taskId: number): TaskItem {
  requireTask(taskId);
  return getTask(taskId);
}

/** Open and not deleted. */
export function isOpenTask(taskId: number): boolean {
  return getDb().select({ id: tasks.id }).from(tasks).where(and(eq(tasks.id, taskId), isOpen)).get() !== undefined;
}

export function restoreTask(taskId: number): void {
  const result = getDb().update(tasks).set({ deletedAt: null }).where(eq(tasks.id, taskId)).run();
  if (result.changes === 0) throw notFound("Too late to undo.");
}
