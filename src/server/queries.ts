// Read side for the screens. Every exported function checks the session.
import { cookies } from "next/headers";
import { cache } from "react";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { passkeys, pushSubscriptions, type Settings } from "@/db/schema";
import { DEFAULT_ACCENT } from "@/lib/accent";
import { timeAgo } from "@/lib/dates";
import { addDays, dayClock, dayFor, isValidDate, startOfWeek } from "@/lib/day";
import { nextMarketDay } from "@/lib/market-days";
import { addMonths, monthRange } from "@/lib/money";
import { averageOf } from "@/lib/grades";
import { linkChoices, todayCount, type LinkChoice } from "@/lib/habits";
import { DRAFT_SOURCES, type BrainKind, type IdeaSort, type RecordRef } from "@/lib/brain";
import { COMING_UP_DAYS } from "@/lib/people";
import { momentOf } from "@/lib/schedule";
import { LOGGED_SOURCES, SOL_CURRENCY, sideOf, type TradingSide } from "@/lib/trading";
import { calmOf, DEFAULT_CALM_SETTINGS } from "@/lib/trading-calm";
import { getCurrentUser, requireUser } from "@/server/auth/session";
import { calendarFeedUrl } from "@/server/calendar";
import { env } from "@/server/env";
import { listQueue } from "@/server/services/ai-queue";
import { UPCOMING_DAYS, eventsBetween, listCalendars } from "@/server/services/calendars";
import { listClassChanges } from "@/server/services/class-changes";
import { linkStatus } from "@/server/services/class-link";
import { classModules, classesBetween, listSeries, nextClass } from "@/server/services/classes";
import { bodyInUse, bodyWeek, workoutHabits } from "@/server/services/body";
import { listIdeaCategories } from "@/server/services/idea-categories";
import { marksBetween } from "@/server/services/day-marks";
import { getCockpit } from "@/server/services/cockpit";
import { listCountdowns } from "@/server/services/countdowns";
import { trackingState } from "@/server/services/parcel-tracking";
import { getParcel, listParcels } from "@/server/services/parcels";
import { whenText } from "@/lib/parcels";
import { isMonthPeriod } from "@/lib/goals";
import { getGoal, goalChoices, listGoals, profitCard } from "@/server/services/goals";
import { getGrades, listGrades } from "@/server/services/grades";
import { getPracticeAccount, listAttempts, listPracticeAccounts } from "@/server/services/practice";
import { getTradingAccount, listPropAccounts } from "@/server/services/prop-firms";
import { habitHistory, habitOverview, type HabitHistory } from "@/server/services/habit-stats";
import { listHabits } from "@/server/services/habits";
import { inboxCount, listInbox, listKept, oldestInboxItem } from "@/server/services/inbox";
import { listLists } from "@/server/services/lists";
import { MEDIA_TABS, tabOf, type MediaTab, type ReadingPrompt } from "@/lib/media";
import { mediaShelf, openBooks } from "@/server/services/books";
import { getCollection, listCollections } from "@/server/services/collections";
import { listMedia } from "@/server/services/media-items";
import { listTaste, pageArt, pageDesign, type PageDesign } from "@/server/services/media-pages";
import { newScenes, scenesQueued, titleBackground, titleLook } from "@/server/services/media-scenes";
import { listPerfumes } from "@/server/services/perfumes";
import { wearQueue } from "@/server/services/perfume-wear";
import { larp } from "@/lib/perfume-larp";
import { LARP_COOKIE } from "@/lib/perfumes";
import { brainCounts, getBrainItem, lessonDraftOf, lessonOfTheDay, listBrain, waitingInBrain } from "@/server/services/brain";
import { linksOf } from "@/server/services/links";
import { comingBirthdays, getPerson, listGroups, listPeople } from "@/server/services/people";
import { getBook, habitsAbout, possibleSources, waitingReading } from "@/server/services/reading";
import { ServiceError } from "@/server/services/errors";
import { quarterOf } from "@/lib/reviews";
import { listQuarters, quarterReview, waitingQuarter } from "@/server/services/quarter-reviews";
import { changeFor, listReviews, monthReview, reviewsDue, weekReview } from "@/server/services/reviews";
import { storedNews } from "@/server/services/news";
import { categoryItems } from "@/server/services/money-categories";
import { moneyCharts } from "@/server/services/money-charts";
import { moneyInUse, moneyListItems, moneyMonth, sumEntries, usualListId } from "@/server/services/money";
import { waitingShots } from "@/server/services/money-shots";
import { publicSettings, settingsFor } from "@/server/services/settings";
import { openSolanaPositions } from "@/server/services/solana-positions";
import { activeWallet, solanaStatus } from "@/server/services/solana-sync";
import { healthOn } from "@/server/services/health";
import { nextMorning, recentAlarms, sleepSettings, wakeWeek } from "@/server/services/sleep";
import { listSavedSplits, listSplitGroups, splitYear, usualSplitGroup } from "@/server/services/splits";
import { listSubscriptions, suggestedSubscriptions } from "@/server/services/subscriptions";
import { countUpcoming, taskView, type TaskView } from "@/server/services/tasks";
import { listTemplates } from "@/server/services/templates";
import { getToday, todayHabits } from "@/server/services/today";
import { accountBalances } from "@/server/services/balances";
import { activityTokens, listActivity } from "@/server/services/activity";
import { listAppPasswords, listExtensionTokens, listMt5Tokens, listRevokedTokens, listTokens, listWidgetTokens } from "@/server/services/tokens";
import { listTemplates as listTradeTemplates, recentImports } from "@/server/services/trade-import";
import { getPlan, openPlans } from "@/server/services/trade-plans";
import { candlesOf } from "@/server/services/candles";
import { getLearning, videoPage } from "@/server/services/learning";
import { listMt5Accounts } from "@/server/services/mt5";
import { getSetup, setupResults } from "@/server/services/setups";
import { getSession, getTrade, getTradingStats, hasTrades, latestReviews, listTrades, linkableTrades, tradesNeedingDetails, tradesToLookAt, tradingLists, tradingToday } from "@/server/services/trading";
import { getTradingDay, journalDays, tradingLock } from "@/server/services/trading-days";
import { getRecentForm, sizeNoteOf } from "@/server/services/trading-form";
import { getWrapped, wrappedYears } from "@/server/services/wrapped";

/** Before any trade: the "All" range. */
const EVERYTHING_FROM = "2000-01-01";

export async function getAppContext(): Promise<{ settings: Settings; today: string }> {
  const user = await requireUser();
  const s = settingsFor(user.id);
  return { settings: s, today: dayFor(new Date(), s.dayEndHour) };
}

export type Appearance = Pick<Settings, "theme" | "darkStyle" | "motion" | "pageMotion" | "accent"> & { /** Trading results in the text colour. */ neutralResults: boolean };

/** Theme, motion and accent for <html>, so the first paint is right. Signed out, the app follows the device. */
export const getAppearance = cache(async (): Promise<Appearance> => {
  const user = await getCurrentUser();
  if (!user) return { theme: "system", darkStyle: "graphite", motion: "full", pageMotion: "glide", accent: DEFAULT_ACCENT, neutralResults: DEFAULT_CALM_SETTINGS.tradingNeutralColours };
  const { theme, darkStyle, motion, pageMotion, accent, tradingNeutralColours } = settingsFor(user.id);
  return { theme, darkStyle, motion, pageMotion, accent, neutralResults: tradingNeutralColours };
});

/** What the bars need: the lists and counts in the desktop sidebar, and timetable changes to answer. */
export async function getShell() {
  const { today, settings: s } = await getAppContext();
  const day = getToday(today);
  const lists = listLists();
  const habits = todayCount(listHabits(today).filter((h) => !h.archived));
  return {
    today,
    counts: {
      today: day.overdue.length + day.dueToday.length,
      tasks: lists.reduce((sum, list) => sum + list.openCount, 0),
      habitsDue: habits.due,
      habitsDone: habits.done,
      upcoming: countUpcoming(today),
      toSort: inboxCount(),
    },
    lists,
    classChanges: listClassChanges(),
    tradingSide: s.tradingSide,
    calm: calmOf(s),
    lock: tradingLock(),
    books: openBooks(),
    demo: env.demo,
  };
}

export async function getImportView() {
  await requireUser();
  return { link: linkStatus(), now: Date.now() };
}

export async function getHabitsView() {
  const { settings: s, today } = await getAppContext();
  const { habits, ...stats } = habitOverview(today, s.weekStart);
  return { ...stats, today, active: habits.filter((h) => !h.archived), archived: habits.filter((h) => h.archived) };
}

export async function getHabitDetail(id: number): Promise<({ today: string; waiting: ReadingPrompt[]; linkable: LinkChoice[] } & HabitHistory) | null> {
  const { settings: s, today } = await getAppContext();
  try {
    return { today, waiting: waitingReading(today).filter((prompt) => prompt.habitId === id), linkable: linkChoices(listHabits(today), id), ...habitHistory(id, today, s.weekStart) };
  } catch (error) {
    if (error instanceof ServiceError) return null;
    throw error;
  }
}

/** The cockpit. */
export async function getTodayView() {
  const { settings: s, today } = await getAppContext();
  const all = habitOverview(today, s.weekStart).habits;
  // Due today, weekly ones (any day counts), or done today though it wasn't due.
  const habits = todayHabits(all);
  return {
    today,
    now: Date.now(),
    dayEndHour: s.dayEndHour,
    anyHabits: all.some((h) => !h.archived),
    linkable: linkChoices(all),
    habits,
    streakAlert: s.streakAlertOn ? s.streakAlertTime : null,
    lists: listLists(),
    modules: classModules(),
    tradingLists: tradingLists(false, "futures_forex"),
    ...getCockpit(today, habits, s),
  };
}

export type TodayViewData = Awaited<ReturnType<typeof getTodayView>>;

/** The Sleep tab: this week's wake-up times, the settings and the last alarms. */
export async function getSleepView() {
  const { today } = await getAppContext();
  return { today, week: wakeWeek(), settings: sleepSettings(), alarms: recentAlarms(7) };
}

/** A week of sleep, steps and workouts next to the one before. A week that hasn't come yet shows this one. */
export async function getBodyView(date?: string) {
  const { today } = await getAppContext();
  const week = bodyWeek(date && date < today ? date : today);
  return { today, week, inUse: bodyInUse(), workoutHabits: workoutHabits() };
}

export type BodyViewData = Awaited<ReturnType<typeof getBodyView>>;

/** Every goal, what a new one can be filled from, and which review is waiting. */
export async function getGoalsView() {
  const { today } = await getAppContext();
  return { today, goals: listGoals(), choices: goalChoices(), due: { ...reviewsDue(), quarter: waitingQuarter() }, aim: changeFor(today.slice(0, 7)), countdown: listCountdowns(today).filter((one) => one.state !== "past").sort((a, b) => a.daysLeft - b.daysLeft)[0] ?? null, years: wrappedYears() };
}

export async function getReviewsView() {
  const { settings: s, today } = await getAppContext();
  return { today, due: { ...reviewsDue(), quarter: waitingQuarter() }, reviewDay: s.reviewDay, reviews: listReviews(), quarters: listQuarters() };
}

/** null: there is no such week or month, or it hasn't come yet. */
export async function getWeekReview(date: string) {
  await requireUser();
  return orNull(() => ({ ...weekReview(date), tradingLocked: tradingLock().locked }));
}

export async function getMonthReview(month: string) {
  await requireUser();
  return orNull(() => ({ ...monthReview(month), tradingLocked: tradingLock().locked }));
}

/** null: there is no such quarter, or it has no review and isn't the one to do. */
export async function getQuarterReview(quarter: string) {
  await requireUser();
  const review = orNull(() => quarterReview(quarter));
  return review && (review.id !== null || quarter >= quarterOf(review.today)) ? review : null;
}

/** A year or a month, or the latest year. null: there is no such one, or it hasn't come yet. */
export async function getWrappedView(period?: string) {
  await requireUser();
  return orNull(() => ({ ...getWrapped(period), tradingLocked: tradingLock().locked }));
}

function orNull<T>(read: () => T): T | null {
  try {
    return read();
  } catch (error) {
    if (error instanceof ServiceError) return null;
    throw error;
  }
}

export async function getGoalView(id: number) {
  const { today } = await getAppContext();
  try {
    const month = today.slice(0, 7);
    const goal = getGoal(id);
    const [first, second] = goal.period === month ? listGoals(month) : [];
    return {
      today,
      goal,
      /** There is another goal this month, and that one is on Today. */
      canGoFirst: second !== undefined && first.id !== id,
      yearGoals: listGoals().filter((one) => !isMonthPeriod(one.period)).map(({ id: yearId, name, period }) => ({ id: yearId, name, period })),
      choices: goalChoices(goal.source),
    };
  } catch (error) {
    if (error instanceof ServiceError) return null;
    throw error;
  }
}

/** The journal: today, plans waiting for an answer, and the days in the chosen range. */
export const STATS_RANGES = ["month", "90", "all"] as const;
export type StatsRange = (typeof STATS_RANGES)[number];
const STATS_DAYS = 90;

type JournalQuery = {
  /** Which page he asked for. Left out, a day the market is closed opens on the study desk. */
  view?: "desk" | "journal";
  /** The practice on past charts, apart from both modes and always all of it: it carries the charts' dates. */
  backtests: boolean;
  month?: string;
  range: StatsRange;
  source?: (typeof LOGGED_SOURCES)[number];
  tag?: string;
  currency?: string;
};

/** The first and last day the stats are about: the month on show, the last 90 days or everything. */
function statsDates(range: StatsRange, month: { from: string; end: string }, today: string) {
  if (range === "month") return { from: month.from, to: month.end };
  return { from: range === "all" ? EVERYTHING_FROM : addDays(today, 1 - STATS_DAYS), to: today };
}

/** The futures and forex side: today, one month's days and the stats, all in the mode it's in. */
export async function getJournalView({ view, backtests, month: asked, range, source, tag, currency }: JournalQuery) {
  const { settings: s, today } = await getAppContext();
  const mode = s.tradingMode;
  const kind = backtests ? "backtest" : mode;
  const month = asked && asked < today.slice(0, 7) ? asked : today.slice(0, 7);
  const { from, to } = monthRange(month);
  const end = to < today ? to : today;
  const day = getTradingDay(today);
  const trades = day.trades.filter((trade) => trade.kind === kind);
  const dates = statsDates(backtests ? "all" : range, { from, end }, today);
  const stats = getTradingStats({ ...dates, side: "futures_forex", source, kind, tag, currency });
  const shut = day.closed !== null && trades.length === 0;
  const opens = nextMarketDay(today);
  return {
    /** What he asked for, which the page's own links keep. */
    view,
    /** The study desk, in place of the journal: on the closed day itself, and never for backtests. */
    desk: !backtests && (view === "desk" || (shut && view !== "journal")) ? { closed: day.closed, learning: getLearning(), looks: tradesToLookAt(mode, today), opens: getSession(opens) } : null,
    today,
    mode,
    backtests,
    month,
    weekStart: s.weekStart,
    range,
    source: source ?? "",
    tag: tag ?? "",
    ...journalDays({ from: backtests ? EVERYTHING_FROM : from, to: backtests ? today : end, source, kind, tag }),
    /** Today as it is, for the wrap-up, and with this mode's trades only. */
    whole: day,
    current: { ...day, trades, session: { ...day.session, trades: trades.length } },
    unanswered: backtests ? [] : openPlans().filter((plan) => plan.overdue && plan.kind === mode),
    stats,
    recent: getRecentForm({ side: "futures_forex", kind, currency: stats.currency }),
    lists: tradingLists(false, "futures_forex"),
    sources: LOGGED_SOURCES,
    /** Practice accounts in Paper mode, real ones in Live. */
    propAccounts: backtests ? [] : mode === "paper" ? listPracticeAccounts() : listPropAccounts(),
    /** What the accounts of this mode hold now. */
    balances: backtests ? [] : accountBalances(mode),
    news: storedNews(),
    newsFilter: s.newsFilter,
    reviews: latestReviews("futures_forex", kind),
    gaps: tradesNeedingDetails({ ...dates, side: "futures_forex", kind }),
    /** Nothing was ever logged in this mode. */
    empty: !hasTrades("futures_forex", kind),
    now: Date.now(),
  };
}
export type JournalViewData = Awaited<ReturnType<typeof getJournalView>>;

/** The Solana side: the wallet, today, what's still open, one month's days and the stats. */
export async function getSolanaJournal({ month: asked, range, tag }: Pick<JournalQuery, "month" | "range" | "tag">) {
  const { settings: s, today } = await getAppContext();
  const month = asked && asked < today.slice(0, 7) ? asked : today.slice(0, 7);
  const { from, to } = monthRange(month);
  const end = to < today ? to : today;
  const side = "solana";
  return {
    today,
    month,
    weekStart: s.weekStart,
    range,
    tag: tag ?? "",
    ...journalDays({ from, to: end, side, tag }),
    current: getTradingDay(today, side),
    open: openSolanaPositions(),
    stats: getTradingStats({ ...statsDates(range, { from, end }, today), side, tag }),
    recent: getRecentForm({ side, kind: "live", currency: SOL_CURRENCY }),
    lists: tradingLists(false, side),
    wallet: solanaStatus(),
    reviews: latestReviews(side),
    now: Date.now(),
  };
}
export type SolanaJournalData = Awaited<ReturnType<typeof getSolanaJournal>>;

export async function getTradingDayView(date: string, side: TradingSide) {
  const { settings: s, today } = await getAppContext();
  if (!isValidDate(date) || date > today) return null;
  return { today, now: Date.now(), mode: s.tradingMode, day: getTradingDay(date, side), lists: tradingLists(false, side), news: storedNews(), newsFilter: s.newsFilter };
}

export async function getPlanDetail(id: number) {
  const { today } = await getAppContext();
  try {
    const plan = getPlan(id);
    return { today, plan, lists: tradingLists(false, "futures_forex"), linkable: plan.tradeId === null ? linkableTrades(plan) : [] };
  } catch (error) {
    if (error instanceof ServiceError) return null;
    throw error;
  }
}

export async function getTradeView(id: number) {
  const { today } = await getAppContext();
  try {
    const trade = getTrade(id);
    return { today, now: Date.now(), trade, sizeNote: sizeNoteOf(id), market: candlesOf(id), lists: tradingLists(false, sideOf(trade.source)) };
  } catch (error) {
    if (error instanceof ServiceError) return null;
    throw error;
  }
}

export async function getTradeImportView() {
  const { settings: s } = await getAppContext();
  return { mode: s.tradingMode, templates: listTradeTemplates(), accounts: tradingLists().accounts, imports: recentImports() };
}

/** How many of an account's latest trades its page shows. */
const ACCOUNT_TRADES = 5;

export async function getAccountView(accountId: number) {
  const { settings: s, today } = await getAppContext();
  try {
    const account = getTradingAccount(accountId);
    return {
      today,
      mode: s.tradingMode,
      now: Date.now(),
      account,
      practice: account.practice ? { account: getPracticeAccount(accountId), history: listAttempts(accountId) } : null,
      trades: listTrades({ from: EVERYTHING_FROM, accountId, limit: ACCOUNT_TRADES }).trades,
      lists: tradingLists(),
    };
  } catch (error) {
    if (error instanceof ServiceError) return null;
    throw error;
  }
}
export type AccountViewData = NonNullable<Awaited<ReturnType<typeof getAccountView>>>;

const isShown = ({ inUse }: PageDesign) => inUse !== null && inUse.broken === null;

/** Media: every film, show, book and game, and the ticks that still want a summary. */
export async function getMediaView() {
  const { today } = await getAppContext();
  // The titles are in items: a collection only says where each one stands in it.
  const collections = listCollections().map(({ items, ...collection }) => ({ ...collection, places: items.map(({ id, section, tag, note }) => ({ id, section, tag, note })) }));
  const items = mediaShelf();
  const designs = Object.fromEntries(MEDIA_TABS.map((tab) => [tab, pageDesign({ tab })])) as Record<MediaTab, PageDesign>;
  const drawn = items.filter(({ kind }) => isShown(designs[tabOf(kind)]));
  return { today, items, collections, waiting: waitingReading(today), newBackgrounds: newScenes().length, designs, art: pageArt(drawn.map(({ id }) => id)) };
}

/** One theme or collection, and the titles that could still go in it. */
export async function getCollectionView(collectionId: number) {
  const { today } = await getAppContext();
  const collection = orNull(() => getCollection(collectionId));
  if (!collection) return null;
  const inside = new Set(collection.items.map(({ id }) => id));
  const others = listMedia().filter(({ id }) => !inside.has(id)).map(({ id, kind, title, year, creator }) => ({ id, kind, title, year, creator }));
  const design = pageDesign({ collectionId });
  return { today, collection, others, design, art: isShown(design) ? pageArt([...inside]) : {} };
}

/** Whether larp mode is on in this browser. */
export const isLarping = async () => (await cookies()).get(LARP_COOKIE)?.value === "1";

/** His perfumes as they are shown: in larp mode Essence Vault's pass for their originals. */
export async function getPerfumes() {
  await requireUser();
  const all = listPerfumes();
  return (await isLarping()) ? larp(all) : all;
}

/** One perfume, and the others it is compared with. */
export async function getPerfumeView(perfumeId: number) {
  const all = await getPerfumes();
  const perfume = all.find(({ id }) => id === perfumeId);
  return perfume ? { perfume, all, wear: wearQueue() } : null;
}

/** Brain's first page: the lesson of the day, what was suggested, and how much is on each shelf. */
export async function getBrainView() {
  const { today } = await getAppContext();
  const media = { watch: 0, book: 0, game: 0, perfume: listPerfumes().length };
  for (const { kind } of listMedia()) media[tabOf(kind)]++;
  return { today, categories: listIdeaCategories(), lesson: lessonOfTheDay(today), waiting: waitingInBrain(), counts: { ...brainCounts(), people: listPeople().length, media } };
}

/** What only the Ideas shelf has. */
const ideaExtras = (kind: BrainKind, sort: IdeaSort) => ({ categories: kind === "idea" ? listIdeaCategories() : [], sort });

/** One shelf, for the layout and the page inside it. */
export const getShelfView = cache(async (kind: BrainKind) => {
  const { today, settings: s } = await getAppContext();
  return { today, kind, items: listBrain(kind), waiting: waitingInBrain().filter((item) => item.kind === kind), ...ideaExtras(kind, s.ideaSort), lesson: kind === "lesson" ? lessonOfTheDay(today) : null };
});

export async function getBrainItemView(itemId: number) {
  const { today } = await getAppContext();
  const item = orNull(() => getBrainItem(itemId));
  return item && { today, item, categories: listIdeaCategories() };
}

/** What belongs with a record, and the lesson being drafted from it. */
export async function getRecordLinks(ref: RecordRef) {
  await requireUser();
  const source = DRAFT_SOURCES.find((type) => type === ref.type);
  return { links: linksOf(ref), draft: source ? lessonDraftOf({ type: source, id: ref.id }) : null };
}

/** The list of people, for the layout and the page inside it. */
export const getPeopleView = cache(async () => {
  const { today } = await getAppContext();
  return { people: listPeople(), groups: listGroups(), coming: comingBirthdays(today, COMING_UP_DAYS) };
});

export async function getPersonView(personId: number) {
  const { today } = await getAppContext();
  const person = orNull(() => getPerson(personId));
  return person && { today, person, groups: listGroups() };
}

/** What a title is in, and what the one he came from says about it. */
function standsIn(mediaId: number, from: number | null) {
  const own = listCollections().filter(({ items }) => items.some(({ id }) => id === mediaId));
  const came = own.find(({ id }) => id === from);
  const place = came?.items.find(({ id }) => id === mediaId);
  return {
    collections: own.map(({ id, name, style }) => ({ id, name, style })),
    from: came && place ? { id: came.id, name: came.name, style: came.style, note: place.note, section: place.section, tag: place.tag } : null,
  };
}
export type StandsIn = ReturnType<typeof standsIn>;

/** What a title's page looks like. Null: it has no poster, so it keeps the app's own look. */
export const getTitleLook = cache(async (mediaId: number) => {
  const { accent } = await getAppearance();
  return orNull(() => titleLook(mediaId, accent));
});

/** What Claude has drawn and he hasn't answered yet, and how many are still to come in the next batch. */
export async function getNewBackgrounds() {
  await requireUser();
  const { accent } = await getAppearance();
  const titles = new Map(listMedia().map((item) => [item.id, item]));
  const items = newScenes().flatMap(({ id }) => {
    const [item, look] = [titles.get(id), titleLook(id, accent)];
    return item && look ? [{ item, ground: look.ground, scene: look.scene }] : [];
  });
  return { items, queued: scenesQueued() };
}
export type NewBackground = Awaited<ReturnType<typeof getNewBackgrounds>>["items"][number];

export async function getMediaItem(mediaId: number, from: number | null) {
  const { today } = await getAppContext();
  const item = listMedia().find(({ id }) => id === mediaId);
  return item ? { today, item, look: await getTitleLook(mediaId), background: titleBackground(mediaId), ...standsIn(mediaId, from) } : null;
}

export async function getBookView(bookId: number, from: number | null) {
  const { today } = await getAppContext();
  const book = orNull(() => getBook(bookId));
  return book && { today, book, look: await getTitleLook(bookId), background: titleBackground(bookId), possible: possibleSources(), about: habitsAbout(bookId), next: openBooks(), ...standsIn(bookId, from) };
}

export async function getGradesView() {
  await requireUser();
  return { modules: listGrades() };
}

export async function getGradeModuleView(module: string) {
  await requireUser();
  try {
    return { module: getGrades(module) };
  } catch (error) {
    if (error instanceof ServiceError) return null;
    throw error;
  }
}

export async function getVideoView(id: number) {
  await requireUser();
  return videoPage(id);
}
export type VideoViewData = NonNullable<Awaited<ReturnType<typeof getVideoView>>>;

/** A setup's page, with what it came to on one side of the journal: its own, or the one he comes from. */
export async function getSetupView(id: number, from?: TradingSide) {
  const { today } = await getAppContext();
  try {
    const setup = getSetup(id);
    const side = setup.side ?? from ?? "futures_forex";
    return { today, side, setup, ...setupResults(setup, side) };
  } catch (error) {
    if (error instanceof ServiceError) return null;
    throw error;
  }
}
export type SetupViewData = NonNullable<Awaited<ReturnType<typeof getSetupView>>>;

export async function getTradingListsView(side: TradingSide) {
  await requireUser();
  return { side, lists: tradingLists(true, side) };
}

/** Renewals this close are on the Money page itself. */
const RENEWS_SOON_DAYS = 7;

/** A month of Money, of every list or one. A month that hasn't come yet shows the current one. */
export async function getMoneyView({ month: asked, list }: { month?: string; list?: number }) {
  const { settings: s, today } = await getAppContext();
  const current = today.slice(0, 7);
  const month = asked && asked < current ? asked : current;
  const lists = moneyListItems(true);
  const chosen = lists.find((one) => one.id === list) ?? null;
  const soon = addDays(today, RENEWS_SOON_DAYS);
  const subscriptions = listSubscriptions().filter((one) => !chosen || one.listId === chosen.id);
  const shown = moneyMonth(month, chosen?.id);
  return {
    today,
    month,
    weekStart: s.weekStart,
    previous: addMonths(month, -1),
    next: month < current ? addMonths(month, 1) : null,
    lists,
    chosen,
    usualList: chosen && !chosen.archived ? chosen.id : usualListId(),
    renewsSoon: month === current ? subscriptions.filter((one) => one.nextRenewal <= soon) : [],
    /** Payments that look like a subscription. */
    suggested: month === current && !chosen ? suggestedSubscriptions().length : 0,
    /** For the calendar. */
    renewals: subscriptions.filter((one) => one.nextRenewal.startsWith(month)),
    /** Only on the whole of the current month: a list or an earlier month has its own figures. */
    profit: month === current && !chosen ? { card: profitCard(today), choices: goalChoices(), yearGoals: listGoals().filter((one) => !isMonthPeriod(one.period)).map(({ id, name, period }) => ({ id, name, period })) } : null,
    shots: waitingShots(),
    splits: { groups: listSplitGroups(), usual: usualSplitGroup() },
    /** To pick from. */
    choices: categoryItems(),
    ...shown,
    ...moneyCharts({ month, today, currency: shown.currency, listId: chosen?.id }),
  };
}

export type MoneyView = Awaited<ReturnType<typeof getMoneyView>>;

/** Every list with what this month came to. */
export async function getMoneyListsView() {
  const { today } = await getAppContext();
  const { entries } = moneyMonth(today.slice(0, 7));
  return { today, lists: moneyListItems(true).map((list) => ({ ...list, sums: sumEntries(entries.filter((entry) => entry.listId === list.id)) })) };
}

export async function getStatementView() {
  await getAppContext();
  return { lists: moneyListItems(), usualList: usualListId() };
}

export async function getSubscriptionsView() {
  const { settings: s, today } = await getAppContext();
  return { today, lists: moneyListItems(true), usualList: usualListId(), renewalDays: s.renewalDays, subscriptions: listSubscriptions(), suggested: suggestedSubscriptions() };
}

export async function getSplitsView() {
  const { today } = await getAppContext();
  return { today, groups: listSplitGroups(true), saved: listSavedSplits(), year: splitYear(today) };
}

/** The week of a date, from Monday: week numbers of a term start there, whatever the calendars start on. */
export async function getClassesView(date?: string) {
  const { settings: s, today } = await getAppContext();
  const week = startOfWeek(date ?? today);
  const sunday = addDays(week, 6);
  return {
    today,
    now: Date.now(),
    dayEndHour: s.dayEndHour,
    week,
    classes: classesBetween(week, sunday),
    series: listSeries(),
    next: nextClass(sunday),
  };
}

/** Track's rows and their counts. */
export async function getTrackView() {
  const { settings: s, today } = await getAppContext();
  const now = Date.now();
  const clock = dayClock(new Date(now), s.dayEndHour);
  const { overdue, dueToday } = getToday(today);
  const habits = todayCount(listHabits(today).filter((h) => !h.archived));
  const classes = classesBetween(today, today).filter((one) => one.status !== "cancelled");
  const oldest = oldestInboxItem();
  const { coming } = listParcels();
  return {
    today,
    parcels: { count: coming.length, next: coming.map((one) => whenText(one, today)).find((when) => when !== null && !when.startsWith("Was"))?.replace(/^(Today|Tomorrow|By)/, (word) => word.toLowerCase()) ?? null },
    dayEnd: `${String(s.dayEndHour).padStart(2, "0")}:00`,
    toSort: inboxCount(),
    oldestNote: oldest && timeAgo(oldest, now),
    habits,
    tasks: { due: dueToday.length, overdue: overdue.length },
    classNow: classes.find((one) => momentOf(one, today, clock) === "now") ?? null,
    nextClass: classes.find((one) => momentOf(one, today, clock) === "later") ?? nextClass(today),
    wake: nextMorning(),
    trading: tradingToday(),
    tradingSide: s.tradingSide,
    grades: averageOf(listGrades()),
    body: { ...bodyWeek().summary, stepsToday: healthOn(today)?.steps ?? null },
    money: { active: moneyInUse(), month: moneyMonth(today.slice(0, 7)).total },
  };
}

/** "To sort": captured notes waiting, and those kept for the trading journal. */
export async function getInboxView() {
  await requireUser();
  return { now: Date.now(), items: listInbox(), kept: listKept() };
}

export async function getTasksView(view: TaskView) {
  const { today } = await getAppContext();
  const content = taskView(view, today);
  if (!content) return null;
  const { overdue, dueToday } = getToday(today);
  return {
    today,
    ...content,
    lists: listLists(),
    events: view.kind === "upcoming" ? eventsBetween(addDays(today, 1), addDays(today, UPCOMING_DAYS)) : [],
    marks: view.kind === "upcoming" ? marksBetween(addDays(today, 1), addDays(today, UPCOMING_DAYS), today) : [],
    counts: { today: overdue.length + dueToday.length, upcoming: countUpcoming(today) },
    modules: classModules(),
  };
}

export async function getTemplatesView() {
  const { today } = await getAppContext();
  return { today, lists: listLists(), templates: listTemplates() };
}

export type SettingsView = Awaited<ReturnType<typeof getSettingsView>>;

export async function getSettingsView() {
  const user = await requireUser();
  const s = settingsFor(user.id);
  const keys = getDb()
    .select({ id: passkeys.id, name: passkeys.name, createdAt: passkeys.createdAt })
    .from(passkeys)
    .where(eq(passkeys.userId, user.id))
    .orderBy(asc(passkeys.createdAt))
    .all();
  const devices = getDb()
    .select({
      id: pushSubscriptions.id,
      endpoint: pushSubscriptions.endpoint,
      label: pushSubscriptions.deviceLabel,
      createdAt: pushSubscriptions.createdAt,
    })
    .from(pushSubscriptions)
    .orderBy(asc(pushSubscriptions.createdAt))
    .all();
  return {
    now: Date.now(),
    demo: env.demo,
    settings: publicSettings(s),
    passkeys: keys.map((k) => ({ id: k.id, name: k.name, createdAt: k.createdAt.toISOString() })),
    notifications: {
      // null when the server has no VAPID keys: the UI then explains push is off.
      publicKey: env.vapid?.publicKey ?? null,
      devices: devices.map((d) => ({ ...d, createdAt: d.createdAt.toISOString() })),
    },
    calendars: listCalendars(),
    calendarUrl: s.calendarToken ? calendarFeedUrl(s.calendarToken) : null,
    queued: listQueue().total,
    solana: activeWallet() !== null,
    tokenNames: listTokens().map((token) => token.name),
    lastChangeAt: listActivity({}, 1).items[0]?.at ?? null,
  };
}

export async function getAiQueue() {
  await requireUser();
  return listQueue();
}

export async function getSolanaView() {
  const { today } = await getAppContext();
  return {
    status: solanaStatus(),
    extension: { tokens: listExtensionTokens(), address: new URL(env.appUrl).origin },
    now: Date.now(),
    today,
  };
}

/** Settings → Trading: MetaTrader 5's token, the accounts that were in touch and where their trades can go. */
export async function getMetaTraderView() {
  await requireUser();
  return { now: Date.now(), address: new URL(env.appUrl).origin, tokens: listMt5Tokens(), connected: listMt5Accounts(), accounts: tradingLists().accounts.filter((one) => one.source === "forex" && !one.practice) };
}
export type MetaTraderData = Awaited<ReturnType<typeof getMetaTraderView>>;

export async function getIntegrationsView() {
  const user = await requireUser();
  return {
    now: Date.now(),
    tokens: listTokens(),
    revoked: listRevokedTokens(),
    mcpUrl: new URL("/mcp", env.appUrl).href,
    reminders: {
      passwords: listAppPasswords(),
      habitsList: settingsFor(user.id).habitsInReminders,
      server: new URL(env.appUrl).host,
    },
    widgets: listWidgetTokens(),
    claudeModulesOff: settingsFor(user.id).claudeModulesOff,
  };
}

/** Every countdown, those that are over too. */
export async function getCountdownsView() {
  const { today } = await getAppContext();
  return { today, now: Date.now(), countdowns: listCountdowns() };
}

export async function getParcelsView() {
  const { today } = await getAppContext();
  return { today, ...listParcels(), service: trackingState() };
}

/** null: there's no such parcel, or not any more. */
export async function getParcelView(parcelId: number) {
  const { today } = await getAppContext();
  const parcel = orNull(() => getParcel(parcelId));
  return parcel && { today, now: Date.now(), parcel, service: trackingState() };
}

export async function getActivityView() {
  await requireUser();
  return { now: Date.now(), page: listActivity(), tokens: activityTokens() };
}

/** What he always wants of the pages Claude designs. */
export async function getPageTaste() {
  await requireUser();
  return listTaste();
}
