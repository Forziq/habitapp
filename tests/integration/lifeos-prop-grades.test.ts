import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, settings, users } from "@/db/schema";
import { createClass } from "@/server/services/classes";
import * as grades from "@/server/services/grades";
import * as prop from "@/server/services/prop-firms";
import * as tasks from "@/server/services/tasks";
import * as trading from "@/server/services/trading";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

/** A Wednesday afternoon. */
const NOW = new Date("2026-12-23T15:00:00Z");
const RULES: prop.PropInput = {
  firm: "Example Funding", stage: "evaluation", size: "50,000", target: "3000", dailyLoss: "1000", drawdown: "2000", drawdownKind: "end_of_day", floorStops: "50000",
  consistencyPercent: null, payoutDates: ["2027-02-01", "2027-01-04", "2027-01-04"], startedOn: "2026-12-21", dayStartsAt: "23:00",
};
let accountId: number;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  freshDb();
  const { id: userId } = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get();
  getDb().insert(settings).values({ userId }).run();
  accountId = trading.addListItem({ kind: "account", name: "Combine 50K" }).id;
  return () => void vi.useRealTimers();
});

const log = (entryAt: string, exitAt: string | null, pnl: string | null, more: Partial<trading.TradeInput> = {}) =>
  trading.createTrade({ instrument: "MES", direction: "long", accountId, entryAt, exitAt, entryPrice: "6000", size: 1, pnl, fees: "10", kind: "live", ...more });
const status = () => prop.listPropAccounts()[0];

describe("a prop firm account", () => {
  it("follows its own trades: after fees, by the firm's day, and from the day it started", () => {
    prop.savePropRules(accountId, RULES);
    log("2026-12-18 15:00", "2026-12-18 15:30", "900");
    log("2026-12-21 15:00", "2026-12-21 15:30", "510");
    // Closed after 23:00: that's Wednesday for the firm.
    log("2026-12-22 22:30", "2026-12-22 23:30", "-290");
    log("2026-12-23 14:35", "2026-12-23 14:50", "-90");
    log("2026-12-23 14:55", null, null);
    log("2026-12-23 14:00", "2026-12-23 14:10", "-5000", { kind: "backtest" });
    log("2026-12-23 14:00", "2026-12-23 14:10", "-5000", { accountId: null });
    trading.deleteTrade(log("2026-12-23 14:00", "2026-12-23 14:10", "-5000").id);
    expect(status()).toMatchObject({
      today: "2026-12-23", nextPayout: "2027-01-04", payoutDates: ["2027-01-04", "2027-02-01"], unfinished: 1,
      status: { profit: 100_00, today: -400_00, daysTraded: 2, daily: { left: 600_00 }, drawdown: { floor: 48_500_00, left: 1_600_00 }, broken: null },
    });
  });

  it("starts a new daily limit when the firm's day does", () => {
    prop.savePropRules(accountId, RULES);
    log("2026-12-23 14:35", "2026-12-23 14:50", "-390");
    expect(status().status.daily!.left).toBe(600_00);
    vi.setSystemTime(new Date("2026-12-23T23:00:00Z"));
    expect(status()).toMatchObject({ today: "2026-12-24", status: { today: 0, daily: { left: 1_000_00 } } });
  });

  it("refuses rules that can't be right", () => {
    const wrong = (change: Partial<prop.PropInput>) => () => prop.savePropRules(accountId, { ...RULES, ...change });
    expect(wrong({ drawdown: "50000" })).toThrow("smaller than the account");
    expect(wrong({ floorStops: "47000" })).toThrow("can't stop there");
    expect(wrong({ size: "0" })).toThrow("above 0");
    expect(wrong({ consistencyPercent: 101 })).toThrow("1 to 100");
    expect(() => prop.savePropRules(999, RULES)).toThrow("Unknown trading account");
    prop.savePropRules(accountId, { ...RULES, drawdownKind: "static" });
    expect(status().rules.floorStopsMinor).toBeNull();
  });

  it("can lose its rules and get them back, and hides with an archived account", () => {
    prop.savePropRules(accountId, RULES);
    prop.removePropRules(accountId);
    expect(prop.getTradingAccount(accountId).prop).toBeNull();
    prop.removePropRules(accountId, false);
    expect(prop.getTradingAccount(accountId).prop?.firm).toBe("Example Funding");
    trading.archiveListItem("account", accountId, true);
    expect(prop.listPropAccounts()).toEqual([]);
  });

  it("is on Today on trading days, until the account is lost", () => {
    prop.savePropRules(accountId, RULES);
    expect(prop.propToday()).toHaveLength(1);
    expect(prop.propToday(new Date("2026-12-26T12:00:00Z"))).toEqual([]);
    // Sunday evening is the firm's Monday.
    expect(prop.propToday(new Date("2026-12-27T23:30:00Z"))).toHaveLength(1);
    log("2026-12-22 15:00", "2026-12-22 15:30", "-2100");
    expect(status().status.broken).toEqual({ rule: "drawdown", day: "2026-12-22" });
    expect(prop.propToday()).toEqual([]);
  });

  it("is told to Claude and over REST, unless trading is switched off for Claude", async () => {
    prop.savePropRules(accountId, { ...RULES, consistencyPercent: 50 });
    log("2026-12-23 14:35", "2026-12-23 14:50", "-390");
    const token = newToken("read");
    const { status: code, body } = await rest("GET", "/trading/prop-accounts", { token });
    expect(code).toBe(200);
    expect(body.accounts).toMatchObject([{ accountId, firm: "Example Funding", balance: "49600.00", roomToday: { left: "600.00", rule: "daily_loss" }, drawdown: { floor: "48000.00", left: "1600.00" }, target: { percent: 0 } }]);
    const client = await mcpClient(token);
    const answer = await client.callTool({ name: "get_prop_status", arguments: {} });
    expect(JSON.parse((answer.content as { text: string }[])[0].text)).toEqual(body);
    getDb().update(settings).set({ claudeModulesOff: ["trading"] }).run();
    expect((await client.callTool({ name: "get_prop_status", arguments: {} })).isError).toBe(true);
  });
});

describe("grades", () => {
  beforeEach(() => {
    const week = { weekday: "monday", start: "09:00", end: "11:00", validFrom: "2026-09-14" } as const;
    createClass({ ...week, title: "Databases", moduleCode: "CMPU2007" });
    createClass({ ...week, title: "Databases", moduleCode: "CMPU2007", kind: "lab", weekday: "tuesday" });
    createClass({ ...week, title: "Statistics", start: "12:00", end: "13:00" });
    createClass({ ...week, title: "Study group", kind: "other", start: "14:00", end: "15:00" });
  });
  const add = (name: string, weight: string, mark: string | null, module = "CMPU2007") => grades.createAssessment({ module, name, weight, mark }).id;

  it("takes its modules from the classes, once each and without the study group", () => {
    expect(grades.listGrades().map(({ key, title, state }) => [key, title, state])).toEqual([["CMPU2007", "Databases", "nothing_yet"], ["Statistics", "Statistics", "nothing_yet"]]);
    add("Essay", "40", "34/50", "statistics");
    expect(grades.listGrades()[0]).toMatchObject({ key: "Statistics", average: 68_00, target: 40_00 });
  });

  it("works out what the exam needs for the target", () => {
    add("Lab exam", "40", "65");
    add("Exam", "60", null);
    grades.setGradeTarget("Databases", "60");
    expect(grades.getGrades("cmpu2007")).toMatchObject({ average: 65_00, needed: 56_70, state: "open" });
  });

  it("keeps the weights within 100% and the names apart", () => {
    const labs = add("Labs", "40", "65");
    expect(() => add("labs", "10", null)).toThrow("already has");
    expect(() => add("Exam", "61", null)).toThrow("There's 60% left");
    grades.updateAssessment(labs, { name: "Labs", weight: "100", mark: null });
    expect(() => add("Exam", "1", null)).toThrow("already come to 100%");
    expect(() => add("Exam", "0", null)).toThrow("above 0");
    expect(() => grades.setGradeTarget("CMPU2007", "120")).toThrow("0 to 100");
  });

  it("gives a deleted one back, if there's still room", () => {
    const labs = add("Labs", "60", "65");
    grades.deleteAssessment(labs);
    expect(grades.getGrades("CMPU2007").assessments).toEqual([]);
    grades.restoreAssessment(labs);
    expect(grades.getGrades("CMPU2007").assessments).toHaveLength(1);
    grades.deleteAssessment(labs);
    add("Exam", "50", null);
    expect(() => grades.restoreAssessment(labs)).toThrow("more than 100%");
  });

  it("takes marks from Claude: a known name, a new one with its weight, and logs them", async () => {
    add("Exam", "60", null);
    const client = await mcpClient(newToken("write"));
    const call = async (args: Record<string, unknown>) => {
      const answer = await client.callTool({ name: "add_assessment_mark", arguments: args });
      return { isError: answer.isError, text: (answer.content as { text: string }[])[0].text };
    };
    expect(await call({ module: "Databases", assessment: "Labs", mark: 70 })).toMatchObject({ isError: true, text: expect.stringContaining("Give its weight") });
    expect(JSON.parse((await call({ module: "Databases", assessment: "Labs", mark: 70, weight: 40 })).text).module).toMatchObject({ average: "70%", neededInTheRest: "20%", targetName: "Pass" });
    expect(JSON.parse((await call({ module: "CMPU2007", assessment: "exam", mark: "45/60" })).text)).toMatchObject({ assessment: { name: "Exam", weight: "60%", mark: "75%" }, module: { state: "reached", neededInTheRest: null } });
    expect(getDb().select().from(activityLog).all().map(({ entity, summary }) => [entity, summary])).toEqual([["grade", "Labs in Databases: 70%"], ["grade", "Exam in Databases: 75%"]]);
  });

  it("takes a module's split from Claude without marks, and marks later", async () => {
    const client = await mcpClient(newToken("write"));
    const call = async (name: string, args: Record<string, unknown>) => {
      const answer = await client.callTool({ name, arguments: args });
      const text = (answer.content as { text: string }[])[0].text;
      return answer.isError ? { error: text } : JSON.parse(text);
    };
    const first = await call("set_assessments", { module: "CMPU2007", assessments: [{ name: "Labs", weight: 30 }, { name: "Test", weight: 20, dueDate: "2027-02-10" }] });
    expect(first).toMatchObject({ total: "50%", stillMissing: "50%", kept: [], withoutTask: ["Test"], module: { average: null, neededInTheRest: "40%" } });
    expect((await call("add_assessment_mark", { module: "CMPU2007", assessment: "Labs", mark: 80 })).module).toMatchObject({ average: "80%" });
    // Sent again without the labs: they have a mark, so they stay and still count.
    expect((await call("set_assessments", { module: "CMPU2007", assessments: [{ name: "Exam", weight: 80 }] })).error).toContain("110%, which is over 100%. “Labs” (30%) has a mark");
    const second = await call("set_assessments", { module: "CMPU2007", assessments: [{ name: "test", weight: 20 }, { name: "Exam", weight: 50, dueDate: "2027-05-12" }], addTasks: true });
    expect(second).toMatchObject({ total: "100%", stillMissing: null, kept: ["Labs"], withoutTask: [] });
    expect(second.module.assessments.map((one: { name: string; dueDate: string | null; mark: string | null }) => [one.name, one.dueDate, one.mark])).toEqual([["Labs", null, "80%"], ["test", "2027-02-10", null], ["Exam", "2027-05-12", null]]);
    expect(tasks.listTasks({ limit: 10 }).map(({ title, dueDate, isAssignment, classModule }) => [title, dueDate, isAssignment, classModule])).toEqual([["test", "2027-02-10", true, "CMPU2007"], ["Exam", "2027-05-12", true, "CMPU2007"]]);
    const third = await call("set_assessments", { module: "CMPU2007", assessments: [{ name: "Exam", weight: 100, dueDate: "2027-05-14" }], addTasks: true, dropMarked: true });
    expect(third.module).toMatchObject({ average: null, assessments: [{ name: "Exam" }] });
    // The task goes along with the date, and there is still one.
    expect(tasks.listTasks({ limit: 10 }).map(({ title, dueDate }) => [title, dueDate])).toEqual([["test", "2027-02-10"], ["Exam", "2027-05-14"]]);
    expect((await call("set_assessments", { module: "CMPU2007", assessments: [{ name: "A", weight: 10 }, { name: "a", weight: 10 }] })).error).toContain("same name");
  });

  it("makes a task for one with a date when he asks, and leaves a task he moved himself alone", () => {
    const essay = grades.createAssessment({ module: "CMPU2007", name: "Essay", weight: "40", mark: null, dueDate: "2027-02-10", addTask: true }).id;
    const [task] = tasks.listTasks({ limit: 10 });
    expect(grades.getGrades("CMPU2007").assessments[0]).toMatchObject({ dueDate: "2027-02-10", taskId: task.id });
    tasks.updateTask(task.id, { dueDate: "2027-02-08" });
    grades.updateAssessment(essay, { name: "Essay", weight: "40", mark: null, dueDate: "2027-02-12" });
    expect(tasks.listTasks({ limit: 10 })[0].dueDate).toBe("2027-02-08");
    tasks.deleteTask(task.id);
    expect(grades.getGrades("CMPU2007").assessments[0].taskId).toBeNull();
    expect(() => grades.updateAssessment(essay, { name: "Essay", weight: "40", mark: null, dueDate: null, addTask: true })).toThrow("a date first");
  });

  it("answers over REST, one module or all, and only writes with a writing token", async () => {
    const token = newToken("read");
    expect((await rest("GET", "/grades", { token })).body.modules).toHaveLength(2);
    expect((await rest("GET", "/grades?module=statistics", { token })).body.modules).toMatchObject([{ module: "Statistics", average: null, neededInTheRest: "40%" }]);
    expect((await rest("GET", "/grades?module=nope", { token })).status).toBe(404);
    expect((await rest("POST", "/grades/marks", { token, body: { module: "Statistics", assessment: "Test", weight: 20, mark: 50 } })).status).toBe(403);
    const said = await rest("POST", "/grades/marks", { token: newToken("write"), body: { module: "Statistics", assessment: "Test", weight: 20, mark: 50 }, headers: { accept: "text/plain" } });
    expect(said.body).toBe("Test: 50%. Statistics is at 50% so far.");
  });
});
