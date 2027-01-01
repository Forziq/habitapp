import { and, count, eq, gte, inArray, isNotNull, isNull, lt } from "drizzle-orm";
import { getDb } from "@/db/client";
import { notificationLog, settings, tasks } from "@/db/schema";
import { appDayRange, dayFor } from "@/lib/day";
import { dueNotifications, withinSoftCap, type NotificationSettings } from "@/lib/notifications";
import { pushEnabled, sendToAllDevices } from "@/server/push";
import { backupCheck, refreshBackupCheck } from "@/server/services/backups";
import { refreshDueCandles } from "@/server/services/candles";
import { refreshDueCalendars } from "@/server/services/calendars";
import { refreshDueLink } from "@/server/services/class-link";
import { renewGoals } from "@/server/services/goals";
import { listHabits } from "@/server/services/habits";
import { removeClosedShots } from "@/server/services/money-shots";
import { refreshDueRates } from "@/server/services/fx-rates";
import { refreshDuePlaylist } from "@/server/services/learning";
import { refreshDueNews } from "@/server/services/news";
import { dueWeek } from "@/server/services/reviews";
import { dueQuarter } from "@/server/services/quarter-reviews";
import { tidyConnections } from "@/server/services/oauth";
import { refreshDueDetails } from "@/server/services/media-details";
import { queueScenes } from "@/server/services/media-scenes";
import { startDailySync } from "@/server/services/solana-sync";
import { refreshDueParcels } from "@/server/services/parcel-tracking";
import { newsParcels } from "@/server/services/parcels";
import { birthdaysToPrepare } from "@/server/services/people";
import { listSubscriptions, recordRenewals } from "@/server/services/subscriptions";
import { reportError } from "@/server/report-error";

const TICK_MS = 60_000;
const LOG_RETENTION_MS = 60 * 86_400_000;

const DEFAULT_SETTINGS: NotificationSettings = {
  dayEndHour: 4,
  morningTime: "08:00",
  morningOn: true,
  streakAlertOn: true,
  streakAlertTime: "22:30",
  reviewOn: true,
  reviewDay: 6,
  reviewTime: "19:00",
  parcelsOn: true,
  allDayTime: "09:00",
  renewalDays: 2,
  birthdaysOn: true,
  birthdayDays: 14,
  dailyLimitOn: true,
  dailyLimit: 3,
  quietOn: true,
  quietFrom: "22:00",
  quietUntil: "08:00",
};

/** One pass: work out what is due, record it in notification_log, send what is new. */
export async function runTick(now = new Date()): Promise<void> {
  if (!pushEnabled()) return;
  const db = getDb();
  db.delete(notificationLog).where(lt(notificationLog.sentAt, new Date(now.getTime() - LOG_RETENTION_MS))).run();

  // Single user: the one settings row (or the defaults before it exists).
  const row = db.select().from(settings).get();
  const s = row ?? DEFAULT_SETTINGS;
  const today = dayFor(now, s.dayEndHour);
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
    // Paused, skipped, archived and quit habits are never due.
    habits: listHabits(today, row?.weekStart ?? "monday"),
    tasks: openTasks,
    renewals: listSubscriptions().filter((one) => one.remind),
    birthdays: birthdaysToPrepare(today, s.birthdayDays),
    weekToReview: dueWeek(now),
    quarterToReview: dueQuarter(now),
    parcels: newsParcels(),
    backup: row ? backupCheck(row) : null,
  });

  // New ones only, then the daily limit over what's left.
  const logged = new Set(
    due.length === 0
      ? []
      : db.select({ key: notificationLog.key }).from(notificationLog).where(inArray(notificationLog.key, due.map((n) => n.key))).all().map((r) => r.key),
  );
  const sentToday = db
    .select({ value: count() })
    .from(notificationLog)
    .where(and(eq(notificationLog.essential, false), gte(notificationLog.sentAt, appDayRange(today, s.dayEndHour).start)))
    .get()!.value;
  const fresh = due.filter((n) => !logged.has(n.key));
  for (const n of withinSoftCap(fresh, sentToday, s.dailyLimitOn ? s.dailyLimit : null)) {
    const inserted = db
      .insert(notificationLog)
      .values({ key: n.key, sentAt: now, essential: n.essential })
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
      recordRenewals();
      renewGoals();
      queueScenes();
      // These run on by themselves: a long import must not hold up the reminders.
      void startDailySync();
      void removeClosedShots();
      void refreshDueNews();
      void refreshDueRates();
      void refreshDuePlaylist();
      void refreshDueCandles();
      void refreshDueParcels();
      void refreshDueDetails();
      // Waited for, so a warning goes by what it finds. It gives up after a few seconds, and asks once a day.
      await refreshBackupCheck();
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
