import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, apiTokens, habitLogs, habits, tasks } from "@/db/schema";
import { openApiDocument } from "@/server/api/openapi";
import { operations } from "@/server/api/operations";
import { GET as openApiRoute } from "@/app/api/v1/openapi.json/route";
import { revokeToken } from "@/server/services/tokens";
import { freshDb, newToken, rest } from "./helpers";

type OpenApi = {
  openapi: string;
  paths: Record<string, Record<string, {
    operationId: string;
    parameters: { name: string; in: string; required: boolean }[];
    requestBody?: { content: Record<"application/json", { schema: { required?: string[]; properties?: Record<string, unknown> } }> };
  }>>;
  components: { schemas: Record<string, unknown> };
};

let write: string;
let read: string;

beforeEach(() => {
  freshDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-13T12:00:00Z"));
  write = newToken("write");
  read = newToken("read");
});
afterEach(() => vi.useRealTimers());

const activity = () => getDb().select().from(activityLog).all();
const counts = () => ({
  habits: getDb().select().from(habits).all().length,
  tasks: getDb().select().from(tasks).all().length,
  logs: getDb().select().from(habitLogs).all().length,
  activity: activity().length,
});

describe("auth", () => {
  it("answers 401 for missing, malformed, wrong and revoked tokens", async () => {
    const revoked = newToken("write", "old");
    const id = getDb().select().from(apiTokens).all().find((t) => t.name === "old")!.id;
    revokeToken(id);
    const attempts: Record<string, string>[] = [
      {},
      { authorization: "Basic abc" },
      { authorization: "Bearer" },
      { authorization: "Bearer habit_nonsense" },
      { authorization: `Bearer ${revoked}` },
    ];
    for (const headers of attempts) {
      const r = await rest("GET", "/today", { headers });
      expect(r.status).toBe(401);
      expect(r.headers.get("www-authenticate")).toBe("Bearer");
      expect(r.body.error).toEqual({ code: expect.any(String), message: expect.any(String) });
    }
  });

  it("does not accept a session cookie alone", async () => {
    const r = await rest("GET", "/today", { headers: { cookie: "session=abc" } });
    expect(r.status).toBe(401);
  });

  it("lets a read token read but refuses every write and changes nothing", async () => {
    await rest("POST", "/habits", { token: write, body: { name: "h" } });
    await rest("POST", "/tasks", { token: write, body: { title: "t" } });
    const before = counts();
    const habitRows = JSON.stringify(getDb().select().from(habits).all());
    const taskRows = JSON.stringify(getDb().select().from(tasks).all());
    expect((await rest("GET", "/today", { token: read })).status).toBe(200);
    for (const op of operations.filter((o) => o.scope === "write")) {
      const path = op.path.replace("{id}", "1").replace("{date}", "2026-12-13");
      const r = await rest(op.method as "POST", path, { token: read, body: { name: "x", title: "x", value: 1, tasks: [{ title: "x" }] } });
      expect(r.status, op.name).toBe(403);
    }
    expect(counts()).toEqual(before);
    expect(JSON.stringify(getDb().select().from(habits).all())).toBe(habitRows);
    expect(JSON.stringify(getDb().select().from(tasks).all())).toBe(taskRows);
  });

  it("rate limits at the 121st request a minute, per token", async () => {
    for (let i = 0; i < 120; i++) expect((await rest("GET", "/lists", { token: read })).status).toBe(200);
    const limited = await rest("GET", "/lists", { token: read });
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await rest("GET", "/lists", { token: write })).status).toBe(200);
    vi.setSystemTime(new Date(Date.now() + 61_000));
    expect((await rest("GET", "/lists", { token: read })).status).toBe(200);
  });
});

describe("validation", () => {
  it("rejects bad bodies", async () => {
    expect((await rest("POST", "/tasks", { token: write, rawBody: "{nope" })).status).toBe(400);
    expect((await rest("POST", "/tasks", { token: write, rawBody: "[]" })).status).toBe(400);
    const unknown = await rest("POST", "/tasks", { token: write, body: { title: "x", due_date: "2026-12-20" } });
    expect(unknown.status).toBe(400);
    expect(unknown.body.error.message).toContain("due_date");
    const wrong = await rest("POST", "/tasks", { token: write, body: { title: "x", priority: "high" } });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.message).toContain("priority");
    expect(counts().tasks).toBe(0);
  });

  it("rejects bad ids and unknown things", async () => {
    expect((await rest("POST", "/tasks/abc/complete", { token: write })).status).toBe(400);
    expect((await rest("DELETE", "/tasks/abc", { token: write })).status).toBe(400);
    expect((await rest("POST", "/tasks/999/complete", { token: write })).status).toBe(404);
    expect((await rest("PATCH", "/habits/999", { token: write, body: { name: "x" } })).status).toBe(404);
    expect((await rest("GET", "/nothing", { token: write })).status).toBe(404);
  });

  it("answers 405 with Allow for the wrong method", async () => {
    const r = await rest("PUT", "/tasks", { token: write, body: {} });
    expect(r.status).toBe(405);
    expect(r.headers.get("allow")).toBe("GET, POST");
  });
});

describe("endpoints", () => {
  it("covers every operation", async () => {
    const t = write;
    expect((await rest("GET", "/lists", { token: t })).body.lists[0]).toMatchObject({ name: "Inbox", isInbox: true });

    const created = await rest("POST", "/habits", { token: t, body: { name: "Water", type: "count", target: 3 } });
    expect(created.status).toBe(200);
    const hid = created.body.habit.id;
    expect(created.body.habit).toMatchObject({ target: 3, schedule: "daily" });

    const patched = await rest("PATCH", `/habits/${hid}`, { token: t, body: { name: "Drink" } });
    expect(patched.body.habit).toMatchObject({ name: "Drink", type: "count", target: 3 });

    const logged = await rest("PUT", `/habits/${hid}/logs/2026-12-13`, { token: t, body: { value: 3 } });
    expect(logged.body).toMatchObject({ date: "2026-12-13", value: 3 });
    expect(logged.body.habit).toMatchObject({ doneToday: true, currentStreak: 1 });

    const today = await rest("GET", "/today", { token: t });
    expect(today.body.today).toBe("2026-12-13");
    expect(today.body.habits).toHaveLength(1);

    const archived = await rest("POST", `/habits/${hid}/archive`, { token: t });
    expect(archived.body.habit.archived).toBe(true);
    expect((await rest("GET", "/habits", { token: t })).body.habits).toHaveLength(0);
    expect((await rest("GET", "/habits?includeArchived=true", { token: t })).body.habits).toHaveLength(1);
    const back = await rest("POST", `/habits/${hid}/archive`, { token: t, body: { archived: false } });
    expect(back.body.habit.archived).toBe(false);

    const task = await rest("POST", "/tasks", { token: t, body: { title: "Milk", dueDate: "2026-12-13" } });
    const tid = task.body.task.id;
    expect(task.body.task.listName).toBe("Inbox");
    const bulk = await rest("POST", "/tasks/bulk", { token: t, body: { tasks: [{ title: "A" }, { title: "B" }] } });
    expect(bulk.body.tasks).toHaveLength(2);
    expect((await rest("PATCH", `/tasks/${tid}`, { token: t, body: { priority: 3 } })).body.task).toMatchObject({ priority: 3, title: "Milk" });
    expect((await rest("POST", `/tasks/${tid}/complete`, { token: t })).body.task.completed).toBe(true);
    expect((await rest("GET", "/tasks?status=all&limit=1", { token: t })).body.tasks).toHaveLength(1);
    expect((await rest("GET", "/tasks", { token: t })).body.tasks).toHaveLength(2);
    expect((await rest("GET", "/tasks?status=completed", { token: t })).body.tasks).toHaveLength(1);
    expect((await rest("GET", "/tasks?search=milk&status=all", { token: t })).body.tasks).toHaveLength(1);
    expect((await rest("POST", `/tasks/${tid}/reopen`, { token: t })).body.task.completed).toBe(false);
    const deleted = await rest("DELETE", `/tasks/${tid}`, { token: t });
    expect(deleted.body.task.id).toBe(tid);
    expect((await rest("GET", "/tasks?status=all", { token: t })).body.tasks).toHaveLength(2);
  });
});

describe("activity log", () => {
  it("logs each write once with source api and the token", async () => {
    const tokenId = getDb().select().from(apiTokens).all().find((x) => x.scope === "write")!.id;
    const h = (await rest("POST", "/habits", { token: write, body: { name: "Water" } })).body.habit.id;
    let rows = activity();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ source: "api", tokenId, action: "create", entity: "habit", entityId: h });
    expect(rows[0].summary).toContain("Water");

    const t = (await rest("POST", "/tasks", { token: write, body: { title: "Milk" } })).body.task.id;
    await rest("POST", `/tasks/${t}/complete`, { token: write });
    await rest("DELETE", `/tasks/${t}`, { token: write });
    await rest("PUT", `/habits/${h}/logs/2026-12-13`, { token: write, body: { value: 1 } });
    rows = activity();
    expect(rows.map((r) => [r.action, r.entity, r.entityId])).toEqual([
      ["create", "habit", h], ["create", "task", t], ["complete", "task", t], ["delete", "task", t], ["log", "habit", h],
    ]);
    expect(rows[2].summary).toBe("Completed task “Milk”");
    expect(rows[4].summary).toContain("Water");
    expect(rows[4].summary).toContain("13 Dec 2026");
  });

  it("logs nothing for reads and failed writes", async () => {
    await rest("GET", "/today", { token: write });
    await rest("GET", "/tasks", { token: read });
    await rest("POST", "/tasks", { token: write, body: { title: "" } });
    await rest("POST", "/tasks", { token: read, body: { title: "x" } });
    await rest("POST", "/tasks/999/complete", { token: write });
    await rest("POST", "/tasks/bulk", { token: write, body: { tasks: [{ title: "a" }, { title: "b", listId: 999 }] } });
    expect(activity()).toHaveLength(0);
    expect(counts().tasks).toBe(0);
  });

  it("logs a bulk add as one row without an entity id", async () => {
    await rest("POST", "/tasks/bulk", { token: write, body: { tasks: [{ title: "a" }, { title: "b" }] } });
    const rows = activity();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ source: "api", entity: "task", entityId: null, summary: "Added 2 tasks" });
  });
});

describe("no hard deletes", () => {
  it("keeps the habit, its logs and the task row", async () => {
    const h = (await rest("POST", "/habits", { token: write, body: { name: "a" } })).body.habit.id;
    await rest("PUT", `/habits/${h}/logs/2026-12-13`, { token: write, body: { value: 1 } });
    const t = (await rest("POST", "/tasks", { token: write, body: { title: "a" } })).body.task.id;
    await rest("POST", `/habits/${h}/archive`, { token: write });
    await rest("DELETE", `/tasks/${t}`, { token: write });
    expect(getDb().select().from(habits).all()).toHaveLength(1);
    expect(getDb().select().from(habits).all()[0].archivedAt).not.toBeNull();
    expect(getDb().select().from(habitLogs).all()).toHaveLength(1);
    const task = getDb().select().from(tasks).all();
    expect(task).toHaveLength(1);
    expect(task[0].deletedAt).not.toBeNull();
  });
});

describe("OpenAPI", () => {
  const doc = openApiDocument() as unknown as OpenApi;

  it("describes every operation", () => {
    expect(doc.openapi).toBe("3.1.0");
    for (const op of operations) {
      const entry = doc.paths[op.path]?.[op.method.toLowerCase()];
      expect(entry?.operationId, op.name).toBe(op.name);
      for (const [, name] of op.path.matchAll(/\{(\w+)\}/g)) {
        expect(entry.parameters.find((p: { name: string; in: string; required: boolean }) => p.name === name && p.in === "path")?.required).toBe(true);
        expect(entry.requestBody?.content["application/json"].schema.properties?.[name]).toBeUndefined();
      }
    }
  });

  it("requires only the name to create a habit", () => {
    const schema = doc.paths["/habits"].post.requestBody!.content["application/json"].schema;
    expect(schema.required).toEqual(["name"]);
  });

  it("is plain JSON with no $schema or unresolved $ref", () => {
    const text = JSON.stringify(doc);
    expect(JSON.parse(text)).toEqual(doc);
    expect(text).not.toContain('"$schema"');
    const refs = [...text.matchAll(/"\$ref":"([^"]+)"/g)].map((m) => m[1]);
    for (const ref of refs) {
      expect(ref).toMatch(/^#\/components\/schemas\/(\w+)$/);
      expect(doc.components.schemas[ref.split("/").pop()!]).toBeDefined();
    }
  });

  it("is served at /api/v1/openapi.json", async () => {
    expect((await openApiRoute().json()).openapi).toBe("3.1.0");
  });
});
