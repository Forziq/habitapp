// Goals (§11): what is aimed for in a month, a year or longer. Progress is read from what is logged anyway, never typed in.
import { and, asc, eq, inArray, isNull, min, max } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { goalMilestones, goals, type Goal, type GoalMilestone } from "@/db/schema";
import { dayMonth } from "@/lib/dates";
import { addDays, appDayRange, dayFor, dublinInstant, startOfWeek } from "@/lib/day";
import { canRepeat, currentPeriod, DEFAULT_WORKOUTS_A_WEEK, fitsIn, followsLock, goalCurrency, goalFigure, goalHref, goalProgress, isGoalPeriod, nextPeriod, periodKind, periodRange, weeksOf, type GoalProgress, type GoalSource, type GoalSourceType, type GoalStep } from "@/lib/goals";
import { isDone } from "@/lib/habits";
import { CURRENCIES, HOME_CURRENCY, isMonth } from "@/lib/money";
import { CURRENCY_RE, journalPath, KIND_LABELS, minorPerUnit, parseDecimal, SIDE_LABELS, SOL_CURRENCY, TRADING_MODES, TRADING_SIDES } from "@/lib/trading";
import { workoutDays } from "./body";
import { invalid, notFound, parseInput } from "./errors";
import { habitsWithLogs, type HabitData } from "./habits";
import { listLists, requireList } from "./lists";
import { entriesBetween, moneyListItems, moneyListNamed, profitBetween, requireMoneyList } from "./money";
import { currentDay, currentDayEndHour, currentTradingMode, currentWeekStart } from "./settings";
import { completionTimes, finishedTasks, listTasks, tasksByIds, type TaskItem } from "./tasks";
import { closedTrades, rulesStanding, tradingCurrencies, type RulesStanding } from "./trading";
import { defined, id, idList } from "./validation";

// Input --------------------------------------------------------------------------------------

const MAX_LINKED = 50;
const linked = z.array(id).min(1, "Choose at least one.").max(MAX_LINKED).transform((ids) => [...new Set(ids)]);
const tradesKind = z.enum(TRADING_MODES).optional().describe("live or paper, never both. Default: what the Trading tab shows. Solana is always live.");

const sourceInput = z
  .discriminatedUnion("type", [
    z.strictObject({ type: z.literal("habits"), habitIds: linked }).describe("Counts the days these habits were done."),
    z.strictObject({ type: z.literal("tasks"), taskIds: linked }).describe("Done when all of these tasks are. It has no target of its own."),
    z.strictObject({ type: z.literal("list"), listId: id }).describe("Counts the tasks ticked off in one task list, see list_lists."),
    z.strictObject({ type: z.literal("trades"), side: z.enum(TRADING_SIDES).nullable().default(null).describe("futures_forex, solana, or null for both."), kind: tradesKind }).describe("Counts closed trades."),
    z.strictObject({ type: z.literal("rules_kept"), kind: tradesKind }).describe("Counts closed futures and forex trades with every rule kept that was on his list on their day (list_trading_lists). One with a rule not marked yet doesn't count until it is."),
    z.strictObject({ type: z.literal("pnl"), currency: z.string().trim().toUpperCase().regex(CURRENCY_RE, "Use a currency such as USD."), kind: tradesKind }).describe("The trading result after fees in one currency. SOL is the Solana side."),
    z.strictObject({ type: z.literal("saved"), list: z.union([id, z.string().trim().min(1).max(60)]).describe("A money list's name, see money_summary."), currency: z.enum(CURRENCIES).default(HOME_CURRENCY) }).describe("What came into a money list less what was spent from it."),
    z.strictObject({ type: z.literal("profit"), list: z.union([id, z.string().trim().min(1).max(60)]).nullable().default(null).describe("Only this money list, by name. null: everything that counts as profit."), currency: z.enum(CURRENCIES).default(HOME_CURRENCY) }).describe("Profit from reselling and trading with real money: the money entries that count, see money_summary. Everyday spending and pocket money aren't in it."),
    z.strictObject({ type: z.literal("steps") }).describe("Its own steps, for a long goal that isn't a number, like moving abroad. It has no target: add steps with add_goal_step. Smaller goals that are part of it count too."),
    z.strictObject({ type: z.literal("workout_weeks"), perWeek: z.number().int().min(1).max(7).default(DEFAULT_WORKOUTS_A_WEEK).describe("Workouts that make a week count.") }).describe("Counts weeks with enough workout days."),
  ])
  .describe("What fills the goal. Egor never types progress in.");
export type GoalSourceInput = z.input<typeof sourceInput>;

const goalShape = {
  name: z.string().trim().min(1, "Give the goal a name.").max(80),
  period: z.string().refine(isGoalPeriod, "Use a month (2027-01), a year (2027), or a first and a last month 12 months to 10 years apart (2026-12/2029-06).").describe("A month (\"2027-01\"), a year (\"2027\"), or longer: its first and last month, both included (\"2026-12/2029-06\"), 12 months at least and 10 years at most."),
  source: sourceInput,
  target: z.union([z.string().max(30), z.number()]).nullable().optional().describe("How many, or how much money in whole units (\"1000\"). Leave it out for tasks."),
  repeats: z.boolean().optional().describe("Add the next month's or year's goal by itself when this one is over, with the same name, source and target. Not for tasks."),
  yearGoalId: id.nullable().optional().describe("The bigger goal it's part of: a year's or a long one for a month's goal, a long one for a year's. All of its time has to be inside it."),
};
export const goalInput = z.strictObject(goalShape);
export type GoalInput = z.input<typeof goalInput>;
export const goalPatch = goalInput.partial().extend({ reached: z.boolean().optional().describe("Only for a goal made of its own steps, which is never done by itself: true once Egor says it's reached.") });
export type GoalPatch = z.input<typeof goalPatch>;

/** Checks that what a source names is there. */
function checkedSource(source: z.output<typeof sourceInput>): GoalSource {
  switch (source.type) {
    case "habits": {
      const known = new Map(habitsWithLogs().map(({ row }) => [row.id, row]));
      for (const habitId of source.habitIds) {
        const habit = known.get(habitId);
        if (!habit) throw notFound("Unknown habit.");
        if (habit.type === "quit") throw invalid(`${habit.name} is a habit to quit: there are no ticks to count.`);
      }
      return source;
    }
    case "tasks":
      if (tasksByIds(source.taskIds).length < source.taskIds.length) throw notFound("Unknown task.");
      return source;
    case "list":
      requireList(source.listId);
      return source;
    case "trades":
      return { ...source, kind: source.side === "solana" ? "live" : (source.kind ?? currentTradingMode()) };
    case "rules_kept":
      return { ...source, kind: source.kind ?? currentTradingMode() };
    case "pnl":
      return { ...source, kind: source.currency === SOL_CURRENCY ? "live" : (source.kind ?? currentTradingMode()) };
    case "saved": {
      const list = typeof source.list === "number" ? requireMoneyList(source.list) : moneyListNamed(source.list);
      return { type: "saved", listId: list.id, currency: source.currency };
    }
    case "profit": {
      const list = source.list === null ? null : typeof source.list === "number" ? requireMoneyList(source.list) : moneyListNamed(source.list);
      return { type: "profit", listId: list?.id ?? null, currency: source.currency };
    }
    case "workout_weeks":
    case "steps":
      return source;
  }
}

/** The target as it's stored. */
function checkedTarget(asked: string | number | null | undefined, source: GoalSource, period: string): number | null {
  if (source.type === "tasks" || source.type === "steps") return null;
  const decimal = parseDecimal(asked ?? null);
  if (decimal === null) throw invalid("Say how much you're aiming for.");
  const currency = goalCurrency(source);
  const target = currency === null ? Number(decimal) : Math.round(Number(decimal) * minorPerUnit(currency));
  if (target <= 0) throw invalid("The target must be above 0.");
  if (!Number.isSafeInteger(target) || target > 1e15) throw invalid(currency === null ? "The target is a whole number." : "That target is too large.");
  if (source.type === "workout_weeks") checkWeeks(target, period);
  return target;
}

function checkWeeks(target: number, period: string): void {
  const weeks = weeksOf(period, currentWeekStart()).length;
  if (target > weeks) throw invalid(`There are only ${weeks} weeks in it.`);
}

function checkParent(yearGoalId: number | null, period: string, own?: number): void {
  if (yearGoalId === null) return;
  const parent = requireGoal(yearGoalId);
  if (yearGoalId === own || !fitsIn(period, parent.period)) throw invalid("A goal can only be part of a longer one that all of its time is in.");
}

function requireGoal(goalId: number): Goal {
  const row = getDb().select().from(goals).where(and(eq(goals.id, goalId), isNull(goals.deletedAt))).get();
  if (!row) throw notFound("Unknown goal.");
  return row;
}

export const sourceTypeOf = (goalId: number): GoalSourceType => requireGoal(goalId).source.type;

// Writing ------------------------------------------------------------------------------------

export function createGoal(input: GoalInput): GoalView {
  const { name, period, yearGoalId = null, repeats = false, ...asked } = parseInput(goalInput, input);
  requireNotOver(period);
  const source = checkedSource(asked.source);
  const target = checkedTarget(asked.target, source, period);
  checkParent(yearGoalId, period);
  checkLong(source, period);
  if (repeats) requireRepeatable(source, period);
  const db = getDb();
  const last = db.select({ value: max(goals.sortOrder) }).from(goals).get()?.value ?? 0;
  const { id: goalId } = db.insert(goals).values({ name, period, source, target, yearGoalId, repeats, sortOrder: last + 1, createdAt: new Date(), updatedAt: new Date() }).returning({ id: goals.id }).get();
  return goalView(requireGoal(goalId));
}

function requireRepeatable(source: GoalSource, period: string): void {
  if (periodKind(period) === "long") throw invalid("Only a month's or a year's goal can repeat.");
  if (!canRepeat(source)) throw invalid("Tasks are done once, so this goal can't repeat.");
}

function checkLong(source: GoalSource, period: string): void {
  if (source.type === "steps" && periodKind(period) !== "long") throw invalid("Only a goal of a year or longer with a first and a last month can be made of its own steps.");
}

function requireNotOver(period: string): void {
  if (periodRange(period).to < currentDay()) throw invalid("That time is over. Choose this month or year, or a later one.");
}

/** Fields that are left out stay as they are. */
export function updateGoal(goalId: number, input: GoalPatch): GoalView {
  const before = requireGoal(goalId);
  const patch = parseInput(goalPatch, input);
  const period = patch.period ?? before.period;
  if (period !== before.period) requireNotOver(period);
  const source = patch.source ? checkedSource(patch.source) : before.source;
  /** Another kind of source counts something else, so its target has to be said again. */
  const counts = (one: GoalSource) => `${one.type} ${goalCurrency(one)}`;
  let target = before.target;
  if (patch.target !== undefined) target = checkedTarget(patch.target, source, period);
  else if (counts(source) !== counts(before.source)) target = checkedTarget(undefined, source, period);
  else if (source.type === "workout_weeks") checkWeeks(target!, period);
  const repeats = patch.repeats ?? (before.repeats && canRepeat(source) && periodKind(period) !== "long");
  if (patch.repeats) requireRepeatable(source, period);
  checkLong(source, period);
  // With a new period it stays part of its bigger goal while it fits, and so do the goals that are part of it.
  const parent = before.yearGoalId === null ? undefined : goalRows().find((one) => one.id === before.yearGoalId);
  const yearGoalId = patch.yearGoalId !== undefined ? patch.yearGoalId : period === before.period ? before.yearGoalId : parent && fitsIn(period, parent.period) ? parent.id : null;
  if (yearGoalId !== before.yearGoalId || period !== before.period) checkParent(yearGoalId, period, goalId);
  if (period !== before.period) {
    const left = goalRows().filter((one) => one.yearGoalId === goalId && !fitsIn(one.period, period)).map((one) => one.id);
    if (left.length > 0) getDb().update(goals).set({ yearGoalId: null }).where(inArray(goals.id, left)).run();
  }
  if (patch.reached !== undefined && source.type !== "steps") throw invalid("Only a goal made of its own steps is marked as reached. The others work it out.");
  const reachedOn = source.type !== "steps" ? null : patch.reached === undefined ? before.reachedOn : patch.reached ? (before.reachedOn ?? currentDay()) : null;
  getDb().update(goals).set({ ...defined({ name: patch.name }), period, source, target, yearGoalId, repeats, reachedOn, updatedAt: new Date() }).where(eq(goals.id, goalId)).run();
  return goalView(requireGoal(goalId));
}

/** Puts a goal before the others of its period: the month's first one is on Today. */
export function putGoalFirst(goalId: number): void {
  requireGoal(goalId);
  const db = getDb();
  const first = db.select({ value: min(goals.sortOrder) }).from(goals).get()?.value ?? 0;
  db.update(goals).set({ sortOrder: first - 1 }).where(eq(goals.id, goalId)).run();
}

export function deleteGoal(goalId: number): void {
  requireGoal(goalId);
  getDb().update(goals).set({ deletedAt: new Date() }).where(eq(goals.id, goalId)).run();
}

/** Takes back a deletion just made. */
export function restoreGoal(goalId: number): void {
  const changed = getDb().update(goals).set({ deletedAt: null }).where(eq(goals.id, goalId)).run();
  if (changed.changes === 0) throw notFound("Unknown goal.");
}

/**
 * Adds the goals of a new month or year for those that repeat, and every one in between if the server was off. The
 * switch moves along to the newest, so running it twice adds nothing, and turning it off or deleting that one stops it.
 */
export function renewGoals(today = currentDay()): number {
  const db = getDb();
  let added = 0;
  db.transaction((tx) => {
    const due = tx.select().from(goals).where(and(eq(goals.repeats, true), isNull(goals.deletedAt))).all().filter((goal) => goal.period < currentPeriod(goal.period, today));
    for (let goal of due) {
      while (goal.period < currentPeriod(goal.period, today)) {
        const period = nextPeriod(goal.period);
        const { name, source, target, sortOrder } = goal;
        const parent = goal.yearGoalId === null ? undefined : tx.select().from(goals).where(and(eq(goals.id, goal.yearGoalId), isNull(goals.deletedAt))).get();
        tx.update(goals).set({ repeats: false }).where(eq(goals.id, goal.id)).run();
        goal = tx
          .insert(goals)
          .values({
            name,
            period,
            source,
            // A shorter month has fewer weeks to count.
            target: source.type === "workout_weeks" && target !== null ? Math.min(target, weeksOf(period, currentWeekStart()).length) : target,
            yearGoalId: parent && fitsIn(period, parent.period) ? parent.id : null,
            sortOrder,
            repeats: true,
            // It has been running since its first day, also when the server was off then.
            createdAt: dublinInstant(periodRange(period).from, "12:00"),
            updatedAt: new Date(),
          })
          .returning()
          .get();
        added++;
      }
    }
  });
  return added;
}

/** Egor saw on the Money page that it was reached. */
export function markReachedSeen(goalId: number): void {
  requireGoal(goalId);
  getDb().update(goals).set({ seenReachedAt: new Date() }).where(and(eq(goals.id, goalId), isNull(goals.seenReachedAt))).run();
}

// Steps --------------------------------------------------------------------------------------

const milestoneShape = {
  name: z.string().trim().min(1, "Give the step a name.").max(120),
  byMonth: z.string().refine(isMonth, "Use a month like 2027-09.").nullable().optional().describe("The month he means to have done it by (\"2027-09\"). null: none."),
};
export const milestoneInput = z.strictObject(milestoneShape);
export type MilestoneInput = z.input<typeof milestoneInput>;
export const milestonePatch = milestoneInput.partial().extend({ done: z.boolean().optional() });
export type MilestonePatch = z.input<typeof milestonePatch>;

function milestoneRows(goalId: number): GoalMilestone[] {
  return getDb().select().from(goalMilestones).where(and(eq(goalMilestones.goalId, goalId), isNull(goalMilestones.deletedAt))).orderBy(asc(goalMilestones.sortOrder), asc(goalMilestones.id)).all();
}

function requireMilestone(milestoneId: number): GoalMilestone {
  const row = getDb().select().from(goalMilestones).where(and(eq(goalMilestones.id, milestoneId), isNull(goalMilestones.deletedAt))).get();
  if (!row) throw notFound("Unknown step.");
  requireGoal(row.goalId);
  return row;
}

export const goalOfMilestone = (milestoneId: number): number => requireMilestone(milestoneId).goalId;

/** Adds a step at the end. */
export function addMilestone(goalId: number, input: MilestoneInput): MilestoneView {
  if (requireGoal(goalId).source.type !== "steps") throw invalid("Only a goal that fills itself from its own steps has them.");
  const values = parseInput(milestoneInput, input);
  const last = getDb().select({ value: max(goalMilestones.sortOrder) }).from(goalMilestones).where(eq(goalMilestones.goalId, goalId)).get()?.value ?? 0;
  return milestoneView(getDb().insert(goalMilestones).values({ goalId, ...values, sortOrder: last + 1, updatedAt: new Date() }).returning().get());
}

/** Fields that are left out stay as they are. */
export function updateMilestone(milestoneId: number, input: MilestonePatch): MilestoneView {
  const before = requireMilestone(milestoneId);
  const { done, ...patch } = parseInput(milestonePatch, input);
  const doneOn = done === undefined ? before.doneOn : done ? (before.doneOn ?? currentDay()) : null;
  return milestoneView(getDb().update(goalMilestones).set({ ...defined(patch), doneOn, updatedAt: new Date() }).where(eq(goalMilestones.id, milestoneId)).returning().get());
}

export function deleteMilestone(milestoneId: number): void {
  requireMilestone(milestoneId);
  getDb().update(goalMilestones).set({ deletedAt: new Date() }).where(eq(goalMilestones.id, milestoneId)).run();
}

export function restoreMilestone(milestoneId: number): void {
  const changed = getDb().update(goalMilestones).set({ deletedAt: null }).where(eq(goalMilestones.id, milestoneId)).run();
  if (changed.changes === 0) throw notFound("Unknown step.");
}

export function reorderMilestones(goalId: number, ids: number[]): void {
  requireGoal(goalId);
  const order = parseInput(idList, ids);
  getDb().transaction((tx) => {
    order.forEach((milestoneId, index) => tx.update(goalMilestones).set({ sortOrder: index + 1 }).where(and(eq(goalMilestones.id, milestoneId), eq(goalMilestones.goalId, goalId))).run());
  });
}

// Reading ------------------------------------------------------------------------------------

/** Something that fills a goal, and where to find it. */
export type GoalFeed = { label: string; href: string; figure: string | null; /** Tasks only. */ done?: boolean };

/** A step of a long goal. late: its month has gone by. */
export type MilestoneView = { id: number; name: string; byMonth: string | null; doneOn: string | null; late: boolean };

const milestoneView = ({ id: milestoneId, name, byMonth, doneOn }: GoalMilestone): MilestoneView => ({ id: milestoneId, name, byMonth, doneOn, late: doneOn === null && byMonth !== null && byMonth < currentDay().slice(0, 7) });

export type GoalView = {
  id: number;
  name: string;
  period: string;
  source: GoalSource;
  yearGoalId: number | null;
  /** The next one is added by itself when this one is over. */
  repeats: boolean;
  progress: GoalProgress;
  /** How far it is would give a hidden trading result away: it, or a goal among its steps, is filled from one. */
  withResults: boolean;
  /** For a goal made of its own steps: the first that is still open. */
  nextStep: MilestoneView | null;
  /** "Reading", "4 tasks", "College list". null: everything that filled it has been deleted. */
  filledBy: string | null;
  /** Trades that could still count, once their rules are marked. */
  toCheck: number;
};

type Facts = { filledBy: string | null; steps: GoalStep[]; feeds: GoalFeed[]; /** For a goal without its own target. */ all?: number; nextTask?: TaskItem | null; milestones?: MilestoneView[]; withResults?: boolean; toCheck?: number };

/** Reads the habits once, however many goals look at them. */
function reader() {
  let habits: HabitData[] | null = null;
  return { habits: () => (habits ??= habitsWithLogs()) };
}

const tradeHref = (tradeId: number) => `/track/trading/${tradeId}`;
const times = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const named = (names: string[]) => (names.length === 0 ? null : names.length <= 2 ? names.join(" and ") : `${names[0]} and ${names.length - 1} more`);

/** Everything a source has logged in the period, up to today. */
function factsOf({ id: goalId, source, period }: Pick<Goal, "id" | "source" | "period">, read: ReturnType<typeof reader>): Facts {
  const { from, to } = periodRange(period);
  const today = currentDay();
  const until = to < today ? to : today;
  const hour = currentDayEndHour();
  const listHref = (listId: number) => `/tasks/${listLists().find((list) => list.id === listId)?.isInbox ? "inbox" : listId}`;

  switch (source.type) {
    case "steps": {
      const milestones = milestoneRows(goalId).map(milestoneView);
      const parts = goalRows().filter((one) => one.yearGoalId === goalId).map((one) => goalView(one, read));
      return {
        filledBy: "its own steps",
        steps: [
          ...milestones.flatMap(({ name, doneOn }) => (doneOn ? [{ date: doneOn, amount: 1, label: name }] : [])),
          ...parts.flatMap(({ id: partId, name, progress }) => (progress.state === "done" ? [{ date: progress.reachedOn ?? today, amount: 1, label: name, href: goalHref(partId) }] : [])),
        ],
        feeds: [],
        all: milestones.length + parts.length,
        milestones,
        withResults: parts.some((one) => one.withResults),
      };
    }
    case "habits": {
      const found = read.habits().filter(({ row }) => source.habitIds.includes(row.id));
      const done = found.map(({ row, logs }) => ({ row, days: [...logs].filter(([date, value]) => from <= date && date <= until && isDone(row, value)).map(([date]) => date) }));
      return {
        filledBy: named(found.map(({ row }) => row.name)),
        steps: done.flatMap(({ row, days }) => days.map((date) => ({ date, amount: 1, label: row.name, href: `/habits/${row.id}` }))),
        feeds: done.map(({ row, days }) => ({ label: row.name, href: `/habits/${row.id}`, figure: times(days.length, "day") })),
      };
    }
    case "tasks": {
      const found = tasksByIds(source.taskIds);
      const finished = completionTimes(found.map((task) => task.id));
      const steps = found.flatMap((task) => {
        const at = finished.get(task.id);
        const day = at && dayFor(at, hour);
        // Done before the period began still counts: it needn't be done again.
        return day && day <= to ? [{ date: day < from ? from : day, amount: 1, label: task.title }] : [];
      });
      return {
        filledBy: found.length === 0 ? null : found.length === 1 ? found[0].title : `${found.length} tasks`,
        steps,
        feeds: found.map((task) => ({ label: task.title, href: listHref(task.listId), figure: null, done: task.completed })),
        all: found.length,
        nextTask: found.find((task) => !task.completed) ?? null,
      };
    }
    case "list": {
      const list = listLists().find((one) => one.id === source.listId);
      if (!list) return { filledBy: null, steps: [], feeds: [] };
      const href = listHref(list.id);
      const finished = finishedTasks(appDayRange(from, hour).start, appDayRange(to, hour).end, list.id);
      return {
        filledBy: `the ${list.name} list`,
        steps: finished.map((task) => ({ date: dayFor(task.completedAt, hour), amount: 1, label: task.title, href })),
        feeds: [{ label: list.name, href, figure: `${finished.length} done` }],
        nextTask: listTasks({ listId: list.id, limit: 1 })[0] ?? null,
      };
    }
    case "rules_kept": {
      const rows = closedTrades({ from, to, kind: source.kind, side: "futures_forex" });
      const standing = rulesStanding(rows);
      const are = (wanted: RulesStanding) => rows.filter((trade) => standing.get(trade.id) === wanted);
      const [kept, open] = [are("kept"), are("unchecked")];
      return {
        filledBy: `${KIND_LABELS[source.kind].toLowerCase()} trades with every rule kept`,
        steps: kept.map((trade) => ({ date: trade.day, amount: 1, label: trade.name, href: tradeHref(trade.id) })),
        feeds: [
          { label: `${KIND_LABELS[source.kind]} trades, ${SIDE_LABELS.futures_forex.toLowerCase()}`, href: journalPath("futures_forex"), figure: times(rows.length, "trade") },
          // Opens the latest one.
          ...(open.length > 0 ? [{ label: "Not checked yet", href: tradeHref(open[open.length - 1].id), figure: times(open.length, "trade") }] : []),
        ],
        toCheck: open.length,
      };
    }
    case "trades":
    case "pnl": {
      const pnl = source.type === "pnl";
      const side = source.type === "trades" ? source.side : source.currency === SOL_CURRENCY ? "solana" : "futures_forex";
      const rows = closedTrades({ from, to, kind: source.kind, side: side ?? undefined, currency: source.type === "pnl" ? source.currency : undefined });
      const steps = rows.map((trade) => ({ date: trade.day, amount: pnl ? trade.netMinor : 1, label: trade.name, href: tradeHref(trade.id) }));
      const what = `${side === "solana" ? "" : `${KIND_LABELS[source.kind]} `}${pnl ? `results in ${source.currency}` : "trades"}`;
      const label = side === null ? what : side === "solana" ? `${SIDE_LABELS.solana} ${what}` : `${what}, ${SIDE_LABELS.futures_forex.toLowerCase()}`;
      return { filledBy: `${label.charAt(0).toLowerCase()}${label.slice(1)}`.replace(/^solana/, "Solana"), steps, feeds: [{ label, href: journalPath(side ?? "futures_forex"), figure: times(rows.length, "trade") }] };
    }
    case "saved": {
      const list = moneyListItems(true).find((one) => one.id === source.listId);
      if (!list) return { filledBy: null, steps: [], feeds: [] };
      const entries = entriesBetween({ from, to, listId: list.id }).filter((entry) => entry.currency === source.currency);
      const steps = entries.map((entry) => ({ date: entry.date, amount: entry.kind === "income" ? entry.amountMinor : -entry.amountMinor, label: entry.note || (entry.kind === "income" ? "Came in" : "Spent"), href: `/track/money?month=${entry.date.slice(0, 7)}&list=${list.id}` }));
      return { filledBy: `the ${list.name} money list`, steps, feeds: [{ label: list.name, href: `/track/money?list=${list.id}`, figure: goalFigure(steps.reduce((sum, step) => sum + step.amount, 0), source) }] };
    }
    case "profit": {
      const list = source.listId === null ? null : moneyListItems(true).find((one) => one.id === source.listId);
      if (list === undefined) return { filledBy: null, steps: [], feeds: [] };
      const entries = entriesBetween({ from, to, listId: list?.id }).filter((entry) => entry.profit && entry.currency === source.currency);
      const steps = entries.map((entry) => ({ date: entry.date, amount: entry.kind === "income" ? entry.amountMinor : -entry.amountMinor, label: entry.note || (entry.kind === "income" ? "Came in" : "Spent"), href: `/track/money?month=${entry.date.slice(0, 7)}&list=${entry.listId}` }));
      const lists = [...new Map(entries.map((entry) => [entry.listId, entry.listName]))];
      const made = (listId: number) => goalFigure(entries.reduce((sum, entry, i) => (entry.listId === listId ? sum + steps[i].amount : sum), 0), source);
      return { filledBy: list ? `what counts as profit in ${list.name}` : "the money that counts as profit", steps, feeds: lists.map(([listId, label]) => ({ label, href: `/track/money?list=${listId}`, figure: made(listId) })) };
    }
    case "workout_weeks": {
      const weekStart = currentWeekStart();
      const weeks = weeksOf(period, weekStart);
      const days = weeks.length === 0 ? [] : workoutDays(weeks[0], addDays(weeks[weeks.length - 1], 6)).filter((day) => day <= today);
      const inWeek = (week: string) => days.filter((day) => week <= day && day <= addDays(week, 6));
      const steps = weeks.flatMap((week) => {
        const reached = inWeek(week)[source.perWeek - 1];
        if (!reached) return [];
        return [{ date: reached < from ? from : reached > to ? to : reached, amount: 1, label: `Week of ${dayMonth(week)}, ${times(inWeek(week).length, "workout")}`, href: `/track/body?week=${week}` }];
      });
      const current = startOfWeek(today, weekStart);
      return { filledBy: "your workouts", steps, feeds: [{ label: "Body", href: "/track/body", figure: weeks.includes(current) ? `${inWeek(current).length} of ${source.perWeek} this week` : null }] };
    }
  }
}

function viewOf(row: Goal, facts: Facts): GoalView {
  const { id: goalId, name, period, source, yearGoalId, repeats, reachedOn } = row;
  const progress = goalProgress({ reached: reachedOn, source, period, target: row.target ?? facts.all ?? 0, steps: facts.steps, today: currentDay(), added: dayFor(row.createdAt, currentDayEndHour()), weekStart: currentWeekStart() });
  return { id: goalId, name, period, source, yearGoalId, repeats, progress, filledBy: facts.filledBy, toCheck: facts.toCheck ?? 0, withResults: followsLock(source) || (facts.withResults ?? false), nextStep: facts.milestones?.find((one) => one.doneOn === null) ?? null };
}

const goalView = (row: Goal, read = reader()): GoalView => viewOf(row, factsOf(row, read));

function goalRows(period?: string): Goal[] {
  return getDb()
    .select()
    .from(goals)
    .where(and(isNull(goals.deletedAt), period === undefined ? undefined : eq(goals.period, period)))
    .orderBy(asc(goals.sortOrder), asc(goals.id))
    .all();
}

/** Every goal with where it stands, in Egor's order. */
export function listGoals(period?: string): GoalView[] {
  const read = reader();
  return goalRows(period).map((row) => goalView(row, read));
}

export type GoalDetail = GoalView & {
  feeds: GoalFeed[];
  /** Newest first. */
  steps: GoalStep[];
  /** The first of its tasks that is still open. */
  nextTask: { id: number; title: string; dueDate: string | null } | null;
  yearGoal: { id: number; name: string } | null;
  /** The same goal for a later time, once there is one. */
  followedBy: { id: number; period: string } | null;
  /** In Egor's order. Only a goal made of its own steps has them. */
  milestones: MilestoneView[];
  /** The smaller goals that are part of it, the earliest first. */
  monthGoals: GoalView[];
};

export function getGoal(goalId: number): GoalDetail {
  const row = requireGoal(goalId);
  const read = reader();
  const facts = factsOf(row, read);
  const all = goalRows();
  const year = all.find((one) => one.id === row.yearGoalId);
  const follower = all.filter((one) => one.name === row.name && periodKind(row.period) !== "long" && periodKind(one.period) === periodKind(row.period) && one.period > row.period).sort((a, b) => a.period.localeCompare(b.period))[0];
  const view = viewOf(row, facts);
  const next = view.progress.state === "missed" ? null : facts.nextTask;
  return {
    ...view,
    feeds: facts.feeds,
    steps: facts.steps.map((step, index) => ({ step, index })).sort((a, b) => b.step.date.localeCompare(a.step.date) || b.index - a.index).map(({ step }) => step),
    nextTask: next ? { id: next.id, title: next.title, dueDate: next.dueDate } : null,
    yearGoal: year ? { id: year.id, name: year.name } : null,
    milestones: facts.milestones ?? [],
    followedBy: follower ? { id: follower.id, period: follower.period } : null,
    monthGoals: all.filter((one) => one.yearGoalId === goalId).sort((a, b) => periodRange(a.period).from.localeCompare(periodRange(b.period).from) || a.period.length - b.period.length).map((one) => goalView(one, read)),
  };
}

/** Goals that have something to do with a year: its own, its months' and the long ones that run in it. */
export function goalsOfYear(year: string): GoalView[] {
  const { from, to } = periodRange(year);
  return listGoals().filter(({ period }) => periodRange(period).from <= to && periodRange(period).to >= from);
}

/** Long goals running on a day. */
export const longGoalsOn = (date: string): GoalView[] => listGoals().filter(({ period }) => periodKind(period) === "long" && periodRange(period).from <= date && date <= periodRange(period).to);

/** The month's goal on Today: the first that is still open, else the first. null: there is none. */
export function goalOfTheMonth(today = currentDay()): GoalView | null {
  const read = reader();
  let first: GoalView | null = null;
  for (const row of goalRows(today.slice(0, 7))) {
    const goal = goalView(row, read);
    if (goal.progress.state === "open") return goal;
    first ??= goal;
  }
  return first;
}

/** What a goal can be filled from, for the form: what is in use, and what this goal has already. */
export function goalChoices(source?: GoalSource) {
  const has = (type: "habits" | "saved", linkedId: number) => (source?.type === "habits" && type === "habits" ? source.habitIds.includes(linkedId) : (source?.type === "saved" || source?.type === "profit") && type === "saved" && source.listId === linkedId);
  return {
    habits: habitsWithLogs().filter(({ row }) => (row.archivedAt === null && row.type !== "quit") || has("habits", row.id)).map(({ row }) => ({ id: row.id, name: row.name })),
    tasks: listTasks({ limit: 500 }).map((task) => ({ id: task.id, title: task.title, listName: task.listName })),
    /** Those it has, finished ones too. */
    linkedTasks: source?.type === "tasks" ? tasksByIds(source.taskIds).map((task) => ({ id: task.id, title: task.title })) : [],
    lists: listLists().map((list) => ({ id: list.id, name: list.name, openCount: list.openCount })),
    moneyLists: moneyListItems(true).filter((list) => !list.archived || has("saved", list.id)).map((list) => ({ id: list.id, name: list.name })),
    currencies: tradingCurrencies(),
    tradingMode: currentTradingMode(),
  };
}
export type GoalChoices = ReturnType<typeof goalChoices>;

/** The Profit card on the Money page: what this month and this year made, and the goal of each. Null while nothing counts as profit. */
export function profitCard(today = currentDay()) {
  const read = reader();
  const month = today.slice(0, 7);
  const year = today.slice(0, 4);
  const goalIn = (period: string) => {
    const row = goalRows(period).find((goal) => goal.source.type === "profit" && goal.source.listId === null);
    return row ? { ...goalView(row, read), seen: row.seenReachedAt !== null } : null;
  };
  const goalsFor = { month: goalIn(month), year: goalIn(year) };
  const currencyOf = (goal: GoalView | null) => (goal && goalCurrency(goal.source)) ?? HOME_CURRENCY;
  const part = (period: string, goal: ReturnType<typeof goalIn>) => ({ period, goal, ...profitBetween(periodRange(period), currencyOf(goal)) });
  const parts = { month: part(month, goalsFor.month), year: part(year, goalsFor.year) };
  return parts.year.lists.length === 0 && parts.year.others.length === 0 && !goalsFor.month && !goalsFor.year ? null : parts;
}
export type ProfitCardData = NonNullable<ReturnType<typeof profitCard>>;
