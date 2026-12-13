import { asc, eq, isNull, lt } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { templates, type TaskBlueprint } from "@/db/schema";
import { addDays } from "@/lib/day";
import { invalid, notFound, parseInput } from "./errors";
import { listLists } from "./lists";
import { currentDay } from "./settings";
import { createTask, DELETED_TASK_TTL_MS, taskFields, type TaskItem } from "./tasks";
import { calendarDate, id } from "./validation";

export type TemplateItem = { id: number; name: string; tasks: TaskBlueprint[] };

export const MAX_TEMPLATE_TASKS = 50;

export const blueprint = z.strictObject({
  title: taskFields.shape.title,
  offsetDays: z.number().int().min(0).max(365, "Use at most 365 days.").nullable().describe("Days after the start date. null for no due date."),
  dueTime: taskFields.shape.dueTime,
  listId: id.nullable().describe("null for the Inbox."),
  priority: taskFields.shape.priority,
}) satisfies z.ZodType<TaskBlueprint>;

const templateInput = z.object({
  name: z.string().trim().min(1, "Give the template a name.").max(60),
  tasks: z.array(blueprint).min(1, "Add at least one task.").max(MAX_TEMPLATE_TASKS, `Use at most ${MAX_TEMPLATE_TASKS} tasks.`),
});
export type TemplateInput = z.input<typeof templateInput>;

const notDeleted = isNull(templates.deletedAt);

function parseTemplate(input: TemplateInput): z.output<typeof templateInput> {
  const values = parseInput(templateInput, input);
  if (values.tasks.some((task) => task.dueTime !== null && task.offsetDays === null)) throw invalid("A time needs a day.");
  return values;
}

/** Templates by name. Tasks whose list has been deleted go to the Inbox. */
export function listTemplates(): TemplateItem[] {
  const listIds = new Set(listLists().map((list) => list.id));
  return getDb()
    .select({ id: templates.id, name: templates.name, tasks: templates.tasks })
    .from(templates)
    .where(notDeleted)
    .orderBy(asc(templates.name), asc(templates.id))
    .all()
    .map((template) => ({
      ...template,
      tasks: template.tasks.map((task) => ({ ...task, listId: task.listId !== null && listIds.has(task.listId) ? task.listId : null })),
    }));
}

function requireTemplate(templateId: number): TemplateItem {
  const template = listTemplates().find((item) => item.id === templateId);
  if (!template) throw notFound("Unknown template.");
  return template;
}

export function createTemplate(input: TemplateInput): void {
  getDb().insert(templates).values(parseTemplate(input)).run();
}

export function updateTemplate(templateId: number, input: TemplateInput): void {
  requireTemplate(templateId);
  getDb().update(templates).set(parseTemplate(input)).where(eq(templates.id, templateId)).run();
}

/** Soft delete, kept as long as deleted tasks are. */
export function deleteTemplate(templateId: number): void {
  requireTemplate(templateId);
  const db = getDb();
  db.delete(templates).where(lt(templates.deletedAt, new Date(Date.now() - DELETED_TASK_TTL_MS))).run();
  db.update(templates).set({ deletedAt: new Date() }).where(eq(templates.id, templateId)).run();
}

export function restoreTemplate(templateId: number): void {
  const result = getDb().update(templates).set({ deletedAt: null }).where(eq(templates.id, templateId)).run();
  if (result.changes === 0) throw notFound("Too late to undo.");
}

/** Adds the template's tasks, dated from the start date (today if left out). */
export function applyTemplate(templateId: number, startDate = currentDay()): { template: TemplateItem; tasks: TaskItem[] } {
  const start = parseInput(calendarDate, startDate);
  const template = requireTemplate(templateId);
  const tasks = getDb().transaction(() =>
    template.tasks.map(({ title, offsetDays, dueTime, listId, priority }) =>
      createTask({ title, priority, dueTime, listId: listId ?? undefined, dueDate: offsetDays === null ? null : addDays(start, offsetDays) }),
    ),
  );
  return { template, tasks };
}
