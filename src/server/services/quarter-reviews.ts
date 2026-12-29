// The quarterly review: Claude asks in a chat and challenges the answers, and the app keeps them and shows them again the
// next quarter. It's named after the quarter it plans, and looks back on the one before.
import { and, asc, desc, eq, inArray, isNull, lt } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { reviewAnswers, reviewQuestions, reviews, type Review, type ReviewAnswer, type ReviewQuestion } from "@/db/schema";
import { goalAmount, goalFigure, periodRange } from "@/lib/goals";
import { addQuarters, ANSWER_MAX, dueQuarterOn, isQuarter, looksBackOnYear, QUESTION_MAX, QUESTIONS_MAX, quarterOf, quarterRange, quarterToPlan } from "@/lib/reviews";
import { invalid, notFound, parseInput } from "./errors";
import { listGoals, type GoalView } from "./goals";
import { habitsWithLogs, type HabitData } from "./habits";
import { profitBetween, type Profit } from "./money";
import { habitsPart, moments, nowIs, sleepPart, tradingParts, type HabitsPart, type MonthReview, type TradingPart } from "./reviews";
import { currentDay } from "./settings";
import { finishedTasks } from "./tasks";
import { id } from "./validation";

type Range = { from: string; to: string };

// Questions -----------------------------------------------------------------------------------

export type QuestionItem = Pick<ReviewQuestion, "id" | "text" | "perGoal">;

const asked = () => getDb().select().from(reviewQuestions).where(eq(reviewQuestions.archived, false)).orderBy(asc(reviewQuestions.position), asc(reviewQuestions.id)).all();
const toQuestion = ({ id: questionId, text, perGoal }: ReviewQuestion): QuestionItem => ({ id: questionId, text, perGoal });

/** What is asked now, in order. */
export const listQuestions = (): QuestionItem[] => asked().map(toQuestion);

export const questionsInput = z.strictObject({
  questions: z
    .array(
      z.strictObject({
        id: id.optional().describe("One he has already, from get_quarterly_review: it keeps its earlier answers. Left out: a new one."),
        text: z.string().trim().min(1, "Write the question.").max(QUESTION_MAX),
        perGoal: z.boolean().optional().describe("Asked once for each goal. Default: as it was, and false for a new one."),
      }),
    )
    .min(1, "Keep at least one question.")
    .max(QUESTIONS_MAX)
    .describe("All of them, in order. One that's left out isn't asked any more."),
});
export type QuestionsInput = z.input<typeof questionsInput>;

/** The whole list as it should be. Old reviews keep the questions they were asked. */
export function updateQuestions(input: QuestionsInput): QuestionItem[] {
  const { questions } = parseInput(questionsInput, input);
  const ids = questions.flatMap((one) => (one.id === undefined ? [] : [one.id]));
  if (new Set(ids).size < ids.length) throw invalid("The same question is in there twice.");
  getDb().transaction((tx) => {
    const known = new Set(tx.select({ id: reviewQuestions.id }).from(reviewQuestions).where(inArray(reviewQuestions.id, ids)).all().map((row) => row.id));
    const unknown = ids.find((questionId) => !known.has(questionId));
    if (unknown !== undefined) throw notFound(`Unknown question ${unknown}.`);
    tx.update(reviewQuestions).set({ archived: true }).run();
    questions.forEach(({ id: questionId, text, perGoal }, index) => {
      const values = { text, position: index + 1, archived: false };
      // drizzle leaves out what is undefined, so perGoal stays as it was.
      if (questionId === undefined) tx.insert(reviewQuestions).values({ ...values, perGoal: perGoal ?? false }).run();
      else tx.update(reviewQuestions).set({ ...values, perGoal }).where(eq(reviewQuestions.id, questionId)).run();
    });
  });
  return listQuestions();
}

// Answers --------------------------------------------------------------------------------------

export type AnswerItem = Pick<ReviewAnswer, "id" | "questionId" | "question" | "goalId" | "goalName" | "goalPeriod" | "goalFigure" | "answer">;

const answersOf = (reviewId: number): AnswerItem[] =>
  getDb()
    .select({ id: reviewAnswers.id, questionId: reviewAnswers.questionId, question: reviewAnswers.question, goalId: reviewAnswers.goalId, goalName: reviewAnswers.goalName, goalPeriod: reviewAnswers.goalPeriod, goalFigure: reviewAnswers.goalFigure, answer: reviewAnswers.answer })
    .from(reviewAnswers)
    .where(eq(reviewAnswers.reviewId, reviewId))
    .orderBy(asc(reviewAnswers.position), asc(reviewAnswers.id))
    .all();

function savedQuarter(quarter: string): Review | undefined {
  return getDb().select().from(reviews).where(and(eq(reviews.kind, "quarter"), eq(reviews.period, quarter))).get();
}

/** The latest one before a quarter: normally the last quarter's. */
function reviewBefore(quarter: string): { quarter: string; answers: AnswerItem[] } | null {
  const row = getDb().select().from(reviews).where(and(eq(reviews.kind, "quarter"), lt(reviews.period, quarter))).orderBy(desc(reviews.period)).get();
  return row ? { quarter: row.period, answers: answersOf(row.id) } : null;
}

function requireQuarter(quarter: string | undefined, today: string): string {
  if (quarter === undefined) return quarterToPlan(today);
  if (!isQuarter(quarter)) throw invalid("Use a quarter, like 2027-Q1.");
  if (quarter > addQuarters(quarterOf(today), 1)) throw invalid("That quarter is too far ahead.");
  return quarter;
}

/** The goals with any time in a quarter, whatever their length. */
function goalsIn({ from, to }: Range): GoalView[] {
  return listGoals().filter((goal) => {
    const time = periodRange(goal.period);
    return time.from <= to && time.to >= from;
  });
}

/** "€300 of €30,000" */
const figureOf = ({ progress, source }: GoalView): string => `${goalFigure(progress.value, source)} of ${goalAmount(progress.target, source)}`;

/** A question that still has no answer; for one asked of each goal, once for each of them. */
export type OpenQuestion = { questionId: number; question: string; goalId: number | null; goalName: string | null; goalPeriod: string | null };

function openQuestions(questions: QuestionItem[], goals: GoalView[], answers: AnswerItem[]): OpenQuestion[] {
  const answered = new Set(answers.map((one) => `${one.questionId} ${one.goalId}`));
  // There's nothing to plan for a goal that is over.
  const running = goals.filter(({ progress }) => progress.state === "open" || progress.state === "ahead");
  return questions
    .flatMap(({ id: questionId, text, perGoal }): OpenQuestion[] =>
      perGoal ? running.map((goal) => ({ questionId, question: text, goalId: goal.id, goalName: goal.name, goalPeriod: goal.period })) : [{ questionId, question: text, goalId: null, goalName: null, goalPeriod: null }],
    )
    .filter((one) => !answered.has(`${one.questionId} ${one.goalId}`));
}

export type QuarterReview = Range & {
  quarter: string;
  today: string;
  /** null: nothing was answered yet. */
  id: number | null;
  /** ISO 8601. null: not finished. */
  finishedAt: string | null;
  questions: QuestionItem[];
  answers: AnswerItem[];
  /** Still without an answer. */
  open: OpenQuestion[];
  goals: GoalView[];
  /** The review before this one. */
  last: { quarter: string; answers: AnswerItem[] } | null;
};

/** One quarter's review, or the one there is to do now. */
export function quarterReview(wanted?: string): QuarterReview {
  const today = currentDay();
  const quarter = requireQuarter(wanted, today);
  const range = quarterRange(quarter);
  const row = savedQuarter(quarter);
  const questions = listQuestions();
  const goals = goalsIn(range);
  const answers = row ? answersOf(row.id) : [];
  return {
    ...range,
    quarter,
    today,
    id: row?.id ?? null,
    finishedAt: row?.finishedAt?.toISOString() ?? null,
    questions,
    answers,
    open: openQuestions(questions, goals, answers),
    goals,
    last: reviewBefore(quarter),
  };
}

// The figures it looks back on --------------------------------------------------------------------

export type QuarterFacts = Range & {
  habits: HabitsPart | null;
  tasksDone: number;
  /** null: no entry counts as profit. */
  profit: Profit | null;
  trading: TradingPart[];
  sleep: MonthReview["sleep"];
};

function factsBetween(range: Range, before: Range, entries: HabitData[]): QuarterFacts {
  const now = nowIs();
  const { start, end } = moments(range.from, range.to, now.dayEndHour);
  const profit = profitBetween(range);
  return {
    ...range,
    habits: habitsPart(entries, range, before, now),
    tasksDone: finishedTasks(start, end).length,
    profit: profit.net === 0 && profit.others.length === 0 && profit.lists.every((one) => one.net === 0) ? null : profit,
    trading: tradingParts(range),
    sleep: sleepPart(range),
  };
}

/** What happened in the quarter gone by, and in January over its whole year. */
export function quarterFacts(quarter: string): { quarter: QuarterFacts; year: QuarterFacts | null } {
  const entries = habitsWithLogs();
  const gone = addQuarters(quarter, -1);
  const year = gone.slice(0, 4);
  return {
    quarter: factsBetween(quarterRange(gone), quarterRange(addQuarters(gone, -1)), entries),
    year: looksBackOnYear(quarter) ? factsBetween(periodRange(year), periodRange(String(Number(year) - 1)), entries) : null,
  };
}

// Saving --------------------------------------------------------------------------------------------

const answerText = z.string().trim().min(1, "Write an answer.").max(ANSWER_MAX);

export const quarterInput = z.strictObject({
  quarter: z.string().refine(isQuarter, "Use a quarter, like 2027-Q1.").optional().describe("The quarter that's planned. Default: the one get_quarterly_review gives."),
  answers: z
    .array(
      z.strictObject({
        questionId: id,
        goalId: id.optional().describe("For a perGoal question: the goal it's about."),
        answer: answerText.describe("In his words, not a polished version."),
      }),
    )
    .max(100)
    .default([])
    .describe("As many as there are so far. One that was saved before is replaced, the others stay."),
  done: z.boolean().default(false).describe("He wants to stop here, though some questions have no answer. Once every one has, it's done by itself."),
});
export type QuarterInput = z.input<typeof quarterInput>;

/** Keeps answers as they come, so a chat that breaks off loses nothing. */
export function saveQuarter(input: QuarterInput): QuarterReview {
  const { quarter: wanted, answers, done } = parseInput(quarterInput, input);
  if (answers.length === 0 && !done) throw invalid("There's nothing to save yet.");
  const quarter = requireQuarter(wanted, currentDay());
  const goals = goalsIn(quarterRange(quarter));
  return getDb().transaction((tx) => {
    const updatedAt = new Date();
    const review = savedQuarter(quarter) ?? tx.insert(reviews).values({ kind: "quarter", period: quarter, updatedAt }).returning().get();
    for (const { questionId, goalId, answer } of answers) {
      const mine = and(eq(reviewAnswers.reviewId, review.id), eq(reviewAnswers.questionId, questionId), goalId === undefined ? isNull(reviewAnswers.goalId) : eq(reviewAnswers.goalId, goalId));
      const before = tx.select().from(reviewAnswers).where(mine).get();
      // A correction to a review that's done keeps the question and the figure it was given with.
      if (before && review.finishedAt) {
        tx.update(reviewAnswers).set({ answer, updatedAt }).where(eq(reviewAnswers.id, before.id)).run();
        continue;
      }
      const question = tx.select().from(reviewQuestions).where(and(eq(reviewQuestions.id, questionId), eq(reviewQuestions.archived, false))).get();
      if (!question) throw notFound(`Question ${questionId} isn't one that's asked.`);
      if (question.perGoal !== (goalId !== undefined)) throw invalid(question.perGoal ? `“${question.text}” is asked of each goal: say which with goalId.` : `“${question.text}” isn't about one goal.`);
      const goal = goalId === undefined ? null : goals.find((one) => one.id === goalId);
      if (goal === undefined) throw notFound(`Goal ${goalId} isn't one of this quarter's.`);
      const values = { question: question.text, position: question.position, goalName: goal?.name ?? null, goalPeriod: goal?.period ?? null, goalFigure: goal && figureOf(goal), answer, updatedAt };
      if (before) tx.update(reviewAnswers).set(values).where(eq(reviewAnswers.id, before.id)).run();
      else tx.insert(reviewAnswers).values({ reviewId: review.id, questionId, goalId: goalId ?? null, ...values }).run();
    }
    const finished = done || openQuestions(listQuestions(), goals, answersOf(review.id)).length === 0;
    tx.update(reviews).set({ updatedAt, finishedAt: review.finishedAt ?? (finished ? updatedAt : null) }).where(eq(reviews.id, review.id)).run();
    return quarterReview(quarter);
  });
}

/** Egor corrects an answer on its page: only the words change. */
export function correctAnswer(answerId: number, answer: string): void {
  const updatedAt = new Date();
  const row = getDb().update(reviewAnswers).set({ answer: parseInput(answerText, answer), updatedAt }).where(eq(reviewAnswers.id, answerId)).returning().get();
  if (!row) throw notFound("Unknown answer.");
}

// The page of reviews --------------------------------------------------------------------------------

export type QuarterRow = Range & { kind: "quarter"; period: string; answers: number };

/** The finished ones. They sit among the others by the time they look back on. */
export function listQuarters(): QuarterRow[] {
  const db = getDb();
  return db
    .select()
    .from(reviews)
    .where(eq(reviews.kind, "quarter"))
    .orderBy(desc(reviews.period))
    .all()
    .filter((row) => row.finishedAt !== null)
    .map(({ id: reviewId, period }) => ({ kind: "quarter", period, ...quarterRange(addQuarters(period, -1)), answers: answersOf(reviewId).length }));
}

const isWaiting = (quarter: string) => !savedQuarter(quarter)?.finishedAt;

/** The quarter that's running, until its review is finished. */
export function dueQuarter(now = new Date()): string | null {
  const quarter = dueQuarterOn(currentDay(now));
  return quarter && isWaiting(quarter) ? quarter : null;
}

/** The quarter whose review is waiting: from its first day on, or sooner once it was begun. */
export function waitingQuarter(): { quarter: string; answered: number; open: number } | null {
  const current = quarterOf(currentDay());
  const quarter = dueQuarter() ?? [current, addQuarters(current, 1)].find((one) => savedQuarter(one) && isWaiting(one));
  if (!quarter) return null;
  const { answers, open } = quarterReview(quarter);
  return { quarter, answered: answers.length, open: open.length };
}
