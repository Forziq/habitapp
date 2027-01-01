import { and, asc, isNotNull, isNull } from "drizzle-orm";
import { getDb } from "@/db/client";
import { settings, tasks } from "@/db/schema";
import { buildCalendar } from "@/lib/calendar";
import { addDays } from "@/lib/day";
import { appLink, calendarHost, classUrl, taskUrl, tokensMatch } from "@/server/calendar";
import { classesForFeed } from "@/server/services/classes";
import { birthdayMarks, countdownMarks } from "@/server/services/day-marks";
import { currentDay } from "@/server/services/settings";

/** The classes in the feed: about a month back and a term ahead. */
const CLASS_DAYS_BACK = 4 * 7;
const CLASS_DAYS_AHEAD = 16 * 7;

// No login: the unguessable token in the URL is the credential.
export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const token = file.endsWith(".ics") ? file.slice(0, -4) : "";
  const db = getDb();
  const asked = db.select({ stored: settings.calendarToken, birthdays: settings.calendarBirthdays, countdowns: settings.calendarCountdowns, allDayTime: settings.allDayTime }).from(settings).get();
  if (!token || !asked?.stored || !tokensMatch(token, asked.stored)) {
    return new Response("Not found", { status: 404 });
  }

  const rows = db
    .select({
      id: tasks.id,
      listId: tasks.listId,
      title: tasks.title,
      notes: tasks.notes,
      dueDate: tasks.dueDate,
      dueTime: tasks.dueTime,
      reminderOffsetMin: tasks.reminderOffsetMin,
      updatedAt: tasks.updatedAt,
    })
    .from(tasks)
    // A finished task leaves the calendar, its alert with it. Undone, it comes back as the same event.
    .where(and(isNotNull(tasks.dueDate), isNull(tasks.completedAt), isNull(tasks.deletedAt)))
    .orderBy(asc(tasks.dueDate), asc(tasks.id))
    .all();

  const today = currentDay();
  const classes = classesForFeed(addDays(today, -CLASS_DAYS_BACK), addDays(today, CLASS_DAYS_AHEAD));

  const ics = buildCalendar(
    rows.map(({ dueDate, ...t }) => ({ ...t, dueDate: dueDate!, url: taskUrl(t) })),
    classes.map((item) => ({ ...item, url: classUrl(item.date) })),
    [...(asked.birthdays ? birthdayMarks(today) : []), ...(asked.countdowns ? countdownMarks(today) : [])].map(({ href, ...day }) => ({ ...day, url: appLink(href) })),
    calendarHost(),
    asked.allDayTime,
  );
  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="habit.ics"',
      "Cache-Control": "private, no-cache",
      "Referrer-Policy": "no-referrer",
    },
  });
}
