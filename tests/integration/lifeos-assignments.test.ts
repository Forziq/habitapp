import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { aiJobs, settings, users } from "@/db/schema";
import { completeTask, createTask, updateTask, upcomingAssignments } from "@/server/services/tasks";
import { getToday } from "@/server/services/today";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

const TODAY = "2026-12-16";

beforeEach(() => {
  freshDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  // A Wednesday, noon in Dublin (GMT).
  vi.setSystemTime(new Date("2026-12-16T12:00:00Z"));
  const { id: userId } = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get();
  getDb().insert(settings).values({ userId }).run();
});
afterEach(() => vi.useRealTimers());

describe("assignments", () => {
  it("shows open ones due in the next 14 days with the days left", () => {
    const essay = createTask({ title: "Essay", dueDate: "2026-12-18", isAssignment: true, classModule: "CMPU2007" });
    createTask({ title: "Far off", dueDate: "2026-12-31", isAssignment: true });
    createTask({ title: "Not one", dueDate: "2026-12-18" });
    const report = createTask({ title: "Report", dueDate: "2026-12-30", isAssignment: true });
    expect(upcomingAssignments(TODAY).map(({ task, daysLeft }) => [task.title, task.classModule, daysLeft])).toEqual([
      ["Essay", "CMPU2007", 2],
      ["Report", null, 14],
    ]);
    completeTask(report.id);
    expect(getToday(TODAY).assignments.map((a) => a.task.id)).toEqual([essay.id]);
  });

  it("drops the module when it stops being an assignment", () => {
    const task = createTask({ title: "Lab", isAssignment: true, classModule: "CMPU2007" });
    expect(updateTask(task.id, { isAssignment: false })).toMatchObject({ isAssignment: false, classModule: null });
  });
});

describe("what went in December 2026", () => {
  it("is on no tool or address, and a new task queues nothing for Claude", async () => {
    const { tools } = await (await mcpClient(newToken("write"))).listTools();
    const names = tools.map((tool) => tool.name);
    expect(names.filter((name) => /focus|now_task|energy|journal|mood|stuck|ai_status|solana_import|old_screenshot/.test(name))).toEqual([]);
    const token = newToken("read");
    for (const path of ["/focus", "/energy", "/journal", "/ai-status", "/solana/import"]) expect((await rest("GET", path, { token })).status, path).toBe(404);
    createTask({ title: "Essay" });
    expect(getDb().select().from(aiJobs).all()).toEqual([]);
    expect((await rest("POST", "/tasks", { token: newToken("write"), body: { title: "Gym", energy: "high" } })).status).toBe(400);
  });
});
