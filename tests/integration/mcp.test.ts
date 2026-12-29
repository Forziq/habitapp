import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, apiTokens, tasks } from "@/db/schema";
import { operations } from "@/server/api/operations";
import { freshDb, mcpClient, mcpRaw, newToken } from "./helpers";

let write: string;
let read: string;

beforeEach(() => {
  freshDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-13T12:00:00Z"));
  vi.stubEnv("APP_URL", "https://habit.example.test");
  write = newToken("write");
  read = newToken("read");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const taskCount = () => getDb().select().from(tasks).all().length;
const text = (result: unknown) => (result as { content: { text: string }[] }).content[0].text;

describe("tools", () => {
  it("lists exactly the operations, with annotations and schemas", async () => {
    const client = await mcpClient(write);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(operations.map((o) => o.name).sort());
    const by = Object.fromEntries(tools.map((t) => [t.name, t]));
    expect(by.get_today.annotations?.readOnlyHint).toBe(true);
    expect(by.delete_task.annotations).toMatchObject({ destructiveHint: true });
    // Left out, the protocol takes it for false.
    expect(by.delete_task.annotations?.readOnlyHint).toBeUndefined();
    expect(by.add_task.annotations?.destructiveHint).toBe(false);
    for (const tool of tools) {
      expect(tool.description, tool.name).toBeTruthy();
      expect(tool.inputSchema.type, tool.name).toBe("object");
    }
  });

  it("add_task returns the task, stores it and logs it as mcp", async () => {
    const client = await mcpClient(write);
    const result = await client.callTool({ name: "add_task", arguments: { title: "Milk" } });
    expect(result.isError).toBeFalsy();
    const parsed = JSON.parse(text(result));
    expect(parsed.task).toMatchObject({ title: "Milk", listName: "Inbox" });
    expect(taskCount()).toBe(1);
    const rows = getDb().select().from(activityLog).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ source: "mcp", action: "create", entity: "task", entityId: parsed.task.id });
    const tokenId = getDb().select().from(apiTokens).all().find((t) => t.scope === "write")!.id;
    expect(rows[0].tokenId).toBe(tokenId);
  });

  it("gives a read token only the read tools and refuses writes", async () => {
    const client = await mcpClient(read);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(operations.filter((o) => o.scope === "read").map((o) => o.name).sort());
    let refused = false;
    try {
      const result = await client.callTool({ name: "add_task", arguments: { title: "x" } });
      refused = result.isError === true;
    } catch {
      refused = true;
    }
    expect(refused).toBe(true);
    expect(taskCount()).toBe(0);
  });

  it("reports service errors as isError", async () => {
    const client = await mcpClient(write);
    const result = await client.callTool({ name: "complete_task", arguments: { id: 999 } });
    expect(result.isError).toBe(true);
    expect(text(result)).toBe("Unknown task.");
  });

  it("refuses unknown arguments and writes nothing", async () => {
    const client = await mcpClient(write);
    let failed = false;
    try {
      const result = await client.callTool({ name: "add_task", arguments: { title: "x", due_date: "2026-12-20" } });
      failed = result.isError === true;
    } catch {
      failed = true;
    }
    expect(failed).toBe(true);
    expect(taskCount()).toBe(0);
    expect(getDb().select().from(activityLog).all()).toHaveLength(0);
  });
});

describe("transport rules", () => {
  it("answers 401 without a token", async () => {
    expect((await mcpRaw("POST")).status).toBe(401);
  });

  it("refuses a foreign Origin and accepts the app's own", async () => {
    const auth = { authorization: `Bearer ${write}` };
    expect((await mcpRaw("POST", { ...auth, origin: "https://evil.example.test" })).status).toBe(403);
    expect((await mcpRaw("POST", { ...auth, origin: "https://habit.example.test" })).status).toBe(200);
  });

  it("answers 405 to GET and DELETE", async () => {
    for (const method of ["GET", "DELETE"] as const) {
      const r = await mcpRaw(method);
      expect(r.status).toBe(405);
      expect(r.headers.get("allow")).toBe("POST");
    }
  });
});
