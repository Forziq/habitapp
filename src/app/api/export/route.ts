import { and, eq, isNull, ne } from "drizzle-orm";
import { getDb } from "@/db/client";
import { brainItems, classExceptions, classSeries, giftIdeas, goals, habitLogs, habits, healthDays, journalEntries, learnMoments, learnPlaylists, learnVideos, lists, mediaItems, moneyEntries, moneyLists, people, peopleGroups, personFacts, readingLogs, recordLinks, reviews, subscriptions, subtasks, taskSeries, tasks, templates } from "@/db/schema";
import { getAppContext } from "@/server/queries";
import { listCalendars } from "@/server/services/calendars";
import { exportPerfumes } from "@/server/services/perfumes";
import { linkStatus } from "@/server/services/class-link";

export async function GET() {
  const { settings: s, today } = await getAppContext();
  const db = getDb();
  const data = {
    exportedAt: new Date().toISOString(),
    settings: {
      dayEndHour: s.dayEndHour,
      morningTime: s.morningTime,
      morningOn: s.morningOn,
      eveningTime: s.eveningTime,
      eveningOn: s.eveningOn,
      accent: s.accent,
    },
    habits: db.select().from(habits).all(),
    habitLogs: db.select().from(habitLogs).all(),
    healthDays: db.select().from(healthDays).all(),
    goals: db.select().from(goals).where(isNull(goals.deletedAt)).all(),
    books: db.select().from(mediaItems).where(and(eq(mediaItems.kind, "book"), isNull(mediaItems.deletedAt))).all(),
    media: db.select().from(mediaItems).where(and(ne(mediaItems.kind, "book"), isNull(mediaItems.deletedAt))).all(),
    perfumes: exportPerfumes(),
    readingLogs: db.select().from(readingLogs).where(isNull(readingLogs.deletedAt)).all(),
    people: db.select().from(people).where(isNull(people.deletedAt)).all(),
    peopleGroups: db.select().from(peopleGroups).all(),
    personFacts: db.select().from(personFacts).where(isNull(personFacts.deletedAt)).all(),
    giftIdeas: db.select().from(giftIdeas).where(isNull(giftIdeas.deletedAt)).all(),
    brain: db.select().from(brainItems).where(and(eq(brainItems.draft, false), isNull(brainItems.deletedAt))).all(),
    learnPlaylists: db.select().from(learnPlaylists).all(),
    learnVideos: db.select().from(learnVideos).all(),
    learnNotes: db.select().from(learnMoments).where(isNull(learnMoments.deletedAt)).all(),
    links: db.select().from(recordLinks).where(eq(recordLinks.status, "kept")).all(),
    lists: db.select().from(lists).all(),
    tasks: db.select().from(tasks).where(isNull(tasks.deletedAt)).all(),
    subtasks: db.select().from(subtasks).where(isNull(subtasks.deletedAt)).all(),
    taskSeries: db.select().from(taskSeries).all(),
    templates: db.select().from(templates).where(isNull(templates.deletedAt)).all(),
    reviews: db.select().from(reviews).all(),
    journal: db.select().from(journalEntries).all(),
    moneyLists: db.select().from(moneyLists).all(),
    moneyEntries: db.select().from(moneyEntries).where(isNull(moneyEntries.deletedAt)).all(),
    subscriptions: db.select().from(subscriptions).where(isNull(subscriptions.deletedAt)).all(),
    classSeries: db.select().from(classSeries).where(isNull(classSeries.deletedAt)).all(),
    classExceptions: db.select().from(classExceptions).all(),
    // Without the links, which are secret.
    timetableLink: linkStatus()?.host ?? null,
    calendars: listCalendars().map(({ name, colour, host }) => ({ name, colour, host })),
  };
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="habit-export-${today}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
