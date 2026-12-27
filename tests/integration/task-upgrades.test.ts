import { and, eq, isNull } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as calendarGet } from "@/app/cal/[file]/route";
import { getDb } from "@/db/client";
import { activityLog, settings, subtasks, taskSeries, tasks as tasksTable, templates as templatesTable, users } from "@/db/schema";
import * as lists from "@/server/services/lists";
import * as tasks from "@/server/services/tasks";
import * as templates from "@/server/services/templates";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

/** Sunday 13 December 2026, noon. */
beforeEach(() => {
  freshDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-13T12:00:00Z"));
});
afterEach(() => vi.useRealTimers());

const MONDAYS = { type: "weekdays" as const, weekdays: 1 };
const open = () => tasks.listTasks();
const weekly = (extra: Partial<tasks.TaskInput> = {}) =>
  tasks.createTask({ title: "Gym", dueDate: "2026-12-14", dueTime: "19:00", reminderOffsetMin: 60, priority: 2, notes: "Bring a towel", recurrence: MONDAYS, ...extra });

describe("repeating tasks", () => {
  it("completing one adds the next with the same details and an unticked checklist", () => {
    const task = weekly({ subtasks: [{ title: "Pack bag", done: true }, { title: "Fill bottle" }] });
    const { task: done, next } = tasks.completeTask(task.id);
    expect(done.completed).toBe(true);
    expect(next).toMatchObject({
      title: "Gym", notes: "Bring a towel", priority: 2, dueDate: "2026-12-21", dueTime: "19:00", reminderOffsetMin: 60,
      completed: false, recurrence: MONDAYS,
    });
    expect(next!.subtasks.map(({ title, done }) => ({ title, done }))).toEqual([{ title: "Pack bag", done: false }, { title: "Fill bottle", done: false }]);
    expect(open().map((t) => t.id)).toEqual([next!.id]);
  });

  it("completing twice doesn't add two", () => {
    const task = weekly();
    tasks.completeTask(task.id);
    expect(tasks.completeTask(task.id).next).toBeNull();
    expect(open()).toHaveLength(1);
  });

  it("skips missed dates but keeps today's", () => {
    const task = tasks.createTask({ title: "Water plants", dueDate: "2026-12-08", recurrence: { type: "daily" } });
    expect(tasks.completeTask(task.id).next?.dueDate).toBe("2026-12-13");
  });

  it("counts from the app's day after midnight", () => {
    const task = tasks.createTask({ title: "Water plants", dueDate: "2026-12-12", recurrence: { type: "daily" } });
    vi.setSystemTime(new Date("2026-12-14T01:30:00Z"));
    expect(tasks.completeTask(task.id).next?.dueDate).toBe("2026-12-13");
  });

  it("goes through a whole monthly series at month ends", () => {
    let task = tasks.createTask({ title: "Rent", dueDate: "2026-12-31", recurrence: { type: "monthly", day: 31 } });
    const dates: string[] = [];
    for (let i = 0; i < 3; i++) {
      task = tasks.completeTask(task.id).next!;
      dates.push(task.dueDate!);
    }
    expect(dates).toEqual(["2027-01-31", "2027-02-28", "2027-03-31"]);
  });

  it("starts on the first day the rule falls on when there is no date", () => {
    expect(tasks.createTask({ title: "Gym", dueTime: "19:00", recurrence: MONDAYS })).toMatchObject({ dueDate: "2026-12-14", dueTime: "19:00" });
  });

  it("reopening takes the next one away, and completing again adds one", () => {
    const task = weekly();
    tasks.completeTask(task.id);
    expect(tasks.reopenTask(task.id).completed).toBe(false);
    expect(open().map((t) => t.id)).toEqual([task.id]);
    expect(tasks.completeTask(task.id).next?.dueDate).toBe("2026-12-21");
    expect(open()).toHaveLength(1);
  });

  it("reopening an old one leaves the ones after it alone", () => {
    const first = weekly();
    const second = tasks.completeTask(first.id).next!;
    const third = tasks.completeTask(second.id).next!;
    tasks.reopenTask(first.id);
    expect(open().map((t) => t.id)).toEqual([first.id, third.id]);
    expect(tasks.completeTask(first.id).next).toBeNull();
  });

  it("changes just this one by default: the next goes back to the series", () => {
    const task = weekly();
    tasks.updateTask(task.id, { title: "Gym with Sam", dueDate: "2026-12-16", dueTime: "08:00" });
    expect(tasks.completeTask(task.id).next).toMatchObject({ title: "Gym", dueDate: "2026-12-21", dueTime: "19:00" });
  });

  it("moving to tomorrow is for just this one", () => {
    const task = weekly();
    vi.setSystemTime(new Date("2026-12-14T12:00:00Z"));
    tasks.snoozeTask(task.id);
    expect(tasks.completeTask(task.id).next?.dueDate).toBe("2026-12-21");
  });

  it("this and future passes on only what changed", () => {
    const task = weekly();
    tasks.updateTask(task.id, { title: "Gym with Sam" }, "this");
    tasks.updateTask(task.id, { title: "Gym with Sam", priority: 3, reminderOffsetMin: null }, "future");
    expect(tasks.completeTask(task.id).next).toMatchObject({ title: "Gym", priority: 3, reminderOffsetMin: null, dueTime: "19:00" });
  });

  it("this and future with a new date moves the weekday", () => {
    const task = weekly();
    expect(tasks.updateTask(task.id, { dueDate: "2026-12-16" }, "future").recurrence).toEqual({ type: "weekdays", weekdays: 4 });
    expect(tasks.completeTask(task.id).next?.dueDate).toBe("2026-12-23");
  });

  it("a new rule always applies to the ones after", () => {
    const task = weekly();
    expect(() => tasks.updateTask(task.id, { recurrence: { type: "daily" } }, "this")).toThrow("also changes the ones after this");
    tasks.updateTask(task.id, { recurrence: { type: "interval", days: 14 } });
    expect(tasks.completeTask(task.id).next?.dueDate).toBe("2026-12-28");
  });

  it("sending the same rule back counts as no change to it", () => {
    const task = weekly();
    tasks.updateTask(task.id, { title: "Once", recurrence: MONDAYS }, "this");
    expect(tasks.completeTask(task.id).next?.title).toBe("Gym");
  });

  it("stops when the rule or, for the future, the date is cleared", () => {
    const a = weekly();
    expect(tasks.updateTask(a.id, { recurrence: null }).recurrence).toBeNull();
    expect(tasks.completeTask(a.id).next).toBeNull();
    const b = weekly();
    expect(tasks.updateTask(b.id, { dueDate: null }, "future")).toMatchObject({ recurrence: null, dueDate: null, dueTime: null });
    expect(getDb().select().from(taskSeries).all()).toHaveLength(0);
  });

  it("a task can start to repeat later", () => {
    const task = tasks.createTask({ title: "Ring gran" });
    expect(tasks.updateTask(task.id, { recurrence: MONDAYS })).toMatchObject({ dueDate: "2026-12-14", recurrence: MONDAYS });
    expect(tasks.completeTask(task.id).next?.dueDate).toBe("2026-12-21");
  });

  it("a completed one can be edited but not the ones after it through it", () => {
    const task = weekly();
    tasks.completeTask(task.id);
    expect(tasks.updateTask(task.id, { notes: "45 minutes" }).notes).toBe("45 minutes");
    expect(() => tasks.updateTask(task.id, { notes: "x" }, "future")).toThrow("Change the next one instead");
    expect(() => tasks.updateTask(task.id, { recurrence: null })).toThrow("Change the next one instead");
  });

  it("deleting the open one ends it, and Undo brings it back", () => {
    const task = weekly();
    tasks.deleteTask(task.id);
    expect(open()).toHaveLength(0);
    tasks.restoreTask(task.id);
    expect(tasks.completeTask(task.id).next?.dueDate).toBe("2026-12-21");
  });

  it("follows its list into the Inbox when the list is deleted", () => {
    const list = lists.createList("College");
    const task = weekly({ listId: list.id });
    lists.deleteList(list.id);
    expect(tasks.completeTask(task.id).next?.listName).toBe("Inbox");
  });

  it("forgets a series once its last task has been purged", () => {
    tasks.deleteTask(weekly().id);
    vi.setSystemTime(new Date("2027-02-01T12:00:00Z"));
    tasks.deleteTask(tasks.createTask({ title: "Other" }).id);
    expect(getDb().select().from(taskSeries).all()).toHaveLength(0);
  });

  it("refuses rules that never fall on a day", () => {
    const make = (recurrence: unknown) => () => tasks.createTask({ title: "x", recurrence: recurrence as tasks.TaskInput["recurrence"] });
    expect(make({ type: "weekdays", weekdays: 0 })).toThrow("Pick at least one day.");
    expect(make({ type: "monthly", day: 32 })).toThrow("1 to 31");
    expect(make({ type: "interval", days: 0 })).toThrow("1 to 365");
  });
});

describe("checklists", () => {
  it("adds, renames, ticks, reorders and removes steps in one go", () => {
    const task = tasks.createTask({ title: "Move house", subtasks: [{ title: "Boxes" }, { title: "Van" }, { title: "Keys" }] });
    const [boxes, van, keys] = task.subtasks;
    const updated = tasks.updateTask(task.id, {
      subtasks: [{ id: keys.id, title: "Both keys" }, { id: boxes.id, title: "Boxes", done: true }, { title: "Post" }],
    });
    expect(updated.subtasks).toEqual([
      { id: keys.id, title: "Both keys", done: false },
      { id: boxes.id, title: "Boxes", done: true },
      { id: expect.any(Number), title: "Post", done: false },
    ]);
    // Removed steps are kept for a while, like deleted tasks.
    expect(getDb().select().from(subtasks).where(eq(subtasks.id, van.id)).get()?.deletedAt).toBeInstanceOf(Date);
    // Without `done` a step keeps its tick.
    expect(tasks.updateTask(task.id, { subtasks: [{ id: boxes.id, title: "Boxes" }] }).subtasks).toEqual([{ id: boxes.id, title: "Boxes", done: true }]);
  });

  it("refuses steps of another task and empty names, changing nothing", () => {
    const a = tasks.createTask({ title: "A", subtasks: [{ title: "a" }] });
    const b = tasks.createTask({ title: "B", subtasks: [{ title: "b" }] });
    expect(() => tasks.updateTask(a.id, { title: "Changed", subtasks: [{ id: b.subtasks[0].id, title: "stolen" }] })).toThrow("Unknown step.");
    expect(() => tasks.updateTask(a.id, { subtasks: [{ title: "  " }] })).toThrow("Give the step a name.");
    expect(tasks.listTasks()).toEqual([a, b]);
  });

  it("leaves the checklist alone when it isn't in the change", () => {
    const task = tasks.createTask({ title: "A", subtasks: [{ title: "a" }] });
    expect(tasks.updateTask(task.id, { title: "B" }).subtasks).toEqual(task.subtasks);
  });
});

describe("quick add", () => {
  it("adds what it understood, with the view's defaults for the rest", () => {
    const college = lists.createList("College");
    const home = lists.createList("Home");
    expect(tasks.quickAddTask("Hand in essay fri 3pm #college !high remind 1h")).toMatchObject({
      title: "Hand in essay", dueDate: "2026-12-18", dueTime: "15:00", listId: college.id, priority: 3, reminderOffsetMin: 60,
    });
    expect(tasks.quickAddTask("Pay rent", { listId: home.id, dueDate: "2026-12-14" })).toMatchObject({ listId: home.id, dueDate: "2026-12-14" });
    expect(tasks.quickAddTask("Gym every mon,wed 7pm")).toMatchObject({ title: "Gym", dueDate: "2026-12-14", dueTime: "19:00", recurrence: { type: "weekdays", weekdays: 5 } });
  });

  it("needs a title", () => {
    expect(() => tasks.quickAddTask("tomorrow 6pm")).toThrow("Say what the task is as well as when.");
    expect(() => tasks.quickAddTask("  ")).toThrow("Give the task a title.");
    expect(open()).toHaveLength(0);
  });
});

describe("templates", () => {
  const blueprint = (extra = {}) => ({ title: "Book venue", offsetDays: 0, dueTime: "09:00", listId: null, priority: 0, ...extra });

  it("adds its tasks dated from the start date", () => {
    const list = lists.createList("Work");
    templates.createTemplate({ name: " Event ", tasks: [blueprint({ listId: list.id, priority: 2 }), blueprint({ title: "Send invites", offsetDays: 3, dueTime: null }), blueprint({ title: "Ideas", offsetDays: null, dueTime: null })] });
    const [template] = templates.listTemplates();
    expect(template.name).toBe("Event");
    const added = templates.applyTemplate(template.id, "2026-12-30").tasks;
    expect(added.map(({ title, dueDate, dueTime, listName, priority }) => [title, dueDate, dueTime, listName, priority])).toEqual([
      ["Book venue", "2026-12-30", "09:00", "Work", 2],
      ["Send invites", "2027-01-02", null, "Inbox", 0],
      ["Ideas", null, null, "Inbox", 0],
    ]);
    expect(templates.applyTemplate(template.id).tasks[0].dueDate).toBe("2026-12-13");
  });

  it("uses the Inbox for a list that has gone", () => {
    const list = lists.createList("Work");
    templates.createTemplate({ name: "Event", tasks: [blueprint({ listId: list.id })] });
    lists.deleteList(list.id);
    const [template] = templates.listTemplates();
    expect(template.tasks[0].listId).toBeNull();
    expect(templates.applyTemplate(template.id).tasks[0].listName).toBe("Inbox");
  });

  it("updates, soft deletes and restores", () => {
    templates.createTemplate({ name: "Event", tasks: [blueprint()] });
    const { id } = templates.listTemplates()[0];
    templates.updateTemplate(id, { name: "Party", tasks: [blueprint({ title: "Cake" })] });
    expect(templates.listTemplates()).toEqual([{ id, name: "Party", tasks: [blueprint({ title: "Cake" })] }]);
    templates.deleteTemplate(id);
    expect(templates.listTemplates()).toEqual([]);
    expect(() => templates.applyTemplate(id)).toThrow("Unknown template.");
    expect(getDb().select().from(templatesTable).all()).toHaveLength(1);
    templates.restoreTemplate(id);
    expect(templates.listTemplates()).toHaveLength(1);
  });

  it("refuses an empty template and a time without a day", () => {
    expect(() => templates.createTemplate({ name: "x", tasks: [] })).toThrow("Add at least one task.");
    expect(() => templates.createTemplate({ name: "x", tasks: [blueprint({ offsetDays: null })] })).toThrow("A time needs a day.");
  });
});

describe("REST", () => {
  it("creates, edits with a scope and completes a repeating task with a checklist", async () => {
    const token = newToken("write");
    const created = await rest("POST", "/tasks", { token, body: { title: "Gym", recurrence: MONDAYS, subtasks: [{ title: "Pack bag" }] } });
    expect(created.status).toBe(200);
    expect(created.body.task).toMatchObject({ dueDate: "2026-12-14", recurrence: MONDAYS, subtasks: [{ title: "Pack bag", done: false }] });
    const { id } = created.body.task;
    expect((await rest("PATCH", `/tasks/${id}`, { token, body: { title: "Gym B", scope: "future" } })).status).toBe(200);
    const done = await rest("POST", `/tasks/${id}/complete`, { token });
    expect(done.body.next).toMatchObject({ title: "Gym B", dueDate: "2026-12-21" });
    const reopened = await rest("POST", `/tasks/${id}/reopen`, { token });
    expect(reopened.body.task.completed).toBe(false);
    expect((await rest("GET", "/tasks", { token })).body.tasks).toHaveLength(1);
  });

  it("refuses unknown fields inside a rule or a step", async () => {
    const token = newToken("write");
    for (const extra of [{ recurrence: { type: "daily", until: "2027-01-01" } }, { recurrence: { type: "yearly" } }, { subtasks: [{ title: "a", due: "x" }] }]) {
      expect((await rest("POST", "/tasks", { token, body: { title: "x", ...extra } })).status).toBe(400);
    }
  });

  it("quick adds and logs it; a read token can't", async () => {
    const added = await rest("POST", "/tasks/quick", { token: newToken("write"), body: { text: "Buy milk tomorrow !low" } });
    expect(added.body.task).toMatchObject({ title: "Buy milk", dueDate: "2026-12-14", priority: 1 });
    expect(getDb().select().from(activityLog).all()).toMatchObject([{ action: "create", summary: "Added task “Buy milk”" }]);
    expect((await rest("POST", "/tasks/quick", { token: newToken("read"), body: { text: "No" } })).status).toBe(403);
  });

  it("lists and applies templates", async () => {
    templates.createTemplate({ name: "Event", tasks: [{ title: "Book venue", offsetDays: 2, dueTime: null, listId: null, priority: 0 }] });
    const token = newToken("write");
    const [template] = (await rest("GET", "/templates", { token })).body.templates;
    const applied = await rest("POST", `/templates/${template.id}/apply`, { token, body: { startDate: "2027-02-27" } });
    expect(applied.body.tasks).toMatchObject([{ title: "Book venue", dueDate: "2027-03-01" }]);
    expect(getDb().select().from(activityLog).all()).toMatchObject([{ action: "apply", summary: "Added 1 task from “Event”" }]);
    expect((await rest("POST", "/templates/99/apply", { token, body: {} })).status).toBe(404);
  });

  it("describes the new routes and fields in OpenAPI", async () => {
    const { openApiDocument } = await import("@/server/api/openapi");
    const { paths } = openApiDocument();
    expect(Object.keys(paths)).toEqual(expect.arrayContaining(["/tasks/quick", "/templates", "/templates/{id}/apply"]));
    const body = JSON.stringify(paths["/tasks/{id}"].patch);
    for (const field of ["recurrence", "subtasks", "scope"]) expect(body).toContain(`"${field}"`);
  });
});

describe("MCP", () => {
  it("quick_add, list_templates and apply_template work as tools", async () => {
    templates.createTemplate({ name: "Event", tasks: [{ title: "Book venue", offsetDays: 0, dueTime: null, listId: null, priority: 0 }] });
    const client = await mcpClient(newToken("write"));
    const call = async (name: string, args: Record<string, unknown> = {}) =>
      JSON.parse(((await client.callTool({ name, arguments: args })).content as { text: string }[])[0].text);
    expect(await call("quick_add", { text: "Gym every mon 7pm" })).toMatchObject({ task: { title: "Gym", recurrence: MONDAYS, dueTime: "19:00" } });
    const { templates: found } = await call("list_templates");
    expect(await call("apply_template", { id: found[0].id })).toMatchObject({ tasks: [{ title: "Book venue", dueDate: "2026-12-13" }] });
    await client.close();
  });
});

describe("calendar feed", () => {
  it("has the next one only, never dates still to come", async () => {
    const user = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get();
    getDb().insert(settings).values({ userId: user.id, calendarToken: "feed-token" }).run();
    const task = weekly();
    const feed = async () => {
      const response = await calendarGet(new Request("http://localhost/cal/feed-token.ics"), { params: Promise.resolve({ file: "feed-token.ics" }) });
      return response.text();
    };
    expect((await feed()).match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(await feed()).not.toMatch(/^RRULE:FREQ=(?!YEARLY)/m);
    tasks.completeTask(task.id);
    const after = await feed();
    expect(after.match(/SUMMARY:.*/g)?.map((line) => line.trim())).toEqual(["SUMMARY:Gym"]);
    expect(after).toContain("20261221T190000");
    expect(getDb().select().from(tasksTable).where(and(isNull(tasksTable.deletedAt), isNull(tasksTable.completedAt))).all()).toHaveLength(1);
  });

  it("leaves out a task once it's done, and has the same event again if that is undone", async () => {
    const user = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get();
    getDb().insert(settings).values({ userId: user.id, calendarToken: "feed-token" }).run();
    const task = tasks.createTask({ title: "Dentist", dueDate: "2026-12-15", dueTime: "15:00", reminderOffsetMin: 15 });
    const feed = async () => (await calendarGet(new Request("http://localhost/cal/feed-token.ics"), { params: Promise.resolve({ file: "feed-token.ics" }) })).text();
    const uid = `UID:task-${task.id}@`;
    expect(await feed()).toContain(uid);
    expect(await feed()).toContain("BEGIN:VALARM");
    tasks.completeTask(task.id);
    expect(await feed()).not.toContain("BEGIN:VEVENT");
    tasks.reopenTask(task.id);
    expect(await feed()).toContain(uid);
  });
});
