import { and, eq, inArray, isNotNull, isNull, lt } from "drizzle-orm";
import { getDb } from "@/db/client";
import { habitLogs, habits, notificationLog, settings, tasks } from "@/db/schema";
import { dayFor } from "@/lib/day";
import { dueNotifications, type NotificationSettings } from "@/lib/notifications";
import { pushEnabled, sendToAllDevices } from "@/server/push";
import { refreshDueCalendars } from "@/server/services/calendars";
import { refreshDueLink } from "@/server/services/class-link";
import { tidyConnections } from "@/server/services/oauth";
import { reportError } from "@/server/report-error";

const TICK_MS = 60_000;
const LOG_RETENTION_MS = 60 * 86_400_000;

const DEFAULT_SETTINGS: NotificationSettings = {
  dayEndHour: 4,
  morningTime: "08:00",
  morningOn: true,
  eveningTime: "21:00",
  eveningOn: true,
};

/** One pass: work out what is due, record it in notification_log, send what is new. */
export async function runTick(now = new Date()): Promise<void> {
  if (!pushEnabled()) return;
  const db = getDb();
  db.delete(notificationLog).where(lt(notificationLog.sentAt, new Date(now.getTime() - LOG_RETENTION_MS))).run();

  // Single user: the one settings row (or the defaults before it exists).
  const s = db.select().from(settings).get() ?? DEFAULT_SETTINGS;
  const today = dayFor(now, s.dayEndHour);

  const activeHabits = db.select().from(habits).where(isNull(habits.archivedAt)).all();
  const todayLogs = new Map(
    activeHabits.length === 0
      ? []
      : db
          .select({ habitId: habitLogs.habitId, value: habitLogs.value })
          .from(habitLogs)
          .where(and(eq(habitLogs.date, today), inArray(habitLogs.habitId, activeHabits.map((h) => h.id))))
          .all()
          .map((r) => [r.habitId, r.value]),
  );
  const openTasks = db
    .select({
      id: tasks.id,
      title: tasks.title,
      dueDate: tasks.dueDate,
      dueTime: tasks.dueTime,
      reminderOffsetMin: tasks.reminderOffsetMin,
    })
    .from(tasks)
    .where(and(isNotNull(tasks.dueDate), isNull(tasks.completedAt), isNull(tasks.deletedAt)))
    .all();

  const due = dueNotifications({
    now,
    settings: s,
    habits: activeHabits.map((h) => ({ ...h, todayValue: todayLogs.get(h.id) ?? 0 })),
    tasks: openTasks,
  });

  for (const n of due) {
    const inserted = db
      .insert(notificationLog)
      .values({ key: n.key, sentAt: now })
      .onConflictDoNothing()
      .run();
    if (inserted.changes === 0) continue;
    const result = await sendToAllDevices({ title: n.title, body: n.body, url: n.url, tag: n.key });
    console.log(`[scheduler] ${n.key}: sent ${result.sent}, failed ${result.failed}, removed ${result.removed}`);
  }
}

const globalForScheduler = globalThis as unknown as { habitScheduler?: NodeJS.Timeout };

/** Starts the minute tick once per server process. */
export function startScheduler(): void {
  if (globalForScheduler.habitScheduler) return;
  if (!pushEnabled()) console.warn("[scheduler] VAPID keys missing: no reminders will be sent");

  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      tidyConnections();
      await runTick();
    } catch (error) {
      reportError("[scheduler] tick failed", error);
    } finally {
      running = false;
    }
  };

  // On its own, so a slow calendar server never holds up a reminder.
  let refreshing = false;
  const refresh = async () => {
    if (refreshing) return;
    refreshing = true;
    try {
      await refreshDueCalendars();
    } catch (error) {
      reportError("[scheduler] refreshing calendars failed", error);
    }
    try {
      await refreshDueLink();
    } catch (error) {
      reportError("[scheduler] refreshing the timetable failed", error);
    } finally {
      refreshing = false;
    }
  };

  const everyMinute = () => {
    void tick();
    void refresh();
  };
  globalForScheduler.habitScheduler = setInterval(everyMinute, TICK_MS);
  globalForScheduler.habitScheduler.unref();
  setTimeout(everyMinute, 5_000).unref();
}
