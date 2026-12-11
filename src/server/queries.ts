// Read side for the screens. Every exported function checks the session.
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, lte, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { habitLogs, habits, lists, passkeys, pushSubscriptions, settings, tasks, type Habit, type Settings } from "@/db/schema";
import { dayFor } from "@/lib/day";
import { historyGrid, isDone, isScheduled, streaks, type GridCell } from "@/lib/habits";
import { requireUser } from "@/server/auth/session";
import { calendarFeedUrl } from "@/server/calendar";
import { env } from "@/server/env";

export const DELETED_TASK_TTL_MS = 30_000;

export type HabitSummary = {
  id: number;
  name: string;
  emoji: string;
  type: "check" | "count";
  target: number;
  unit: string | null;
  schedule: "daily" | "weekdays";
  weekdays: number;
  reminderTime: string | null;
  archived: boolean;
  todayValue: number;
  doneToday: boolean;
  scheduledToday: boolean;
  currentStreak: number;
  bestStreak: number;
};

export type TaskItem = {
  id: number;
  listId: number;
  listName: string;
  title: string;
  notes: string;
  priority: number;
  dueDate: string | null;
  dueTime: string | null;
  reminderOffsetMin: number | null;
  completed: boolean;
};

export type ListItem = { id: number; name: string; isInbox: boolean; openCount: number };

export type TaskView =
  | { kind: "inbox" }
  | { kind: "today" }
  | { kind: "upcoming" }
  | { kind: "list"; listId: number };

/** Settings for the user, creating the default row if needed. */
export function settingsFor(userId: number): Settings {
  const db = getDb();
  const row = db.select().from(settings).where(eq(settings.userId, userId)).get();
  if (row) return row;
  return db.insert(settings).values({ userId }).returning().get();
}

export async function getAppContext(): Promise<{ settings: Settings; today: string }> {
  const user = await requireUser();
  const s = settingsFor(user.id);
  return { settings: s, today: dayFor(new Date(), s.dayEndHour) };
}

function logsByHabit(ids: number[]): Map<number, Map<string, number>> {
  const map = new Map<number, Map<string, number>>();
  if (ids.length === 0) return map;
  const rows = getDb().select().from(habitLogs).where(inArray(habitLogs.habitId, ids)).all();
  for (const r of rows) {
    if (!map.has(r.habitId)) map.set(r.habitId, new Map());
    map.get(r.habitId)!.set(r.date, r.value);
  }
  return map;
}

function summarise(h: Habit, logs: Map<string, number>, today: string): HabitSummary {
  const s = streaks(h, logs, today);
  const todayValue = logs.get(today) ?? 0;
  return {
    id: h.id,
    name: h.name,
    emoji: h.emoji,
    type: h.type,
    target: h.target,
    unit: h.unit,
    schedule: h.schedule,
    weekdays: h.weekdays,
    reminderTime: h.reminderTime,
    archived: h.archivedAt !== null,
    todayValue,
    doneToday: isDone(h, logs.get(today)),
    scheduledToday: isScheduled(h, today),
    currentStreak: s.current,
    bestStreak: s.best,
  };
}

function allHabitSummaries(today: string): HabitSummary[] {
  const rows = getDb().select().from(habits).orderBy(asc(habits.sortOrder), asc(habits.id)).all();
  const logs = logsByHabit(rows.map((h) => h.id));
  return rows.map((h) => summarise(h, logs.get(h.id) ?? new Map(), today));
}

export async function getHabitsView() {
  const { today } = await getAppContext();
  const all = allHabitSummaries(today);
  return {
    today,
    active: all.filter((h) => !h.archived),
    archived: all.filter((h) => h.archived),
  };
}

export async function getHabitDetail(
  id: number,
): Promise<{ today: string; habit: HabitSummary; grid: GridCell[][] } | null> {
  const { today } = await getAppContext();
  const row = getDb().select().from(habits).where(eq(habits.id, id)).get();
  if (!row) return null;
  const logs = logsByHabit([id]).get(id) ?? new Map<string, number>();
  return { today, habit: summarise(row, logs, today), grid: historyGrid(row, logs, today) };
}

export function purgeDeletedTasks(): void {
  getDb()
    .delete(tasks)
    .where(lt(tasks.deletedAt, new Date(Date.now() - DELETED_TASK_TTL_MS)))
    .run();
}

const taskColumns = {
  id: tasks.id,
  listId: tasks.listId,
  listName: lists.name,
  title: tasks.title,
  notes: tasks.notes,
  priority: tasks.priority,
  dueDate: tasks.dueDate,
  dueTime: tasks.dueTime,
  reminderOffsetMin: tasks.reminderOffsetMin,
  completedAt: tasks.completedAt,
};

type TaskRow = { completedAt: Date | null } & Omit<TaskItem, "completed">;

function toItem({ completedAt, ...rest }: TaskRow): TaskItem {
  return { ...rest, completed: completedAt !== null };
}

function selectTasks() {
  return getDb().select(taskColumns).from(tasks).innerJoin(lists, eq(lists.id, tasks.listId));
}

const byDue = [
  asc(tasks.dueDate),
  sql`${tasks.dueTime} IS NULL`,
  asc(tasks.dueTime),
  desc(tasks.priority),
  asc(tasks.id),
];

export function inboxId(): number {
  return getDb().select({ id: lists.id }).from(lists).where(eq(lists.isInbox, true)).get()!.id;
}

export async function getTodayView() {
  const { today } = await getAppContext();
  purgeDeletedTasks();
  const due = selectTasks()
    .where(and(isNull(tasks.deletedAt), isNull(tasks.completedAt), lte(tasks.dueDate, today)))
    .orderBy(...byDue)
    .all()
    .map(toItem);
  return {
    today,
    habits: allHabitSummaries(today).filter((h) => !h.archived && h.scheduledToday),
    overdue: due.filter((t) => t.dueDate! < today),
    dueToday: due.filter((t) => t.dueDate === today),
    inboxId: inboxId(),
    lists: listsWithCounts(),
  };
}

export async function getTasksView(view: TaskView) {
  const { today } = await getAppContext();
  purgeDeletedTasks();
  const notDeleted = isNull(tasks.deletedAt);
  const open = and(notDeleted, isNull(tasks.completedAt));
  const done = and(notDeleted, isNotNull(tasks.completedAt));

  let title: string;
  let openTasks: TaskItem[];
  let completed: TaskItem[] = [];

  if (view.kind === "today") {
    title = "Today";
    openTasks = selectTasks().where(and(open, lte(tasks.dueDate, today))).orderBy(...byDue).all().map(toItem);
  } else if (view.kind === "upcoming") {
    title = "Upcoming";
    openTasks = selectTasks().where(and(open, gt(tasks.dueDate, today))).orderBy(...byDue).all().map(toItem);
  } else {
    const listId = view.kind === "inbox" ? inboxId() : view.listId;
    const list = getDb().select().from(lists).where(eq(lists.id, listId)).get();
    if (!list) return null;
    title = list.name;
    const inList = eq(tasks.listId, listId);
    openTasks = selectTasks()
      .where(and(open, inList))
      .orderBy(asc(tasks.sortOrder), asc(tasks.id))
      .all()
      .map(toItem);
    completed = selectTasks()
      .where(and(done, inList))
      .orderBy(desc(tasks.completedAt))
      .limit(50)
      .all()
      .map(toItem);
  }
  return { today, title, tasks: openTasks, completed, lists: listsWithCounts() };
}

function listsWithCounts(): ListItem[] {
  const db = getDb();
  return db
    .select({
      id: lists.id,
      name: lists.name,
      isInbox: lists.isInbox,
      // Columns are written out in full: Drizzle drops table names in single-table
      // selects, so "id" here would resolve to tasks.id inside the subquery.
      openCount: sql<number>`(SELECT COUNT(*) FROM tasks t WHERE t.list_id = lists.id AND t.completed_at IS NULL AND t.deleted_at IS NULL)`,
    })
    .from(lists)
    .orderBy(desc(lists.isInbox), asc(lists.sortOrder), asc(lists.id))
    .all();
}

export async function getLists(): Promise<ListItem[]> {
  await requireUser();
  return listsWithCounts();
}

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
    settings: {
      dayEndHour: s.dayEndHour,
      morningTime: s.morningTime,
      morningOn: s.morningOn,
      eveningTime: s.eveningTime,
      eveningOn: s.eveningOn,
      accent: s.accent,
    },
    passkeys: keys.map((k) => ({ id: k.id, name: k.name, createdAt: k.createdAt.toISOString() })),
    notifications: {
      // null when the server has no VAPID keys: the UI then explains push is off.
      publicKey: env.vapid?.publicKey ?? null,
      devices: devices.map((d) => ({ ...d, createdAt: d.createdAt.toISOString() })),
    },
    calendarUrl: s.calendarToken ? calendarFeedUrl(s.calendarToken) : null,
  };
}
