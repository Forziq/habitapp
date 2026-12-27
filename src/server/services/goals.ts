// Goals (§11): what is aimed for in a year or a month. Progress is read from what is logged anyway, never typed in.
import { and, asc, eq, isNull, min, max } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { goals, type Goal } from "@/db/schema";
import { dayMonth } from "@/lib/dates";
import { addDays, appDayRange, dayFor, dublinInstant, startOfWeek } from "@/lib/day";
import { canRepeat, currentPeriod, DEFAULT_WORKOUTS_A_WEEK, goalCurrency, goalFigure, goalProgress, isMonthPeriod, isPeriod, nextPeriod, periodRange, weeksOf, type GoalProgress, type GoalSource, type GoalSourceType, type GoalStep } from "@/lib/goals";
import { isDone } from "@/lib/habits";
import { CURRENCIES, HOME_CURRENCY } from "@/lib/money";
import { CURRENCY_RE, journalPath, KIND_LABELS, minorPerUnit, parseDecimal, SIDE_LABELS, SOL_CURRENCY, TRADING_MODES, TRADING_SIDES } from "@/lib/trading";
import { workoutDays } from "./body";
import { invalid, notFound, parseInput } from "./errors";
import { habitsWithLogs, type HabitData } from "./habits";
import { listLists, requireList } from "./lists";
import { entriesBetween, moneyListItems, moneyListNamed, profitBetween, requireMoneyList } from "./money";
import { currentDay, currentDayEndHour, currentTradingMode, currentWeekStart } from "./settings";
import { completionTimes, finishedTasks, listTasks, tasksByIds, type TaskItem } from "./tasks";
import { closedTrades, tradingCurrencies } from "./trading";
import { defined, id } from "./validation";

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
    z.strictObject({ type: z.literal("pnl"), currency: z.string().trim().toUpperCase().regex(CURRENCY_RE, "Use a currency such as USD."), kind: tradesKind }).describe("The trading result after fees in one currency. SOL is the Solana side."),
    z.strictObject({ type: z.literal("saved"), list: z.union([id, z.string().trim().min(1).max(60)]).describe("A money list's name, see money_summary."), currency: z.enum(CURRENCIES).default(HOME_CURRENCY) }).describe("What came into a money list less what was spent from it."),
    z.strictObject({ type: z.literal("profit"), list: z.union([id, z.string().trim().min(1).max(60)]).nullable().default(null).describe("Only this money list, by name. null: everything that counts as profit."), currency: z.enum(CURRENCIES).default(HOME_CURRENCY) }).describe("Profit from reselling and trading with real money: the money entries that count, see money_summary. Everyday spending and pocket money aren't in it."),
    z.strictObject({ type: z.literal("workout_weeks"), perWeek: z.number().int().min(1).max(7).default(DEFAULT_WORKOUTS_A_WEEK).describe("Workouts that make a week count.") }).describe("Counts weeks with enough workout days."),
  ])
  .describe("What fills the goal. Egor never types progress in.");
export type GoalSourceInput = z.input<typeof sourceInput>;

const goalShape = {
  name: z.string().trim().min(1, "Give the goal a name.").max(80),
  period: z.string().refine(isPeriod, "Use a year (2027) or a month (2027-01).").describe("A year (\"2027\") or a month (\"2027-01\")."),
  source: sourceInput,
  target: z.union([z.string().max(30), z.number()]).nullable().optional().describe("How many, or how much money in whole units (\"1000\"). Leave it out for tasks."),
  repeats: z.boolean().optional().describe("Add the next month's or year's goal by itself when this one is over, with the same name, source and target. Not for tasks."),
  yearGoalId: id.nullable().optional().describe("For a month's goal: the goal of the same year it's part of."),
};
export const goalInput = z.strictObject(goalShape);
export type GoalInput = z.input<typeof goalInput>;
export const goalPatch = goalInput.partial();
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
      return source;
  }
}

/** The target as it's stored. */
function checkedTarget(asked: string | number | null | undefined, source: GoalSource, period: string): number | null {
  if (source.type === "tasks") return null;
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

/** Whether a goal of one period can be part of a goal of another. */
const isPartOf = (period: string, parent: string): boolean => isMonthPeriod(period) && !isMonthPeriod(parent) && period.startsWith(parent);

function checkYearGoal(yearGoalId: number | null, period: string, own?: number): void {
  if (yearGoalId === null) return;
  const year = requireGoal(yearGoalId);
  if (yearGoalId === own || !isPartOf(period, year.period)) throw invalid("A month's goal can only be part of a goal for its own year.");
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
  checkYearGoal(yearGoalId, period);
  if (repeats) requireRepeatable(source);
  const db = getDb();
  const last = db.select({ value: max(goals.sortOrder) }).from(goals).get()?.value ?? 0;
  const { id: goalId } = db.insert(goals).values({ name, period, source, target, yearGoalId, repeats, sortOrder: last + 1, updatedAt: new Date() }).returning({ id: goals.id }).get();
  return goalView(requireGoal(goalId));
}

function requireRepeatable(source: GoalSource): void {
  if (!canRepeat(source)) throw invalid("Tasks are done once, so this goal can't repeat.");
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
  const repeats = patch.repeats ?? (before.repeats && canRepeat(source));
  if (patch.repeats) requireRepeatable(source);
  // A new period leaves the old year's goal behind.
  const yearGoalId = patch.yearGoalId !== undefined ? patch.yearGoalId : period === before.period ? before.yearGoalId : null;
  if (yearGoalId !== before.yearGoalId) checkYearGoal(yearGoalId, period, goalId);
  if (period !== before.period && !isMonthPeriod(before.period)) getDb().update(goals).set({ yearGoalId: null }).where(eq(goals.yearGoalId, goalId)).run();
  getDb().update(goals).set({ ...defined({ name: patch.name }), period, source, target, yearGoalId, repeats, updatedAt: new Date() }).where(eq(goals.id, goalId)).run();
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
            yearGoalId: parent && isPartOf(period, parent.period) ? parent.id : null,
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

// Reading ------------------------------------------------------------------------------------

/** Something that fills a goal, and where to find it. */
export type GoalFeed = { label: string; href: string; figure: string | null; /** Tasks only. */ done?: boolean };

export type GoalView = {
  id: number;
  name: string;
  period: string;
  source: GoalSource;
  yearGoalId: number | null;
  /** The next one is added by itself when this one is over. */
  repeats: boolean;
  progress: GoalProgress;
  /** "Reading", "4 tasks", "College list". null: everything that filled it has been deleted. */
  filledBy: string | null;
};

type Facts = { filledBy: string | null; steps: GoalStep[]; feeds: GoalFeed[]; /** For a goal without its own target. */ all?: number; nextTask?: TaskItem | null };

/** Reads the habits once, however many goals look at them. */
function reader() {
  let habits: HabitData[] | null = null;
  return { habits: () => (habits ??= habitsWithLogs()) };
}

const times = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const named = (names: string[]) => (names.length === 0 ? null : names.length <= 2 ? names.join(" and ") : `${names[0]} and ${names.length - 1} more`);

/** Everything a source has logged in the period, up to today. */
function factsOf(source: GoalSource, period: string, read: ReturnType<typeof reader>): Facts {
  const { from, to } = periodRange(period);
  const today = currentDay();
  const until = to < today ? to : today;
  const hour = currentDayEndHour();
  const listHref = (listId: number) => `/tasks/${listLists().find((list) => list.id === listId)?.isInbox ? "inbox" : listId}`;

  switch (source.type) {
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
    case "trades":
    case "pnl": {
      const pnl = source.type === "pnl";
      const side = source.type === "trades" ? source.side : source.currency === SOL_CURRENCY ? "solana" : "futures_forex";
      const rows = closedTrades({ from, to, kind: source.kind, side: side ?? undefined, currency: source.type === "pnl" ? source.currency : undefined });
      const steps = rows.map((trade) => ({ date: trade.day, amount: pnl ? trade.netMinor : 1, label: trade.name, href: `/track/trading/${trade.id}` }));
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
  const { id: goalId, name, period, source, yearGoalId, repeats } = row;
  const progress = goalProgress({ source, period, target: row.target ?? facts.all ?? 0, steps: facts.steps, today: currentDay(), added: dayFor(row.createdAt, currentDayEndHour()), weekStart: currentWeekStart() });
  return { id: goalId, name, period, source, yearGoalId, repeats, progress, filledBy: facts.filledBy };
}

const goalView = (row: Goal, read = reader()): GoalView => viewOf(row, factsOf(row.source, row.period, read));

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
  /** For a year's goal: the months' goals that are part of it, the earliest first. */
  monthGoals: GoalView[];
};

export function getGoal(goalId: number): GoalDetail {
  const row = requireGoal(goalId);
  const read = reader();
  const facts = factsOf(row.source, row.period, read);
  const all = goalRows();
  const year = all.find((one) => one.id === row.yearGoalId);
  const follower = all.filter((one) => one.name === row.name && isMonthPeriod(one.period) === isMonthPeriod(row.period) && one.period > row.period).sort((a, b) => a.period.localeCompare(b.period))[0];
  const view = viewOf(row, facts);
  const next = view.progress.state === "missed" ? null : facts.nextTask;
  return {
    ...view,
    feeds: facts.feeds,
    steps: facts.steps.map((step, index) => ({ step, index })).sort((a, b) => b.step.date.localeCompare(a.step.date) || b.index - a.index).map(({ step }) => step),
    nextTask: next ? { id: next.id, title: next.title, dueDate: next.dueDate } : null,
    yearGoal: year ? { id: year.id, name: year.name } : null,
    followedBy: follower ? { id: follower.id, period: follower.period } : null,
    monthGoals: all.filter((one) => one.yearGoalId === goalId).sort((a, b) => a.period.localeCompare(b.period)).map((one) => goalView(one, read)),
  };
}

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
