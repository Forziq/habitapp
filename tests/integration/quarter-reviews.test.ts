import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, reviewAnswers, settings, users } from "@/db/schema";
import * as goals from "@/server/services/goals";
import * as habits from "@/server/services/habits";
import { syncHealth } from "@/server/services/health";
import * as money from "@/server/services/money";
import * as quarters from "@/server/services/quarter-reviews";
import { listReviews } from "@/server/services/reviews";
import { recordsLike } from "@/server/services/records";
import { setClaudeAccess } from "@/server/services/settings";
import * as tasks from "@/server/services/tasks";
import * as trading from "@/server/services/trading";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

const NEW_YEAR = "2027-01-01T12:00:00Z";
let userId: number;
const at = (iso: string) => vi.setSystemTime(new Date(iso));

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(NEW_YEAR), toFake: ["Date"] });
  freshDb();
  userId = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get().id;
  getDb().insert(settings).values({ userId }).run();
  return () => void vi.useRealTimers();
});

const profitGoal = (period = "2027", target = "30000") => goals.createGoal({ name: `Profit ${period}`, period, source: { type: "profit" }, target });
const ids = () => Object.fromEntries(quarters.listQuestions().map(({ id, text }) => [text, id]));
const WELL = "What went well?";
const PER_GOAL = "What's the number, what will you do each week, and what could stop it?";

describe("a quarterly review", () => {
  it("is the running quarter's, or the next one's in the last two weeks before it", () => {
    const on = (iso: string) => {
      at(iso);
      return quarters.quarterReview().quarter;
    };
    expect(["2026-12-17T12:00:00Z", "2026-12-29T12:00:00Z", NEW_YEAR, "2027-03-17T12:00:00Z", "2027-03-18T12:00:00Z"].map(on)).toEqual(["2026-Q4", "2027-Q1", "2027-Q1", "2027-Q1", "2027-Q2"]);
    expect(() => quarters.quarterReview("2027-Q4")).toThrow("too far ahead");
    expect(() => quarters.quarterReview("2027-Q5")).toThrow("Use a quarter");
  });

  it("keeps answers in parts, says what is still open and is done with the last one", () => {
    const goal = profitGoal();
    const question = ids();
    expect(quarters.waitingQuarter()).toEqual({ quarter: "2027-Q1", answered: 0, open: 5 });
    const first = quarters.saveQuarter({ answers: [{ questionId: question[WELL], answer: " Reading stuck.\nMost days. " }] });
    expect(first.answers).toMatchObject([{ question: WELL, answer: "Reading stuck.\nMost days.", goalId: null }]);
    expect(first).toMatchObject({ finishedAt: null });
    expect(listReviews()).toEqual([]);
    expect(quarters.listQuarters()).toEqual([]);
    // Given again, it's replaced.
    const again = quarters.saveQuarter({ answers: [{ questionId: question[WELL], answer: "Reading" }, { questionId: question[PER_GOAL], goalId: goal.id, answer: "Two sales a week" }] });
    expect(again.answers.map(({ answer, goalName, goalFigure }) => [answer, goalName, goalFigure])).toEqual([["Reading", null, null], ["Two sales a week", "Profit 2027", "€0 of €30,000"]]);
    expect(again.open.map((one) => one.question)).toEqual(["What didn't?", "What did you learn?", "What will you stop doing?"]);
    expect(quarters.waitingQuarter()).toMatchObject({ answered: 2, open: 3 });
    const done = quarters.saveQuarter({ answers: again.open.map(({ questionId }) => ({ questionId, answer: "Something" })) });
    expect(done.finishedAt).toBe(new Date(NEW_YEAR).toISOString());
    expect(quarters.waitingQuarter()).toBeNull();
    expect(quarters.listQuarters()).toMatchObject([{ period: "2027-Q1", from: "2026-10-01", to: "2026-12-31", answers: 5 }]);
    expect(recordsLike(["review"], "", 5)).toMatchObject([{ title: "Review for Q1 2027", detail: "Quarterly review", href: "/grow/reviews/quarter/2027-Q1" }]);
  });

  it("can be stopped with questions left, and be done before its quarter begins", () => {
    at("2026-12-29T12:00:00Z");
    expect(quarters.waitingQuarter()).toBeNull();
    quarters.saveQuarter({ answers: [{ questionId: ids()[WELL], answer: "Reading" }] });
    expect(quarters.waitingQuarter()).toMatchObject({ quarter: "2027-Q1", answered: 1 });
    quarters.saveQuarter({ done: true });
    at(NEW_YEAR);
    expect(quarters.waitingQuarter()).toBeNull();
    expect(quarters.dueQuarter()).toBeNull();
    expect(() => quarters.saveQuarter({})).toThrow("nothing to save");
  });

  it("wants a goal for a question about goals, one that is this quarter's, and none for the others", () => {
    const later = profitGoal("2027-05", "100");
    const question = ids();
    expect(() => quarters.saveQuarter({ answers: [{ questionId: question[PER_GOAL], answer: "x" }] })).toThrow("say which with goalId");
    expect(() => quarters.saveQuarter({ answers: [{ questionId: question[WELL], goalId: later.id, answer: "x" }] })).toThrow("isn't about one goal");
    expect(() => quarters.saveQuarter({ answers: [{ questionId: question[PER_GOAL], goalId: later.id, answer: "x" }] })).toThrow("isn't one of this quarter's");
    expect(() => quarters.saveQuarter({ answers: [{ questionId: 99, answer: "x" }] })).toThrow("isn't one that's asked");
    // All or nothing: the review wasn't begun.
    expect(quarters.quarterReview().id).toBeNull();
  });

  it("keeps an old review's questions and figures when they change, and shows it the next quarter", () => {
    const goal = profitGoal();
    const question = ids();
    quarters.saveQuarter({ answers: [{ questionId: question[WELL], answer: "Reading" }, { questionId: question[PER_GOAL], goalId: goal.id, answer: "Sell" }], done: true });
    const kept = quarters.listQuestions().filter(({ text }) => text !== "What didn't?").map(({ id, text }) => ({ id, text: text === WELL ? "What are you proud of?" : text }));
    const list = quarters.updateQuestions({ questions: [{ text: "Who helped you?" }, ...kept] });
    expect(list.map(({ text, perGoal }) => [text, perGoal])).toEqual([["Who helped you?", false], ["What are you proud of?", false], ["What did you learn?", false], [PER_GOAL, true], ["What will you stop doing?", false]]);
    const reselling = money.createMoneyList({ name: "Reselling things", colour: "cobalt", countsAsProfit: true });
    money.createEntry({ listId: reselling.id, kind: "income", amount: "500", currency: "EUR", date: "2027-01-01", note: "" });
    // A correction changes the words only.
    quarters.saveQuarter({ quarter: "2027-Q1", answers: [{ questionId: question[WELL], answer: "Reading, daily" }, { questionId: question[PER_GOAL], goalId: goal.id, answer: "Sell more" }] });
    at("2027-04-01T12:00:00Z");
    const next = quarters.quarterReview();
    expect(next.last).toMatchObject({ quarter: "2027-Q1", answers: [{ question: WELL, answer: "Reading, daily" }, { goalFigure: "€0 of €30,000", answer: "Sell more" }] });
    expect(next.questions).toHaveLength(5);
    expect(() => quarters.updateQuestions({ questions: [{ id: 99, text: "x" }] })).toThrow("Unknown question 99");
    expect(quarters.listQuestions()).toEqual(list);
    const [{ id }] = getDb().select().from(reviewAnswers).all();
    quarters.correctAnswer(id, "Reading most days");
    expect(quarters.quarterReview("2027-Q1").answers[0].answer).toBe("Reading most days");
    expect(() => quarters.correctAnswer(id, "  ")).toThrow("Write an answer");
  });

  it("looks back on the quarter gone by, and in January on its year", () => {
    at("2026-08-01T12:00:00Z");
    const read = habits.createHabit({ name: "Read" }).id;
    const { id } = tasks.createTask({ title: "Early" });
    tasks.completeTask(id);
    at("2026-12-20T12:00:00Z");
    habits.setHabitLog(read, "2026-12-20", 1);
    tasks.completeTask(tasks.createTask({ title: "Late" }).id);
    trading.createTrade({ instrument: "MES", direction: "long", entryAt: "2026-12-18 15:00", exitAt: "2026-12-18 15:30", entryPrice: "6000", size: 1, pnl: "50", fees: "0", kind: "paper" });
    syncHealth({ date: "2026-12-20", sleepMinutes: 480 });
    at(NEW_YEAR);
    const { quarter, year } = quarters.quarterFacts("2027-Q1");
    expect(quarter).toMatchObject({ from: "2026-10-01", to: "2026-12-31", tasksDone: 1, profit: null, sleep: { average: 480 }, habits: { done: 1, due: 92 } });
    expect(quarter.trading).toMatchObject([{ kind: "paper", stats: { overall: { trades: 1 } } }]);
    expect(year).toMatchObject({ from: "2026-01-01", to: "2026-12-31", tasksDone: 2 });
    expect(quarters.quarterFacts("2027-Q2").year).toBeNull();
  });
});

describe("through Claude", () => {
  it("goes from the first question to done, one answer at a time", async () => {
    const goal = profitGoal();
    const client = await mcpClient(newToken("write"));
    const call = async (name: string, input: object = {}) => JSON.parse(((await client.callTool({ name, arguments: input as Record<string, unknown> })) as { content: { text: string }[] }).content[0].text);
    const review = await call("get_quarterly_review");
    expect(review).toMatchObject({ quarter: "2027-Q1", state: "not_started", last: null, answers: [], goals: [{ id: goal.id, target: "€30,000", state: "open" }], facts: { quarter: { from: "2026-10-01", habits: null, tasksDone: 0 }, year: { from: "2026-01-01" } } });
    expect(review.open).toHaveLength(5);
    let state = "";
    for (const one of review.open) {
      const saved = await call("save_quarterly_review", { answers: [{ questionId: one.questionId, ...(one.goal && { goalId: one.goal.id }), answer: `About ${one.question}` }] });
      state = saved.state;
    }
    expect(state).toBe("done");
    expect((await call("get_quarterly_review")).answers[3]).toMatchObject({ goal: { name: "Profit 2027", figure: "€0 of €30,000" } });
    expect(getDb().select({ summary: activityLog.summary }).from(activityLog).all().at(-1)!.summary).toBe("Saved 1 answer of the review for 2027-Q1, which is done");
    const { questions } = await call("update_review_questions", { questions: [{ id: review.questions[0].id, text: "What worked?" }] });
    expect(questions).toEqual([{ id: review.questions[0].id, text: "What worked?", perGoal: false }]);
  });

  it("leaves out what is switched off, and doesn't save an answer about it", async () => {
    const goal = profitGoal();
    quarters.saveQuarter({ answers: [{ questionId: ids()[PER_GOAL], goalId: goal.id, answer: "Sell" }] });
    const client = await mcpClient(newToken("write"));
    const read = async () => JSON.parse(((await client.callTool({ name: "get_quarterly_review", arguments: {} })) as { content: { text: string }[] }).content[0].text);
    setClaudeAccess(userId, "money", false);
    expect(await read()).toMatchObject({ goals: [], answers: [], facts: { quarter: { profit: null } } });
    const refused = await client.callTool({ name: "save_quarterly_review", arguments: { answers: [{ questionId: ids()[PER_GOAL], goalId: goal.id, answer: "More" }] } });
    expect(refused.isError).toBe(true);
    setClaudeAccess(userId, "money", true);
    setClaudeAccess(userId, "tasks", false);
    expect(await read()).toMatchObject({ answers: [{ answer: "Sell" }], facts: { quarter: { tasksDone: null } } });
  });

  it("answers over REST too", async () => {
    const token = newToken("write");
    const saved = await rest("POST", "/reviews/quarter", { token, body: { answers: [{ questionId: ids()[WELL], answer: "Reading" }] } });
    expect(saved.status).toBe(200);
    expect((await rest("GET", "/reviews/quarter?quarter=2027-Q1", { token })).status).toBe(200);
  });
});
