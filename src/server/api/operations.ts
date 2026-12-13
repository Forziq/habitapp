// Every API operation, defined once. The REST routes, the OpenAPI document and the
// MCP tools are all generated from this list, so adding an entry adds it to all three.
import { z } from "zod";
import { getDb } from "@/db/client";
import type { Activity, ApiToken } from "@/db/schema";
import { recordActivity } from "@/server/services/activity";
import { invalid, ServiceError } from "@/server/services/errors";
import { habitHistory } from "@/server/services/habit-stats";
import * as habits from "@/server/services/habits";
import * as lists from "@/server/services/lists";
import { search } from "@/server/services/search";
import { changeOwnerSettings, currentDay, currentWeekStart, settingsFields, settingsInput } from "@/server/services/settings";
import * as tasks from "@/server/services/tasks";
import { applyTemplate, blueprint, listTemplates, type TemplateItem } from "@/server/services/templates";
import { getToday } from "@/server/services/today";
import { calendarDate, id } from "@/server/services/validation";

export type Caller = { token: ApiToken; source: Activity["source"] };
type LogEntry = Pick<Activity, "action" | "entity" | "entityId" | "summary">;

type Definition<I extends z.ZodObject, O extends z.ZodType> = {
  /** Also the MCP tool name. */
  name: string;
  title: string;
  description: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Under /api/v1. Names in braces are taken from the input. */
  path: string;
  /** The action removes or hides something. */
  destructive?: boolean;
  /** Doing it twice is the same as doing it once. */
  idempotent?: boolean;
  /** Path, query and body fields together. */
  input: I;
  output: O;
  run: (input: z.output<I>) => z.output<O>;
  /** The activity log entry. Operations with one are writes, the others are read-only. */
  log?: (output: z.output<O>, input: z.output<I>) => LogEntry;
};

export type Operation = Omit<Definition<z.ZodObject, z.ZodType>, "run" | "log"> & {
  scope: ApiToken["scope"];
  /** Checks the scope and the input, runs the service and logs a write, all or nothing. */
  call: (input: unknown, caller: Caller) => unknown;
};

function operation<I extends z.ZodObject, O extends z.ZodType>({ run, log, ...rest }: Definition<I, O>): Operation {
  return {
    ...rest,
    scope: log ? "write" : "read",
    call(raw, { token, source }) {
      if (log && token.scope !== "write") throw new ServiceError("forbidden", "This token is read-only.");
      const parsed = rest.input.safeParse(raw);
      if (!parsed.success) throw invalid(describeIssue(parsed.error.issues[0]));
      const input = parsed.data;
      if (!log) return run(input);
      return getDb().transaction(() => {
        const output = run(input);
        recordActivity({ source, tokenId: token.id, ...log(output, input) });
        return output;
      });
    },
  };
}

function describeIssue(issue: z.core.$ZodIssue): string {
  return issue.path.length ? `${issue.path.join(".")}: ${issue.message}` : issue.message;
}

const habitOutput = z.object({
  id,
  name: z.string(),
  emoji: z.string(),
  type: z.enum(["check", "count"]),
  target: z.number().int(),
  unit: z.string().nullable(),
  schedule: z.enum(["daily", "weekdays"]),
  weekdays: z.number().int(),
  reminderTime: z.string().nullable(),
  archived: z.boolean(),
  todayValue: z.number().int(),
  doneToday: z.boolean(),
  scheduledToday: z.boolean(),
  currentStreak: z.number().int(),
  bestStreak: z.number().int(),
}) satisfies z.ZodType<habits.HabitSummary>;

const taskOutput = z.object({
  id,
  listId: id,
  listName: z.string(),
  title: z.string(),
  notes: z.string(),
  priority: z.number().int(),
  dueDate: z.string().nullable(),
  dueTime: z.string().nullable(),
  reminderOffsetMin: z.number().int().nullable(),
  completed: z.boolean(),
  recurrence: tasks.recurrenceRule.nullable(),
  subtasks: z.array(z.object({ id, title: z.string(), done: z.boolean() })),
}) satisfies z.ZodType<tasks.TaskItem>;

const templateOutput = z.object({ id, name: z.string(), tasks: z.array(blueprint) }) satisfies z.ZodType<TemplateItem>;

const listOutput = z.object({
  id,
  name: z.string(),
  isInbox: z.boolean(),
  openCount: z.number().int(),
}) satisfies z.ZodType<lists.ListItem>;

const oneHabit = z.object({ habit: habitOutput });
const oneTask = z.object({ task: taskOutput });
const manyTasks = z.object({ tasks: z.array(taskOutput) });
const oneSettings = z.object({ settings: settingsFields });
const byId = z.strictObject({ id });

const dayLabel = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function habitLog(action: string, verb: string) {
  return ({ habit }: z.output<typeof oneHabit>): LogEntry => ({
    action,
    entity: "habit",
    entityId: habit.id,
    summary: `${verb} habit “${habit.name}”`,
  });
}

function taskLog(action: string, verb: string) {
  return ({ task }: z.output<typeof oneTask>): LogEntry => ({
    action,
    entity: "task",
    entityId: task.id,
    summary: `${verb} task “${task.title}”`,
  });
}

export const operations: Operation[] = [
  operation({
    name: "get_today",
    title: "Get today",
    description:
      "Today's date in the app, the habits scheduled for today with their progress, and the open tasks that are overdue or due today. The app's day can end after midnight, so take today's date from here.",
    method: "GET",
    path: "/today",
    input: z.strictObject({}),
    output: z.object({
      today: calendarDate,
      habits: z.array(habitOutput),
      overdue: z.array(taskOutput),
      dueToday: z.array(taskOutput),
    }),
    run: () => getToday(currentDay()),
  }),
  operation({
    name: "search",
    title: "Search",
    description: "Find active habits, open tasks (title and notes) and lists that contain some text. At most 8 of each.",
    method: "GET",
    path: "/search",
    input: z.strictObject({ q: z.string().trim().min(1).max(200).describe("Text to look for, upper or lower case.") }),
    output: z.object({
      habits: z.array(z.object({ id, name: z.string() })),
      tasks: z.array(z.object({ id, title: z.string(), listId: id, listName: z.string(), dueDate: z.string().nullable() })),
      lists: z.array(z.object({ id, name: z.string(), isInbox: z.boolean() })),
    }),
    run: ({ q }) => search(q),
  }),
  operation({
    name: "list_habits",
    title: "List habits",
    description: "All habits with today's value and streaks.",
    method: "GET",
    path: "/habits",
    input: z.strictObject({ includeArchived: z.boolean().default(false) }),
    output: z.object({ habits: z.array(habitOutput) }),
    run: ({ includeArchived }) => ({ habits: habits.listHabits().filter((h) => includeArchived || !h.archived) }),
  }),
  operation({
    name: "get_habit_stats",
    title: "Get habit stats",
    description:
      "One habit's figures and its last 30 days: completion over 30 days, average value a day, times done, and each day's value. A day is done, part (a count under its target), missed, or off (not due).",
    method: "GET",
    path: "/habits/{id}/stats",
    input: byId,
    output: z.object({
      habit: habitOutput,
      since: z.string().describe("The first day that counts."),
      last30: z.object({ done: z.number().int(), due: z.number().int(), percent: z.number().int().nullable() }),
      average: z.number().nullable(),
      timesDone: z.number().int(),
      days: z.array(z.object({ date: z.string(), value: z.number().int(), scheduled: z.boolean(), state: z.enum(["done", "part", "missed", "off"]) })),
    }),
    run: ({ id: habitId }) => {
      const { habit, since, last30, average, timesDone, days } = habitHistory(habitId, currentDay(), currentWeekStart());
      return { habit, since, last30, average, timesDone, days };
    },
  }),
  operation({
    name: "create_habit",
    title: "Create habit",
    description: "Create a habit. Only the name is required: the default is a daily habit that is either done or not.",
    method: "POST",
    path: "/habits",
    input: habits.habitCreateInput.strict(),
    output: oneHabit,
    run: (input) => ({ habit: habits.createHabit(input) }),
    log: habitLog("create", "Created"),
  }),
  operation({
    name: "update_habit",
    title: "Update habit",
    description: "Change a habit. Fields that are left out stay as they are.",
    method: "PATCH",
    path: "/habits/{id}",
    idempotent: true,
    input: habits.habitUpdateInput.extend({ id }).strict(),
    output: oneHabit,
    run: ({ id: habitId, ...patch }) => ({ habit: habits.updateHabit(habitId, patch) }),
    log: habitLog("update", "Changed"),
  }),
  operation({
    name: "archive_habit",
    title: "Archive habit",
    description: "Hide a habit but keep its history. Set archived to false to bring it back.",
    method: "POST",
    path: "/habits/{id}/archive",
    destructive: true,
    idempotent: true,
    input: z.strictObject({ id, archived: z.boolean().default(true) }),
    output: oneHabit,
    run: ({ id: habitId, archived }) => ({ habit: habits.setHabitArchived(habitId, archived) }),
    log: (output, { archived }) =>
      archived ? habitLog("archive", "Archived")(output) : habitLog("unarchive", "Restored")(output),
  }),
  operation({
    name: "log_habit",
    title: "Log habit",
    description:
      "Set a habit's value for a day, replacing any earlier value. Tick habits: 1 is done, 0 clears it. Count habits: the day's total, not an amount to add.",
    method: "PUT",
    path: "/habits/{id}/logs/{date}",
    idempotent: true,
    input: z.strictObject({
      id,
      date: calendarDate.optional().describe("YYYY-MM-DD, today if left out. Future days are refused."),
      value: habits.habitLogValue,
    }),
    output: z.object({ habit: habitOutput, date: calendarDate, value: z.number().int() }),
    run: ({ id: habitId, date = currentDay(), value }) => ({
      habit: habits.setHabitLog(habitId, date, value),
      date,
      value,
    }),
    log: ({ habit, date, value }) => ({
      action: "log",
      entity: "habit",
      entityId: habit.id,
      summary: `Set “${habit.name}” to ${value} for ${dayLabel.format(new Date(`${date}T00:00:00Z`))}`,
    }),
  }),
  operation({
    name: "list_tasks",
    title: "List tasks",
    description:
      "Tasks matching every given filter, earliest due date first and tasks without a date last. Open tasks only, unless status says otherwise.",
    method: "GET",
    path: "/tasks",
    input: z.strictObject({
      status: z.enum(["open", "completed", "all"]).default("open"),
      listId: id.optional(),
      dueFrom: calendarDate.optional().describe("Due on or after this date, YYYY-MM-DD."),
      dueTo: calendarDate.optional().describe("Due on or before this date, YYYY-MM-DD."),
      search: z.string().trim().min(1).max(200).optional().describe("Text in the title or notes."),
      limit: z.number().int().min(1).max(500).default(100),
    }),
    output: manyTasks,
    run: (filter) => ({ tasks: tasks.listTasks(filter) }),
  }),
  operation({
    name: "add_task",
    title: "Add task",
    description: "Add a task. Only the title is required.",
    method: "POST",
    path: "/tasks",
    input: tasks.taskCreateInput.strict(),
    output: oneTask,
    run: (input) => ({ task: tasks.createTask(input) }),
    log: taskLog("create", "Added"),
  }),
  operation({
    name: "quick_add",
    title: "Quick add",
    description:
      "Add a task from one line of plain English, the way the app's quick-add bar does. Understands dates and times (fri 3pm, tomorrow, 18 Dec, in 2 hours), !high, !med or !low, #list, remind 15m, 1h or 1d, and repeats (every day, every mon,wed, every 2 weeks, monthly). What's left is the title. For exact values use add_task.",
    method: "POST",
    path: "/tasks/quick",
    input: z.strictObject({ text: tasks.quickAddText.describe("For example: Hand in essay fri 3pm #college !high remind 1h") }),
    output: oneTask,
    run: ({ text }) => ({ task: tasks.quickAddTask(text) }),
    log: taskLog("create", "Added"),
  }),
  operation({
    name: "bulk_add_tasks",
    title: "Add several tasks",
    description: `Add up to ${tasks.MAX_BULK_TASKS} tasks at once. If one is invalid, none are added.`,
    method: "POST",
    path: "/tasks/bulk",
    input: z.strictObject({ tasks: z.array(tasks.taskCreateInput.strict()).min(1).max(tasks.MAX_BULK_TASKS) }),
    output: manyTasks,
    run: (input) => ({ tasks: tasks.createTasks(input.tasks) }),
    log: ({ tasks: added }) => ({
      action: "import",
      entity: "task",
      entityId: null,
      summary: added.length === 1 ? "Added 1 task" : `Added ${added.length} tasks`,
    }),
  }),
  operation({
    name: "update_task",
    title: "Update task",
    description:
      "Change a task. Fields that are left out stay as they are. Clearing the due date also clears the time and reminder. For a repeating task, scope says whether the ones after it change too.",
    method: "PATCH",
    path: "/tasks/{id}",
    idempotent: true,
    input: tasks.taskUpdateInput
      .extend({
        id,
        scope: tasks.editScope
          .optional()
          .describe("For repeating tasks: this changes just this one, future also the ones after it. this if left out, except that a new recurrence always applies to both."),
      })
      .strict(),
    output: oneTask,
    run: ({ id: taskId, scope, ...patch }) => ({ task: tasks.updateTask(taskId, patch, scope) }),
    log: taskLog("update", "Changed"),
  }),
  operation({
    name: "complete_task",
    title: "Complete task",
    description: "Mark a task as done. If it repeats, the next one is added and returned as next.",
    method: "POST",
    path: "/tasks/{id}/complete",
    idempotent: true,
    input: byId,
    output: oneTask.extend({ next: taskOutput.nullable().describe("The next one of a repeating task.") }),
    run: ({ id: taskId }) => tasks.completeTask(taskId),
    log: taskLog("complete", "Completed"),
  }),
  operation({
    name: "reopen_task",
    title: "Reopen task",
    description: "Mark a completed task as not done. If completing it had added the next one of a repeating task, that one is removed again.",
    method: "POST",
    path: "/tasks/{id}/reopen",
    idempotent: true,
    input: byId,
    output: oneTask,
    run: ({ id: taskId }) => ({ task: tasks.reopenTask(taskId) }),
    log: taskLog("reopen", "Reopened"),
  }),
  operation({
    name: "delete_task",
    title: "Delete task",
    description: "Delete a task. It disappears from the app; the row is kept for 30 days before it is removed for good.",
    method: "DELETE",
    path: "/tasks/{id}",
    destructive: true,
    input: byId,
    output: oneTask,
    run: ({ id: taskId }) => ({ task: tasks.deleteTask(taskId) }),
    log: taskLog("delete", "Deleted"),
  }),
  operation({
    name: "list_templates",
    title: "List templates",
    description: "Templates: sets of tasks that are added together, each dated a number of days after the start date.",
    method: "GET",
    path: "/templates",
    input: z.strictObject({}),
    output: z.object({ templates: z.array(templateOutput) }),
    run: () => ({ templates: listTemplates() }),
  }),
  operation({
    name: "apply_template",
    title: "Use a template",
    description: "Add all of a template's tasks, dated from a start date.",
    method: "POST",
    path: "/templates/{id}/apply",
    input: z.strictObject({ id, startDate: calendarDate.optional().describe("YYYY-MM-DD, today if left out.") }),
    output: z.object({ template: templateOutput, tasks: z.array(taskOutput) }),
    run: ({ id: templateId, startDate }) => applyTemplate(templateId, startDate),
    log: ({ template, tasks: added }) => ({
      action: "apply",
      entity: "task",
      entityId: null,
      summary: `Added ${added.length === 1 ? "1 task" : `${added.length} tasks`} from “${template.name}”`,
    }),
  }),
  operation({
    name: "list_lists",
    title: "List task lists",
    description: "The task lists with their ids and number of open tasks. The Inbox is always first.",
    method: "GET",
    path: "/lists",
    input: z.strictObject({}),
    output: z.object({ lists: z.array(listOutput) }),
    run: () => ({ lists: lists.listLists() }),
  }),
  operation({
    name: "get_settings",
    title: "Get settings",
    description: "The app's settings: day end, summaries, theme, accent, motion and first day of the week.",
    method: "GET",
    path: "/settings",
    input: z.strictObject({}),
    output: oneSettings,
    run: () => ({ settings: changeOwnerSettings() }),
  }),
  operation({
    name: "update_settings",
    title: "Update settings",
    description: "Change the app's settings. Fields that are left out stay as they are.",
    method: "PATCH",
    path: "/settings",
    idempotent: true,
    input: settingsInput.strict(),
    output: oneSettings,
    run: (input) => ({ settings: changeOwnerSettings(input) }),
    log: (_, input) => ({
      action: "update",
      entity: "settings",
      entityId: null,
      summary: `Changed settings: ${Object.keys(input).join(", ") || "nothing"}`,
    }),
  }),
];
