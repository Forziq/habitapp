import { and, asc, isNotNull, isNull } from "drizzle-orm";
import { getDb } from "@/db/client";
import { settings, tasks } from "@/db/schema";
import { buildTaskCalendar } from "@/lib/calendar";
import { calendarHost, taskUrl, tokensMatch } from "@/server/calendar";

// No login: the unguessable token in the URL is the credential.
export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const token = file.endsWith(".ics") ? file.slice(0, -4) : "";
  const db = getDb();
  const stored = db.select({ token: settings.calendarToken }).from(settings).get()?.token;
  if (!token || !stored || !tokensMatch(token, stored)) {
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
      completedAt: tasks.completedAt,
      updatedAt: tasks.updatedAt,
    })
    .from(tasks)
    .where(and(isNotNull(tasks.dueDate), isNull(tasks.deletedAt)))
    .orderBy(asc(tasks.dueDate), asc(tasks.id))
    .all();

  const ics = buildTaskCalendar(
    rows.map(({ completedAt, dueDate, ...t }) => ({ ...t, dueDate: dueDate!, completed: completedAt !== null, url: taskUrl(t) })),
    calendarHost(),
  );
  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="habit-tasks.ics"',
      "Cache-Control": "private, no-cache",
      "Referrer-Policy": "no-referrer",
    },
  });
}
