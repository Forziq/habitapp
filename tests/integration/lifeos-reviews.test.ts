import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, energyLog, reviews as reviewTable, settings, taskMoves, tasks as taskTable, users } from "@/db/schema";
import { createClass } from "@/server/services/classes";
import * as goals from "@/server/services/goals";
import * as habits from "@/server/services/habits";
import { syncHealth } from "@/server/services/health";
import { createList } from "@/server/services/lists";
import { addMedia } from "@/server/services/media-items";
import * as money from "@/server/services/money";
import * as reviews from "@/server/services/reviews";
import { setClaudeAccess, updateSettings } from "@/server/services/settings";
import { logStuck } from "@/server/services/stuck";
import * as tasks from "@/server/services/tasks";
import * as trading from "@/server/services/trading";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

/** A Sunday evening: the week of 21 December is the one to review. */
const NOW = new Date("2026-12-27T19:30:00Z");
const WEEK = "2026-12-21";
let userId: number;

const at = (iso: string) => vi.setSystemTime(new Date(iso));
/** Runs something as if it were that day at noon. */
function on<T>(date: string, run: () => T): T {
  at(`${date}T12:00:00Z`);
  const result = run();
  vi.setSystemTime(NOW);
  return result;
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  freshDb();
  userId = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get().id;
  getDb().insert(settings).values({ userId }).run();
  return () => void vi.useRealTimers();
});

const tick = (id: number, ...dates: string[]) => dates.forEach((date) => habits.setHabitLog(id, date, 1));
const december = (...days: number[]) => days.map((day) => `2026-12-${String(day).padStart(2, "0")}`);
const trade = (day: string, pnl: string, more: Partial<trading.TradeInput> = {}) =>
  trading.createTrade({ instrument: "MES", direction: "long", entryAt: `${day} 15:00`, exitAt: `${day} 15:30`, entryPrice: "6000", size: 1, pnl, fees: "0", kind: "paper", ...more });

describe("the week's review", () => {
  it("sets habits against the week before, and leaves today open", () => {
    const read = on("2026-12-14", () => habits.createHabit({ name: "Read" }).id);
    const run = on("2026-12-14", () => habits.createHabit({ name: "Run", schedule: "weekly", perWeek: 2 }).id);
    tick(read, ...december(14, 15, 16, 17, 18, 19, 20, 21, 22, 23));
    tick(run, ...december(15, 22, 24));
    const { from, to, habits: part } = reviews.weekReview();
    expect([from, to]).toEqual([WEEK, "2026-12-27"]);
    // Read: 3 of 6, today isn't over. Run: 2 of 2.
    expect(part).toMatchObject({ done: 5, due: 8, percent: 63, change: 63 - 89 });
    expect(part!.slipping.map(({ name, percent, before }) => [name, percent, before])).toEqual([["Read", 50, 100]]);
    expect(part!.best.map(({ name }) => name)).toEqual(["Run"]);
    expect(part!.days.map(({ done, due }) => `${done}/${due}`)).toEqual(["1/1", "1/1", "1/1", "0/1", "0/1", "0/1", "0/0"]);
  });

  it("takes streaks and runs as they were when the week ended", () => {
    const read = on("2026-12-01", () => habits.createHabit({ name: "Read" }).id);
    const phone = on("2026-12-01", () => habits.createHabit({ name: "No phone", type: "quit" }).id);
    tick(read, ...december(10, 11, 12, 13, 14, 15));
    habits.logSlip(phone, { at: "2026-12-10T20:00:00Z" });
    habits.logSlip(phone, { at: "2026-12-16T20:00:00Z" });
    const { habits: part } = reviews.weekReview("2026-12-09");
    expect(part!.habits[0]).toMatchObject({ streak: 4, done: 4, due: 7 });
    expect(part!.quit).toEqual([{ id: phone, name: "No phone", current: 3, best: 9, slips: 1 }]);
    tick(read, "2026-12-07");
    expect(reviews.weekReview("2026-12-02").habits!.habits[0].streak).toBe(0);
  });

  it("leaves out habits archived before the week was over, and those added after it", () => {
    const old = on("2026-12-01", () => habits.createHabit({ name: "Old" }).id);
    on("2026-12-18", () => habits.setHabitArchived(old, true));
    habits.createHabit({ name: "New" });
    expect(reviews.weekReview("2026-12-08").habits!.habits.map(({ name }) => name)).toEqual(["Old"]);
    expect(reviews.weekReview("2026-12-15").habits).toBeNull();
  });

  it("counts tasks done, overdue and carried over, the way they stood at the end of the week", () => {
    const [done, late, moved, open] = on("2026-12-14", () => tasks.createTasks([
      { title: "Done", dueDate: "2026-12-16" },
      { title: "Late", dueDate: "2026-12-17" },
      { title: "Moved", dueDate: "2026-12-18" },
      { title: "No date" },
    ]));
    // The database's own clock isn't the test's.
    getDb().update(taskTable).set({ createdAt: new Date("2026-12-14T12:00:00Z") }).run();
    on("2026-12-16", () => tasks.completeTask(done.id));
    on("2026-12-18", () => tasks.updateTask(moved.id, { dueDate: "2026-12-22" }));
    on("2026-12-23", () => tasks.updateTask(late.id, { dueDate: "2026-12-30" }));
    on("2026-12-24", () => tasks.completeTask(open.id));
    const before = reviews.weekReview("2026-12-14").tasks;
    expect(before).toMatchObject({ done: 1, planned: null });
    expect(before.days[2]).toEqual({ date: "2026-12-16", done: 1 });
    expect(before.overdue).toMatchObject([{ id: late.id, dueDate: "2026-12-17" }]);
    expect(before.carriedOver.map(({ id }) => id)).toEqual([moved.id]);
    const week = reviews.weekReview().tasks;
    expect(week.done).toBe(1);
    expect(week.overdue.map(({ id }) => id)).toEqual([moved.id]);
    expect(week.carriedOver.map(({ id }) => id)).toEqual([late.id]);
  });

  it("lists what next week holds, and what has no day yet", () => {
    createClass({ title: "Statistics", weekday: "monday", start: "10:00", end: "11:00" });
    const [late, none, there, essay] = tasks.createTasks([
      { title: "Late", dueDate: "2026-12-20" },
      { title: "No date" },
      { title: "There already", dueDate: "2026-12-29" },
      { title: "Essay", dueDate: "2026-12-30", isAssignment: true },
    ]);
    const { next } = reviews.weekReview();
    expect(next).toMatchObject({ from: "2026-12-28", to: "2027-01-03", open: true });
    expect(next.days[0].classes).toEqual([{ title: "Statistics", start: "10:00" }]);
    expect(next.days[1].tasks.map(({ id }) => id)).toEqual([there.id]);
    expect(next.days[2].tasks.map(({ id }) => id)).toEqual([essay.id]);
    expect(next.toPlace.map(({ id }) => id)).toEqual([late.id, none.id]);
    expect(reviews.weekReview("2026-12-07").next.open).toBe(false);
  });

  it("finds weekdays that keep being missed and tasks that keep being put off", () => {
    const read = on("2026-11-30", () => habits.createHabit({ name: "Read" }).id);
    for (let day = 1; day <= 27; day++) if (![3, 10, 24].includes(day)) tick(read, ...december(day));
    const { id } = on("2026-12-14", () => tasks.createTask({ title: "Call the bank", dueDate: "2026-12-14" }));
    for (const day of ["2026-12-14", "2026-12-15", "2026-12-16"]) on(day, () => tasks.snoozeTask(id));
    expect(reviews.weekReview().patterns.map(({ title, detail }) => `${title} (${detail})`)).toEqual(["Read: missed on Thursdays (3 of the last 4)", "Put off 3 times (Call the bank)"]);
    tasks.completeTask(id);
    expect(reviews.weekReview().patterns).toHaveLength(1);
  });

  it("refuses a week that hasn't come yet, and works with nothing logged", () => {
    expect(() => reviews.weekReview("2026-12-28")).toThrow("hasn't come yet");
    expect(reviews.weekReview()).toMatchObject({ habits: null, trading: [], patterns: [], tasks: { done: 0, overdue: [], carriedOver: [], planned: null } });
  });
});

describe("when a due task is moved", () => {
  const moves = () => getDb().select({ from: taskMoves.fromDate, to: taskMoves.toDate }).from(taskMoves).all();

  it("is noted only if it was due by then and goes later, and taken back with an undo", () => {
    const { id } = tasks.createTask({ title: "A", dueDate: "2026-12-27" });
    tasks.updateTask(id, { title: "B" });
    expect(moves()).toEqual([]);
    tasks.updateTask(id, { dueDate: "2026-12-29" });
    expect(moves()).toEqual([{ from: "2026-12-27", to: "2026-12-29" }]);
    // Not due yet: moving it on is planning.
    tasks.updateTask(id, { dueDate: "2026-12-31" });
    tasks.updateTask(id, { dueDate: "2026-12-29" });
    expect(moves()).toHaveLength(1);
    tasks.updateTask(id, { dueDate: "2026-12-27" });
    expect(moves()).toEqual([]);
    tasks.updateTask(id, { dueDate: null });
    expect(moves()).toEqual([]);
  });
});

describe("saving a week", () => {
  it("moves the tasks, marks the week as reviewed and counts them a week later", () => {
    const [one, two] = tasks.createTasks([{ title: "One", dueDate: "2026-12-26" }, { title: "Two" }]);
    expect(reviews.dueWeek()).toBe(WEEK);
    const saved = reviews.saveReview({ week: "2026-12-27", tasks: [{ id: one.id, date: "2026-12-28" }, { id: two.id, date: "2026-12-30" }] });
    expect(saved).toMatchObject({ kind: "week", period: WEEK, plan: [{ taskId: one.id, date: "2026-12-28" }, { taskId: two.id, date: "2026-12-30" }] });
    expect(tasks.requireTaskItem(two.id).dueDate).toBe("2026-12-30");
    expect(reviews.dueWeek()).toBeNull();
    // Again: the one named moves, the other stays planned.
    reviews.saveReview({ week: WEEK, tasks: [{ id: one.id, date: "2026-12-29" }] });
    expect(getDb().select().from(reviewTable).all()).toHaveLength(1);
    expect(reviews.weekReview().saved!.plan).toEqual([{ taskId: two.id, date: "2026-12-30" }, { taskId: one.id, date: "2026-12-29" }]);
    at("2026-12-29T12:00:00Z");
    tasks.completeTask(one.id);
    at("2027-01-03T20:00:00Z");
    expect(reviews.weekReview()).toMatchObject({ from: "2026-12-28", tasks: { planned: { done: 1, total: 2 } } });
  });

  it("refuses other days, tasks that are done and an assignment's deadline, and then changes nothing", () => {
    const [one, essay, done] = tasks.createTasks([{ title: "One" }, { title: "Essay", dueDate: "2026-12-30", isAssignment: true }, { title: "Done" }]);
    tasks.completeTask(done.id);
    const save = (id: number, date: string) => () => reviews.saveReview({ week: WEEK, tasks: [{ id: one.id, date: "2026-12-28" }, { id, date }] });
    expect(save(one.id, "2027-01-04")).toThrow("Choose a day from 2026-12-28 to 2027-01-03.");
    expect(save(essay.id, "2027-01-02")).toThrow("its date is the deadline");
    expect(save(done.id, "2026-12-28")).toThrow("is done already");
    expect(save(999, "2026-12-28")).toThrow("Unknown task");
    expect(() => reviews.saveReview({ week: "2026-12-14", tasks: [{ id: one.id, date: "2026-12-22" }] })).toThrow("That day is over.");
    expect(tasks.requireTaskItem(one.id).dueDate).toBeNull();
    expect(getDb().select().from(reviewTable).all()).toEqual([]);
  });

  it("wants a week or a month, with what goes with it", () => {
    expect(() => reviews.saveReview({})).toThrow("Give the week or the month");
    expect(() => reviews.saveReview({ week: WEEK, month: "2026-12" })).toThrow("Give the week or the month");
    expect(() => reviews.saveReview({ week: WEEK, change: "x" })).toThrow("goes with a month");
    expect(() => reviews.saveReview({ month: "2026-11", tasks: [] })).toThrow("Tasks go with a week");
    expect(() => reviews.saveReview({ month: "2027-01" })).toThrow("hasn't come yet");
  });

  it("still finds the week after the first day of the week is changed", () => {
    reviews.saveReview({ week: WEEK });
    updateSettings(userId, { weekStart: "sunday" });
    expect(reviews.weekReview("2026-12-22").saved).not.toBeNull();
  });
});

describe("the month's review", () => {
  it("is empty without anything logged", () => {
    expect(reviews.monthReview("2026-12")).toMatchObject({ habits: null, money: null, trading: [], goals: [], sleep: null, energy: null, stuck: [], patterns: [], aim: "", saved: null, highlights: { streak: null, tasksDone: 0 } });
    expect(reviews.monthReview().month).toBe("2026-11");
    expect(() => reviews.monthReview("2027-01")).toThrow("hasn't come yet");
    expect(() => reviews.monthReview("2026-13")).toThrow("Use a month");
  });

  it("gathers money by list in the currency used most", () => {
    const side = money.createMoneyList({ name: "Side project", colour: "berry" }).id;
    const [personal] = money.moneyListItems();
    const entry = (listId: number, amount: string, kind: "expense" | "income", date: string, currency: "EUR" | "USD" = "EUR") => money.createEntry({ listId, amount, kind, date, currency, note: "" });
    entry(personal.id, "20", "expense", "2026-12-02");
    entry(personal.id, "100", "income", "2026-12-09");
    entry(side, "5.50", "expense", "2026-12-10");
    entry(side, "900", "expense", "2026-12-10", "USD");
    entry(personal.id, "7", "expense", "2026-11-30");
    const part = reviews.monthReview("2026-12").money!;
    expect(part).toMatchObject({ currency: "EUR", total: { expense: 2550, income: 10000 }, others: [{ currency: "USD", expense: 90000 }] });
    expect(part.lists.map(({ list, expense, income }) => [list.name, expense, income])).toEqual([[personal.name, 2000, 10000], ["Side project", 550, 0]]);
    expect(part.weeks.map(({ expense, income }) => [expense, income])).toEqual([[2000, 0], [550, 10000], [0, 0], [0, 0], [0, 0]]);
  });

  it("keeps the two sides of trading apart and shows broken rules by the mood before", () => {
    trading.startSession({ date: "2026-12-07", mood: 2 });
    trading.startSession({ date: "2026-12-08", mood: 4 });
    trading.addListItem({ kind: "rule", name: "One trade" });
    trade("2026-12-07", "-50", { rules: [{ rule: "One trade", result: "broken" }] });
    trade("2026-12-08", "80", { rules: [{ rule: "One trade", result: "followed" }] });
    trade("2026-12-08", "500", { kind: "live" });
    const parts = reviews.monthReview("2026-12").trading;
    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({ side: "futures_forex", kind: "paper", currency: "USD", stats: { overall: { trades: 2, net: 3000 }, moodRules: [{ mood: 2, marked: 1, broken: 1 }, { mood: 4, marked: 1, broken: 0 }] } });
  });

  it("reads sleep, energy, stuck, goals and what was finished", () => {
    const read = on("2026-12-01", () => habits.createHabit({ name: "Read" }).id);
    tick(read, ...december(24, 25, 26, 27));
    goals.createGoal({ name: "Read", period: "2026-12", source: { type: "habits", habitIds: [read] }, target: 4 });
    syncHealth({ date: "2026-12-26", sleepMinutes: 460 });
    syncHealth({ date: "2026-12-27", sleepMinutes: 380 });
    const energy = (time: string, level: "low" | "high") => getDb().insert(energyLog).values({ at: new Date(time), level }).run();
    energy("2026-12-20T09:00:00Z", "high");
    // One in the morning is still the evening before, and so is the first of December's.
    energy("2026-12-21T01:00:00Z", "low");
    energy("2026-12-01T01:00:00Z", "high");
    const { id: listId } = createList("College");
    const [essay, other] = tasks.createTasks([{ title: "Essay", listId, isAssignment: true }, { title: "Print it", listId }]);
    logStuck({ taskId: essay.id, reason: "unclear" });
    logStuck({ taskId: other.id, reason: "tired" });
    addMedia({ kind: "film", title: "Heat", status: "done", rating: 5 });
    const review = reviews.monthReview("2026-12");
    expect(review.sleep).toMatchObject({ average: 420, target: 450, good: 1 });
    expect(review.energy).toEqual([{ part: "morning", level: 3, times: 1 }, { part: "afternoon", level: null, times: 0 }, { part: "evening", level: 1, times: 1 }]);
    expect(review.stuck.map(({ type, total }) => [type, total])).toEqual([["Assignments", 1], ["College", 1]]);
    expect(review.highlights).toMatchObject({ streak: { name: "Read", length: 4, unit: "day" }, goalsDone: 1, media: { finished: { film: 1 } } });
  });

  it("keeps the one thing to change, and shows it in the month after", () => {
    reviews.saveReview({ month: "2026-11", change: "  Phone out of\nthe bedroom " });
    expect(reviews.monthReview("2026-11").saved!.change).toBe("Phone out of the bedroom");
    expect(reviews.monthReview("2026-12").aim).toBe("Phone out of the bedroom");
    expect(reviews.changeFor("2026-12")).toBe("Phone out of the bedroom");
    reviews.saveReview({ month: "2026-11" });
    expect(reviews.changeFor("2026-12")).toBe("Phone out of the bedroom");
    reviews.saveReview({ month: "2026-11", change: "" });
    expect(reviews.changeFor("2026-12")).toBe("");
    expect(reviews.reviewsDue()).toEqual({ week: { from: WEEK, to: "2026-12-27", saved: false }, month: { month: "2026-11", saved: true } });
  });

  it("lists saved reviews, the latest first, with the habits kept then", () => {
    const read = on("2026-12-07", () => habits.createHabit({ name: "Read" }).id);
    tick(read, ...december(7, 8, 9, 10, 11, 12, 13));
    reviews.saveReview({ week: "2026-12-07" });
    reviews.saveReview({ month: "2026-11" });
    reviews.saveReview({ week: WEEK });
    expect(reviews.listReviews().map(({ kind, period, percent }) => [kind, period, percent])).toEqual([["week", WEEK, 0], ["week", "2026-12-07", 100], ["month", "2026-11", null]]);
    expect(reviews.listReviews("month")).toHaveLength(1);
  });
});

describe("over REST and MCP", () => {
  it("reads both reviews and saves a plan, which is logged", async () => {
    const token = newToken("write");
    const { id } = tasks.createTask({ title: "Post the parcel", dueDate: "2026-12-26" });
    // The column's default is SQLite's own clock, which has gone past this week.
    getDb().update(taskTable).set({ createdAt: NOW }).run();
    const week = await rest("GET", "/reviews/week", { token });
    expect(week.status).toBe(200);
    expect(week.body).toMatchObject({ from: WEEK, saved: null, habits: null, tasks: { overdue: [{ id, title: "Post the parcel", list: "Inbox" }] }, nextWeek: { toPlace: [{ id }] } });
    const saved = await rest("POST", "/reviews/plan", { token, body: { week: WEEK, tasks: [{ id, date: "2026-12-29" }] } });
    expect(saved.body.review).toMatchObject({ kind: "week", period: WEEK, plan: [{ taskId: id, date: "2026-12-29" }] });
    expect(getDb().select().from(activityLog).all()).toMatchObject([{ entity: "review", summary: `Saved the review of the week of ${WEEK}, 1 task planned` }]);
    expect((await rest("GET", "/reviews/month?month=2026-12", { token })).body).toMatchObject({ month: "2026-12", aim: "", money: null, stuck: null });
    expect((await rest("GET", "/reviews/month?month=2027-01", { token })).status).toBe(400);
    expect((await rest("POST", "/reviews/plan", { token: newToken("read"), body: { month: "2026-11" } })).status).toBe(403);
  });

  it("leaves out what is switched off for Claude", async () => {
    const read = on("2026-12-01", () => habits.createHabit({ name: "Read" }).id);
    tick(read, "2026-12-22");
    trade("2026-12-22", "50");
    const { id } = tasks.createTask({ title: "Late", dueDate: "2026-12-26" });
    const client = await mcpClient(newToken("write"));
    const call = async (name: string, args = {}) => {
      const result = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };
      return { error: result.isError ?? false, text: result.content[0].text };
    };
    expect(JSON.parse((await call("get_weekly_review")).text)).toMatchObject({ habits: { habits: [{ name: "Read" }] }, trading: [{ overall: { net: "50.00" } }] });
    for (const name of ["habits", "tasks", "trading"] as const) setClaudeAccess(userId, name, false);
    expect(JSON.parse((await call("get_weekly_review")).text)).toMatchObject({ habits: null, tasks: null, trading: null, patterns: [], nextWeek: { toPlace: [] } });
    expect(JSON.parse((await call("get_monthly_review", { month: "2026-12" })).text)).toMatchObject({ habits: null, trading: null, highlights: { longestStreak: null, tasksDone: null } });
    expect(await call("save_review_plan", { week: WEEK, tasks: [{ id, date: "2026-12-29" }] })).toMatchObject({ error: true });
    expect((await call("save_review_plan", { month: "2026-11", change: "Sleep" })).error).toBe(false);
    await client.close();
  });
});
