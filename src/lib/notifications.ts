import { BACKUP_CHECK_TIME, backupProblem, type BackupCheck } from "./backups";
import { instantParts, shortDate } from "./dates";
import { addDays, appDayInstant, dayFor, dublinInstant, weekdayIndex } from "./day";
import { countedToday, eitherOf } from "./habits";
import { formatMoney } from "./money";
import { personHref } from "./people";
import { parcelNews, type NewsParcel } from "./parcels";
import { reminderLength } from "./task-reminders";
import { lookBackWords, QUARTER_WORDS, quarterName, quarterRange, reviewHref, WEEKDAY_NAMES } from "./reviews";

/** A reminder this late (server restart, slow tick) is still sent. */
export const CATCH_UP_MS = 15 * 60_000;

/** What the settings can be, in days. A weekly subscription is never more than 7 days from renewing. */
export const RENEWAL_DAYS = { min: 1, max: 7 } as const;
export const BIRTHDAY_DAYS = { min: 0, max: 60 } as const;

/**
 * The soft limit a day (§1.5). Essential ones (a deadline today, the streak alert,
 * the weekly and quarterly review) may go over it and don't count towards it. There are no break or
 * hyperfocus nudges.
 */
export const DAILY_LIMIT = { min: 1, max: 20 } as const;

/** With fewer days than this, a birthday's notification doesn't say there is time for a present. */
const TIME_FOR_A_PRESENT = 3;

export type NotificationSettings = {
  dayEndHour: number;
  morningTime: string;
  morningOn: boolean;
  streakAlertOn: boolean;
  streakAlertTime: string;
  reviewOn: boolean;
  /** 0 = Monday … 6 = Sunday. */
  reviewDay: number;
  reviewTime: string;
  parcelsOn: boolean;
  /** When all-day tasks, birthdays and renewals are reminded. */
  allDayTime: string;
  renewalDays: number;
  birthdaysOn: boolean;
  birthdayDays: number;
  dailyLimitOn: boolean;
  dailyLimit: number;
  quietOn: boolean;
  quietFrom: string;
  quietUntil: string;
};

export type ReminderHabit = {
  id: number;
  name: string;
  emoji: string;
  type: "check" | "count" | "duration" | "quit";
  target: number;
  unit: string | null;
  reminderTime: string | null;
  /** Value logged for the app day that contains `now` (0 if none). */
  todayValue: number;
  /** On today's list: active, not paused or skipped, due, and no linked habit done instead. */
  dueToday: boolean;
  doneToday: boolean;
  /** The same for habits that share a streak: doing any of them is enough. */
  streakGroup: number | null;
  streakUnit: "day" | "week";
  currentStreak: number;
  /** For weekly habits: this week so far. */
  weekProgress?: { done: number; target: number } | null;
};

/** Open tasks only: not completed and not deleted. */
export type ReminderTask = {
  id: number;
  title: string;
  dueDate: string | null;
  dueTime: string | null;
  reminderOffsetMin: number | null;
};

/** Subscriptions Egor wants a reminder for. */
export type ReminderRenewal = { name: string; amountMinor: number; currency: string; nextRenewal: string };

/** A birthday that is coming, with what he thought of giving. */
export type ReminderBirthday = { id: number; name: string; date: string; daysLeft: number; turns: number | null; gifts: string[] };

export type DueNotification = {
  /** Dedupe key for notification_log. */
  key: string;
  title: string;
  /** Always says why it was sent. */
  body: string;
  url: string;
  /** Not held back by the daily limit. */
  essential: boolean;
};

type Input = {
  now: Date;
  settings: NotificationSettings;
  habits: ReminderHabit[];
  tasks: ReminderTask[];
  renewals?: ReminderRenewal[];
  birthdays?: ReminderBirthday[];
  /** The first day of the week whose review is due. null: it has been done. */
  weekToReview?: string | null;
  /** The quarter whose review is due. null: it has been done. */
  quarterToReview?: string | null;
  parcels?: NewsParcel[];
  backup?: BackupCheck | null;
};

function isDueNow(at: Date, now: Date): boolean {
  const late = now.getTime() - at.getTime();
  return late >= 0 && late < CATCH_UP_MS;
}

/** Quiet hours can go past midnight. The same time twice is none at all. */
export function isQuiet(now: Date, { quietOn, quietFrom, quietUntil }: Pick<NotificationSettings, "quietOn" | "quietFrom" | "quietUntil">): boolean {
  if (!quietOn) return false;
  const { time } = instantParts(now.toISOString());
  return quietFrom <= quietUntil ? time >= quietFrom && time < quietUntil : time >= quietFrom || time < quietUntil;
}

/** "today", "tomorrow" or "in 5 days". */
const inDays = (days: number) => (days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`);

function habitLabel(h: ReminderHabit): string {
  return h.emoji ? `${h.emoji} ${h.name}` : h.name;
}

/** "Work on trading or Work on QuotePaid" for habits that share a streak. */
const groupLabel = (group: ReminderHabit[]) => eitherOf(group.map((h) => ({ name: habitLabel(h) })));

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function listNames(names: string[], max = 4): string {
  if (names.length <= max) return names.join(", ");
  return `${names.slice(0, max).join(", ")} and ${names.length - max} more`;
}

/**
 * Everything that should be sent at `now`. The caller drops keys already in
 * notification_log, so a reminder fires once even though it stays "due" for
 * CATCH_UP_MS.
 */
export function dueNotifications({ now, settings, habits, tasks, renewals = [], birthdays = [], weekToReview = null, quarterToReview = null, parcels = [], backup = null }: Input): DueNotification[] {
  const today = dayFor(now, settings.dayEndHour);
  const at = (time: string) => appDayInstant(today, time, settings.dayEndHour);
  const scheduled = habits.filter((h) => h.dueToday);
  // Habits that share a streak are one thing to do.
  const planned = countedToday(scheduled);
  const undone = scheduled.filter((h) => !h.doneToday);
  const out: DueNotification[] = [];

  if (settings.morningOn && isDueNow(at(settings.morningTime), now)) {
    const dueTasks = tasks.filter((t) => t.dueDate !== null && t.dueDate <= today);
    const overdue = dueTasks.filter((t) => t.dueDate! < today).length;
    const parts = [plural(planned.length, "habit"), `${plural(dueTasks.length, "task")} due`];
    if (overdue > 0) parts[1] += ` (${overdue} overdue)`;
    const names = [...planned.map(groupLabel), ...dueTasks.map((t) => t.title)];
    const reason = `Your ${settings.morningTime} summary.`;
    out.push({
      key: `morning:${today}`,
      title: "Good morning",
      body:
        names.length === 0
          ? `${reason} Nothing planned for today.`
          : `${reason} ${parts.join(" · ")}\n${listNames(names)}`,
      url: "/",
      essential: false,
    });
  }

  for (const h of undone) {
    if (!h.reminderTime || !isDueNow(at(h.reminderTime), now)) continue;
    const progress = h.weekProgress
      ? `It's a must today: ${h.weekProgress.done} of ${h.weekProgress.target} this week.`
      : h.type === "count"
        ? `${h.todayValue} of ${h.target}${h.unit ? ` ${h.unit}` : ""} so far today.`
        : h.type === "duration"
          ? `${h.todayValue} of ${h.target} min so far today.`
          : "Not done yet today.";
    out.push({
      key: `habit:${h.id}:${today}`,
      title: habitLabel(h),
      body: `Your ${h.reminderTime} reminder. ${progress}`,
      url: "/",
      essential: false,
    });
  }

  const atRisk = streaksAtRisk(habits);
  if (settings.streakAlertOn && atRisk.length > 0 && isDueNow(at(settings.streakAlertTime), now)) {
    const { lead, rest } = streakRiskSentence(atRisk, settings.dayEndHour);
    out.push({ key: `streak:${today}`, title: "Keep your streak", body: lead + rest, url: "/", essential: true });
  }

  if (settings.reviewOn && weekToReview !== null && weekdayIndex(today) === settings.reviewDay && isDueNow(at(settings.reviewTime), now)) {
    out.push({
      key: `review:${weekToReview}`,
      title: "Your weekly review",
      body: `Your ${WEEKDAY_NAMES[settings.reviewDay]} ${settings.reviewTime} reminder. How the week went, then a day for next week's tasks.`,
      url: `${reviewHref("week", weekToReview)}/go`,
      // Once a week, at a time Egor picks: dropped by the cap it would be gone for the week.
      essential: true,
    });
  }

  if (settings.reviewOn && quarterToReview !== null && quarterRange(quarterToReview).from === today && isDueNow(at(settings.reviewTime), now)) {
    out.push({
      key: `review:${quarterToReview}`,
      title: `Your review for ${quarterName(quarterToReview)}`,
      body: `Your ${settings.reviewTime} reminder for the first day of a quarter. Say “${QUARTER_WORDS}” to Claude: it looks back on ${lookBackWords(quarterToReview)}.`,
      url: reviewHref("quarter", quarterToReview),
      // Once a quarter: dropped by the cap it would be gone for three months.
      essential: true,
    });
  }

  for (const t of tasks) {
    if (t.dueDate === null || t.reminderOffsetMin === null) continue;
    const time = t.dueTime ?? settings.allDayTime;
    const due = dublinInstant(t.dueDate, time);
    const remindAt = new Date(due.getTime() - t.reminderOffsetMin * 60_000);
    if (!isDueNow(remindAt, now)) continue;
    out.push({
      key: `task:${t.id}:${t.dueDate}T${time}:${t.reminderOffsetMin}`,
      title: t.title,
      body: `${taskWhen(t.dueDate, t.dueTime, today)}. ${offsetReason(t.reminderOffsetMin)}`,
      url: "/tasks/today",
      // A deadline today is essential; a reminder days ahead isn't.
      essential: t.dueDate === today,
    });
  }

  const renewsOn = addDays(today, settings.renewalDays);
  const renewing = renewals.filter((one) => one.nextRenewal === renewsOn);
  if (renewing.length > 0 && isDueNow(at(settings.allDayTime), now)) {
    const prices = renewing.map((one) => `${one.name} ${formatMoney(one.amountMinor, one.currency)}`);
    out.push({
      // One for the day, however many renew on it.
      key: `renewal:${renewsOn}`,
      title: `${renewing.length === 1 ? `${renewing[0].name} renews` : `${renewing.length} subscriptions renew`} ${inDays(settings.renewalDays)}`,
      body: `${listNames(prices)}, on ${shortDate(renewsOn)}. You asked to know before ${renewing.length === 1 ? "it renews" : "they renew"}.`,
      url: "/track/money/subscriptions",
      essential: false,
    });
  }

  if (settings.birthdaysOn && isDueNow(at(settings.allDayTime), now)) {
    for (const { id, name, date, turns, gifts } of birthdays.filter((one) => one.daysLeft === settings.birthdayDays)) {
      const ideas = gifts.length > 0 ? `You thought of ${listNames(gifts)}.` : "No gift ideas saved yet.";
      out.push({
        key: `birthday:${id}:${date}`,
        title: `${name}’s birthday is ${inDays(settings.birthdayDays)}`,
        body: `${turns === null ? "It’s" : `Turning ${turns}`} on ${shortDate(date)}${settings.birthdayDays >= TIME_FOR_A_PRESENT ? ", so there’s time for a present" : ""}. ${ideas}`,
        url: personHref(id),
        // Once a year: dropped by the cap it would be gone until the next one.
        essential: true,
      });
    }
  }

  const quiet = isQuiet(now, settings);
  if (settings.parcelsOn && !quiet) out.push(...parcels.map((parcel) => parcelNews(parcel, now)).filter((news) => news !== null));

  const problem = !quiet && backup && backupProblem(backup, now, at(BACKUP_CHECK_TIME));
  if (problem) {
    const when = (moment: Date) => {
      const { date, time } = instantParts(moment.toISOString());
      return `${shortDate(date)} at ${time}`;
    };
    out.push({
      key: `backup:${today}`,
      title: problem === "late" ? "Last night's backup didn't run" : "Can't check your backups",
      body: problem === "unreachable" ? `The storage they're in hasn't answered since ${when(backup.checkedAt)}.` : backup.newestAt ? `The last good one is from ${when(backup.newestAt)}.` : "There's no backup in storage at all.",
      url: "/settings/data",
      essential: true,
    });
  }

  return out;
}

function offsetReason(minutes: number): string {
  if (minutes === 0) return "You set a reminder for then.";
  return `You set a reminder ${reminderLength(minutes)} before.`;
}

/**
 * Leaves out what would go over the limit, null for none. `sentToday` is how many non-essential ones were sent
 * since the app day began. Essential ones always go.
 */
export function withinSoftCap(due: DueNotification[], sentToday: number, limit: number | null): DueNotification[] {
  let left = (limit ?? Infinity) - sentToday;
  return due.filter((n) => {
    if (n.essential) return true;
    left -= 1;
    return left >= 0;
  });
}

function taskWhen(dueDate: string, dueTime: string | null, today: string): string {
  const day =
    dueDate === today
      ? "today"
      : dueDate === addDays(today, 1)
        ? "tomorrow"
        : new Intl.DateTimeFormat("en-GB", {
          weekday: "short",
          day: "numeric",
          month: "short",
          timeZone: "UTC",
        }).format(new Date(`${dueDate}T00:00:00Z`));
  return dueTime ? `Due ${day} at ${dueTime}` : `Due ${day}`;
}

/** Habits due today and still open whose streak of days would end tonight. */
export function streaksAtRisk<H extends ReminderHabit>(habits: H[]): H[] {
  return habits.filter((h) => h.dueToday && !h.doneToday && h.streakUnit === "day" && h.currentStreak > 0);
}

/**
 * "Meditate" + " is still open. Tick it before 04:00 to keep your 4-day streak." The names go first, so they can be
 * bold. Habits that share a streak are named once: "Work on trading or Work on QuotePaid is still open. Tick one …".
 */
export function streakRiskSentence(atRisk: Pick<ReminderHabit, "id" | "name" | "type" | "currentStreak" | "streakGroup" | "dueToday" | "doneToday">[], dayEndHour: number): { lead: string; rest: string } {
  const groups = countedToday(atRisk);
  const names = groups.map(eitherOf);
  const lead = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const verb = atRisk.every((h) => h.type === "check") ? "Tick" : "Finish";
  const end = `${String(dayEndHour).padStart(2, "0")}:00`;
  const rest =
    groups.length === 1
      ? ` is still open. ${verb} ${groups[0].length > 1 ? "one" : "it"} before ${end} to keep your ${atRisk[0].currentStreak}-day streak.`
      : ` are still open. ${verb} them before ${end} to keep their streaks.`;
  return { lead, rest };
}
