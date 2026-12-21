// Read side for the screens. Every exported function checks the session.
import { cache } from "react";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { passkeys, pushSubscriptions, type Settings } from "@/db/schema";
import { addDays, dayFor, isValidDate, startOfWeek } from "@/lib/day";
import type { TradeKind } from "@/lib/trading";
import { getCurrentUser, requireUser } from "@/server/auth/session";
import { calendarFeedUrl } from "@/server/calendar";
import { env } from "@/server/env";
import { UPCOMING_DAYS, eventsBetween, listCalendars } from "@/server/services/calendars";
import { listClassChanges } from "@/server/services/class-changes";
import { linkStatus } from "@/server/services/class-link";
import { classModules, classesBetween, listSeries, nextClass } from "@/server/services/classes";
import { getCockpit } from "@/server/services/cockpit";
import { habitHistory, habitOverview, type HabitHistory } from "@/server/services/habit-stats";
import { listHabits } from "@/server/services/habits";
import { inboxCount, listInbox, listKept } from "@/server/services/inbox";
import { journalOn } from "@/server/services/journal";
import { listLists } from "@/server/services/lists";
import { ServiceError } from "@/server/services/errors";
import { publicSettings, settingsFor } from "@/server/services/settings";
import { getBedtime, recentAlarms, sleepSettings, wakeWeek } from "@/server/services/sleep";
import { countUpcoming, taskView, type TaskView } from "@/server/services/tasks";
import { topCandidates, topThree } from "@/server/services/top-tasks";
import { listTemplates } from "@/server/services/templates";
import { getToday, todayHabits } from "@/server/services/today";
import { activityTokens, listActivity } from "@/server/services/activity";
import { listAppPasswords, listRevokedTokens, listTokens } from "@/server/services/tokens";
import { listTemplates as listTradeTemplates, recentImports } from "@/server/services/trade-import";
import { getPlan, openPlans } from "@/server/services/trade-plans";
import { getTrade, getTradingStats, linkableTrades, tradingLists, tradingToday } from "@/server/services/trading";
import { getTradingDay, journalDays } from "@/server/services/trading-days";

/** Before any trade: the "All" range. */
const EVERYTHING_FROM = "2000-01-01";

export async function getAppContext(): Promise<{ settings: Settings; today: string }> {
  const user = await requireUser();
  const s = settingsFor(user.id);
  return { settings: s, today: dayFor(new Date(), s.dayEndHour) };
}

export type Appearance = Pick<Settings, "theme" | "darkStyle" | "motion">;

/** Theme and motion for <html>, so the first paint is right. Signed out, the app follows the device. */
export const getAppearance = cache(async (): Promise<Appearance> => {
  const user = await getCurrentUser();
  if (!user) return { theme: "system", darkStyle: "graphite", motion: "full" };
  const { theme, darkStyle, motion } = settingsFor(user.id);
  return { theme, darkStyle, motion };
});

/** The accent and the counts in the desktop sidebar. */
export async function getShell() {
  const { settings: s, today } = await getAppContext();
  const day = getToday(today);
  return {
    accent: s.accent,
    today,
    dayEndHour: s.dayEndHour,
    counts: {
      today: day.overdue.length + day.dueToday.length,
      habits: listHabits(today).filter((h) => !h.archived).length,
      upcoming: countUpcoming(today),
      toSort: inboxCount(),
    },
    lists: listLists(),
    classChanges: listClassChanges(),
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

export async function getHabitDetail(id: number): Promise<({ today: string } & HabitHistory) | null> {
  const { settings: s, today } = await getAppContext();
  try {
    return { today, ...habitHistory(id, today, s.weekStart) };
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
    habits,
    streakAlert: s.streakAlertOn ? s.streakAlertTime : null,
    lists: listLists(),
    modules: classModules(),
    tradingLists: tradingLists(),
    ...getCockpit(today, habits, s),
  };
}

export type TodayViewData = Awaited<ReturnType<typeof getTodayView>>;

/** The wind-down's five steps. */
export async function getWindDownView() {
  const { settings: s, today } = await getAppContext();
  const tomorrow = addDays(today, 1);
  const next = wakeWeek().next;
  return {
    today,
    tomorrow,
    now: Date.now(),
    habits: todayHabits(habitOverview(today, s.weekStart).habits),
    journal: journalOn(today),
    inbox: listInbox(),
    top: topThree(tomorrow),
    candidates: topCandidates(),
    wake: next,
    wakeDefault: sleepSettings().wakeDefault,
    wakeClass: classesBetween(next.date, next.date).find((one) => one.status !== "cancelled")?.start ?? null,
    bedtime: next.wake ? getBedtime().sentence : null,
  };
}

/** The Sleep tab: this week's wake-up times, the settings and the last alarms. */
export async function getSleepView() {
  const { today } = await getAppContext();
  return { today, week: wakeWeek(), settings: sleepSettings(), alarms: recentAlarms(7) };
}

/** The journal: today, plans waiting for an answer, and the days in the chosen range. */
export async function getJournalView(filter: { days: number | null; source?: "futures" | "forex"; kind?: TradeKind; tag?: string }) {
  const { today } = await getAppContext();
  const from = filter.days === null ? EVERYTHING_FROM : addDays(today, -(filter.days - 1));
  return {
    today,
    ...journalDays({ from, to: today, source: filter.source, kind: filter.kind, tag: filter.tag }),
    current: getTradingDay(today),
    unanswered: openPlans().filter((plan) => plan.overdue),
    lists: tradingLists(),
  };
}

export async function getTradingDayView(date: string) {
  const { today } = await getAppContext();
  if (!isValidDate(date) || date > today) return null;
  return { today, day: getTradingDay(date), lists: tradingLists() };
}

export async function getPlanDetail(id: number) {
  const { today } = await getAppContext();
  try {
    const plan = getPlan(id);
    return { today, plan, lists: tradingLists(), linkable: plan.tradeId === null ? linkableTrades(plan) : [] };
  } catch (error) {
    if (error instanceof ServiceError) return null;
    throw error;
  }
}

export async function getTradeView(id: number) {
  const { today } = await getAppContext();
  try {
    return { today, trade: getTrade(id), lists: tradingLists() };
  } catch (error) {
    if (error instanceof ServiceError) return null;
    throw error;
  }
}

export async function getTradingStatsView(filter: { days: number | null; source?: "futures" | "forex"; kind: TradeKind; currency?: string }) {
  const { today } = await getAppContext();
  const from = filter.days === null ? EVERYTHING_FROM : addDays(today, -(filter.days - 1));
  return getTradingStats({ from, to: today, source: filter.source, kind: filter.kind, currency: filter.currency });
}

export async function getTradeImportView() {
  await requireUser();
  return { templates: listTradeTemplates(), accounts: tradingLists().accounts, imports: recentImports() };
}

export async function getTradingListsView() {
  await requireUser();
  return tradingLists(true);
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
  const { today } = await getAppContext();
  return {
    today,
    toSort: inboxCount(),
    habits: listHabits(today).filter((h) => !h.archived).length,
    openTasks: listLists().reduce((sum, list) => sum + list.openCount, 0),
    wake: wakeWeek().next,
    trading: tradingToday(),
  };
}

/** "To sort": captured notes waiting, and those kept for the trading journal or Brain. */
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
    templates: listTemplates(),
    events: view.kind === "upcoming" ? eventsBetween(addDays(today, 1), addDays(today, UPCOMING_DAYS)) : [],
    counts: { today: overdue.length + dueToday.length, upcoming: countUpcoming(today) },
    modules: classModules(),
  };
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
    settings: publicSettings(s),
    passkeys: keys.map((k) => ({ id: k.id, name: k.name, createdAt: k.createdAt.toISOString() })),
    notifications: {
      // null when the server has no VAPID keys: the UI then explains push is off.
      publicKey: env.vapid?.publicKey ?? null,
      devices: devices.map((d) => ({ ...d, createdAt: d.createdAt.toISOString() })),
    },
    calendars: listCalendars(),
    calendarUrl: s.calendarToken ? calendarFeedUrl(s.calendarToken) : null,
    tokenNames: listTokens().map((token) => token.name),
    lastChangeAt: listActivity({}, 1).items[0]?.at ?? null,
  };
}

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
    claudeModulesOff: settingsFor(user.id).claudeModulesOff,
  };
}

export async function getActivityView() {
  await requireUser();
  return { now: Date.now(), page: listActivity(), tokens: activityTokens() };
}
