// Fills a throwaway database with realistic demo data for screenshots and visual checks.
// Usage: npm run seed:demo   (DATABASE_PATH defaults to ./data/demo.db)
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { and, eq, inArray } from "drizzle-orm";
import { DEFAULT_POSITION_SIZING } from "../src/lib/position-size";
import { DEFAULT_ACCENT } from "../src/lib/accent";
import { WEEKDAYS } from "../src/lib/classes";
import { addDays, dayFor, dublinInstant, startOfWeek, weekdayIndex } from "../src/lib/day";
import type { Recurrence } from "../src/lib/recurrence";

const DEMO_PASSWORD = "demo-password";
const SESSION_DAYS = 30;
const HISTORY_DAYS = 90;

// Some texts are far too long on purpose, for the visual checks. DEMO_TIDY=1 (the public demo and the README's
// screenshots) takes the short one.
const fits = (long: string, short: string) => (process.env.DEMO_TIDY === "1" ? short : long);

const dbPath = path.resolve(process.env.DATABASE_PATH ?? "./data/demo.db");
const protectedPaths = [path.resolve("data/app.db"), "/data/app.db"];
if (protectedPaths.includes(dbPath)) {
  console.error(`Refusing to seed ${dbPath}: that is the real database.`);
  process.exit(1);
}
for (const suffix of ["", "-wal", "-shm"]) fs.rmSync(`${dbPath}${suffix}`, { force: true });
process.env.DATABASE_PATH = dbPath;

const today = dayFor(new Date(), 4);
const ago = (days: number) => addDays(today, -days);
const ahead = (days: number) => addDays(today, days);
const weekdayBit = (date: string) => 1 << ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7);
const MON_TO_SAT = 0b0111111;

// Deterministic gaps so screenshots are stable between runs.
const gap = (daysAgo: number, every: number) => daysAgo % every === 0;

async function main() {
  // Imported after DATABASE_PATH is set; the client reads it when first used.
  const { fakeFx } = await import("../tests/fake-fx");
  const { getDb } = await import("../src/db/client");
  const { activityLog, aiJobs, apiTokens, classExceptions, classLinks, classSeries, externalCalendars, externalEvents, fxRates, alarmLogs, habitLogs, healthDays, topTasks, habitPauses, habitSlips, habits, inboxItems, linkClasses, lists, oauthClients, oauthTokens, passkeys, pushSubscriptions, sessions, settings, subtasks, taskSeries, tasks, templates, users, wakeTimes } =
    await import("../src/db/schema");
  // Only the demo's own made-up links are sealed with this, so any value will do.
  process.env.SESSION_SECRET ??= "demo-only-secret-demo-only-secret-demo";
  const { seal } = await import("../src/server/secret-box");
  const { hashPassword } = await import("../src/server/auth/password");
  const db = getDb();

  function logsFor(habitId: number, rule: (daysAgo: number) => number | null) {
    for (let daysAgo = 0; daysAgo < HISTORY_DAYS; daysAgo++) {
      const value = rule(daysAgo);
      if (value !== null) db.insert(habitLogs).values({ habitId, date: ago(daysAgo), value }).run();
    }
  }

  const user = db
    .insert(users)
    .values({ username: "owner", passwordHash: await hashPassword(DEMO_PASSWORD) })
    .returning()
    .get();
  db.insert(settings)
    .values({ userId: user.id, accent: DEFAULT_ACCENT, calendarToken: randomBytes(32).toString("base64url"), tradingMode: "live", /* The demo and its pictures are there to show results. */ tradingHideUntilWrap: false, positionSizing: { ...DEFAULT_POSITION_SIZING, balance: "10000" } })
    .run();

  const token = process.env.DEMO_SESSION_TOKEN;
  if (token) {
    db.insert(sessions)
      .values({
        id: createHash("sha256").update(token).digest("hex"),
        userId: user.id,
        expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000),
      })
      .run();
  }

  const habitRows = [
    { name: "Drink water", emoji: "💧", type: "count" as const, target: 8, unit: "glasses", reminderTime: "10:00" },
    { name: "Read 20 pages", emoji: "📚", reminderTime: "22:00" },
    { name: "Meditate", emoji: "🧘", reminderTime: "07:30" },
    { name: fits("Stretch for ten minutes every morning before breakfast, even at weekends", "Stretch for ten minutes"), emoji: "" },
    { name: "Walk 8,000 steps", emoji: "👟", type: "count" as const, target: 8000, unit: "steps", schedule: "weekdays" as const, weekdays: MON_TO_SAT, reminderTime: "19:00", healthMetric: "steps" as const, healthThreshold: 8000 },
    { name: "Learn Spanish", emoji: "", archivedAt: new Date(Date.now() - 20 * 86_400_000) },
    { name: "Run", emoji: "🏃", schedule: "weekly" as const, perWeek: 3 },
    { name: "Practise guitar", emoji: "🎸", type: "duration" as const, target: 20, reminderTime: "18:30" },
    { name: "No phone in bed", emoji: "📵", type: "quit" as const },
    { name: "Yoga", emoji: "" },
    { name: "Cycle to college", emoji: "🚲" },
  ].map((h, sortOrder) =>
    db.insert(habits).values({ ...h, sortOrder, createdAt: new Date(Date.now() - HISTORY_DAYS * 86_400_000) }).returning().get(),
  );
  const [water, read, meditate, stretch, walk, spanish, run, guitar, phone, yoga, cycle] = habitRows;

  // 13-day streak up to yesterday (today partly done), then patchy history.
  logsFor(water.id, (d) => (d === 0 ? 5 : d < 14 ? (gap(d, 3) ? 9 : 8) : gap(d, 7) ? null : gap(d, 5) ? 5 : 8));
  // 33-day streak, done today.
  logsFor(read.id, (d) => (d < 33 || !gap(d, 5) ? 1 : null));
  // Streak broken at the weekend.
  logsFor(meditate.id, (d) => (d < 2 || d === 6 || gap(d, 4) ? null : 1));
  logsFor(stretch.id, (d) => (d < 2 || d === 3 || gap(d, 6) || (d > 9 && d % 5 < 3) ? 1 : null));
  // Shares its streak with stretching, which is done today, so this one isn't needed.
  logsFor(yoga.id, (d) => (d === 2 || d === 4 || d === 5 || (d < 30 && d % 6 === 0 && d > 0) ? 1 : null));
  db.update(habits).set({ streakGroup: 1 }).where(inArray(habits.id, [stretch.id, yoga.id])).run();
  // Paused over the holidays, and done anyway one day since.
  logsFor(cycle.id, (d) => (d === 1 || (d > 3 && !gap(d, 8)) ? 1 : null));
  db.insert(habitPauses).values({ habitId: cycle.id, fromDate: ago(3), toDate: ahead(6) }).run();
  // Mon to Sat.
  logsFor(walk.id, (d) => (weekdayBit(ago(d)) & MON_TO_SAT ? (gap(d, 11) ? 4210 : 8000 + ((d * 97) % 900)) : null));
  logsFor(spanish.id, (d) => (d > 20 && gap(d, 2) ? 1 : null));
  // Three days a week, most weeks.
  logsFor(run.id, (d) => (d > 0 && d % 7 < 5 && d % 2 === 1 && !gap(d, 9) ? 1 : null));
  // Done today, so ticking the rest closes the day.
  logsFor(guitar.id, (d) => (d === 0 ? 20 : gap(d, 4) ? null : 15 + ((d * 7) % 15)));
  // A skipped day, and notes that show on hover.
  db.insert(habitLogs).values({ habitId: meditate.id, date: ago(6), value: 0, status: "skipped", note: "Away for the weekend" }).run();
  db.update(habitLogs).set({ note: "Big gym day" }).where(and(eq(habitLogs.habitId, water.id), eq(habitLogs.date, ago(0)))).run();
  db.update(habitLogs).set({ note: "Finished the book" }).where(and(eq(habitLogs.habitId, read.id), eq(habitLogs.date, ago(3)))).run();
  for (const [daysAgo, note] of [[4, "Late night messages"], [19, ""], [26, "Couldn't sleep"], [41, ""]] as const) {
    db.insert(habitSlips).values({ habitId: phone.id, at: new Date(Date.now() - daysAgo * 86_400_000), date: ago(daysAgo), note }).run();
  }

  const inbox = db.select().from(lists).where(eq(lists.isInbox, true)).get()!;
  const [work, home] = ["Work", "Home", "Someday"].map((name, i) =>
    db.insert(lists).values({ name, sortOrder: i + 1 }).returning().get(),
  );

  const completedAt = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000);
  const taskRows: (Partial<typeof tasks.$inferInsert> & { title: string; listId: number })[] = [
    // Overdue
    { title: "Send invoice to the accountant", listId: work.id, dueDate: ago(5), priority: 3 },
    { title: "Book dentist", listId: inbox.id, dueDate: ago(2), priority: 1 },
    { title: "Return parcel", listId: home.id, dueDate: ago(1), notes: "Label is in the hall drawer. Drop-off closes at 6pm." },
    // Due today
    { title: "Team stand-up", listId: work.id, dueDate: today, dueTime: "14:30", reminderOffsetMin: 15, priority: 2 },
    { title: "Water the plants", listId: home.id, dueDate: today },
    { title: "Reply to Sam", listId: inbox.id, dueDate: today, priority: 1 },
    // An assignment: on Today with a countdown.
    { title: "Databases report", listId: inbox.id, dueDate: ahead(4), isAssignment: true, classModule: "COMP2007" },
    // Upcoming
    { title: "Plan the quarterly review", listId: work.id, dueDate: ahead(1), priority: 2, notes: "Pull last quarter's numbers first." },
    { title: "Pick up prescription", listId: inbox.id, dueDate: ahead(2) },
    {
      title: fits("Ring the landlord about the boiler service and ask whether the gas safety certificate has been renewed", "Ring the landlord about the boiler"),
      listId: home.id,
      dueDate: ahead(4),
      priority: 1,
    },
    { title: "Renew car insurance", listId: inbox.id, dueDate: ahead(6), priority: 3 },
    // No date
    { title: "Read the new design article", listId: inbox.id },
    { title: "Tidy the shed", listId: home.id },
    { title: "Update the CV", listId: work.id, priority: 1 },
    // Completed
    { title: "Buy milk", listId: inbox.id, dueDate: ago(1), completedAt: completedAt(1) },
    { title: "Submit expenses", listId: work.id, dueDate: ago(3), completedAt: completedAt(2) },
    { title: "Change bed linen", listId: home.id, completedAt: completedAt(3) },
  ];
  const taskIds = new Map(
    taskRows.map((t, sortOrder) => [t.title, db.insert(tasks).values({ ...t, sortOrder }).returning({ id: tasks.id }).get().id]),
  );

  const repeats: [string, Recurrence][] = [
    ["Water the plants", { type: "interval", days: 3 }],
    ["Team stand-up", { type: "weekdays", weekdays: 0b0011111 }],
    ["Renew car insurance", { type: "monthly", day: Number(ahead(6).slice(8)) }],
  ];
  for (const [title, rule] of repeats) {
    const task = db.select().from(tasks).where(eq(tasks.id, taskIds.get(title)!)).get()!;
    const { listId, notes, priority, dueTime, reminderOffsetMin } = task;
    const series = db.insert(taskSeries).values({ rule, title, listId, notes, priority, dueTime, reminderOffsetMin }).returning().get();
    db.update(tasks).set({ seriesId: series.id, seriesDate: task.dueDate }).where(eq(tasks.id, task.id)).run();
  }

  const checklists: Record<string, [title: string, done: boolean][]> = {
    "Plan the quarterly review": [["Pull the numbers", true], ["Draft the slides", false], ["Book a room", false]],
    "Reply to Sam": [["Find the photos", true], ["Suggest a date", false]],
  };
  for (const [title, steps] of Object.entries(checklists)) {
    steps.forEach(([step, done], sortOrder) => db.insert(subtasks).values({ taskId: taskIds.get(title)!, title: step, done, sortOrder }).run());
  }

  // Today's Top 3, last night from Apple Health and yesterday's journal.
  ["Reply to Sam", "Send invoice to the accountant", "Water the plants"].forEach((title, position) =>
    db.insert(topTasks).values({ date: today, taskId: taskIds.get(title)!, position }).run(),
  );
  db.insert(healthDays).values({ date: today, steps: 5140, sleepMinutes: 432, updatedAt: new Date() }).run();
  // Two weeks before it, with a day the phone sent nothing and two nights only the alarm knows about.
  for (let daysAgo = 1; daysAgo < 15; daysAgo++) {
    if (daysAgo === 5) continue;
    db.insert(healthDays).values({ date: ago(daysAgo), steps: 4200 + ((daysAgo * 2777) % 9000), sleepMinutes: daysAgo <= 2 ? null : 350 + ((daysAgo * 53) % 160), workouts: daysAgo % 3 === 1 ? 1 : 0, updatedAt: new Date() }).run();
  }

  // Captured notes: three to sort (one queued for Claude), one kept as a trade note. A split waits for Claude.
  const captured = (hoursAgo: number) => new Date(Date.now() - hoursAgo * 3_600_000);
  const notes = db
    .insert(inboxItems)
    .values([
      { text: "Call the GP about the repeat prescription fri 10am", createdAt: captured(1) },
      { text: "Idea: a weekly money check-in on Sunday evenings", createdAt: captured(5) },
      { text: "Look up a cheaper phone plan", createdAt: captured(26) },
      { text: "Entered EURUSD before the 15 min candle closed again", createdAt: captured(30), sortedAt: captured(29), sortedTo: "trade_note" },
    ])
    .returning({ id: inboxItems.id })
    .all();
  db.insert(aiJobs)
    .values([
      { type: "sort_inbox", targetTable: "inbox_items", targetId: notes[2].id },
      { type: "split_task", targetTable: "tasks", targetId: taskIds.get("Update the CV")! },
    ])
    .run();
  // Wake-up times for this week and last (weekdays earlier), and last night's alarm. The Monday prompt is answered.
  const monday = startOfWeek(today);
  for (const weekStart of [addDays(monday, -7), monday]) {
    db.insert(wakeTimes)
      .values([0, 1, 2, 3, 4].map((i) => ({ date: addDays(weekStart, i), time: i === 2 ? "08:30" : "07:15" })))
      .run();
  }
  db.update(settings).set({ sleepWeekAsked: monday }).run();
  for (const [daysAgo, setAt, alarmAt, cycles] of [[3, "23:40", "07:10", 5], [2, "00:20", "07:50", 5], [1, "23:10", "05:55", 4]] as const) {
    const night = ago(daysAgo);
    const alarmDay = addDays(night, 1);
    db.insert(alarmLogs)
      .values({ setAt: dublinInstant(setAt < "12:00" ? alarmDay : night, setAt), alarmAt: dublinInstant(alarmDay, alarmAt), cycles })
      .run();
  }

  await seedTaskImage(taskIds.get("Book dentist")!);
  await seedTrading(ago, new Date(Date.now() - 3_600_000));
  await seedLearning();
  await seedSolana(ago);
  await seedMoney(ago, ahead);
  await seedNews();
  // For the position size calculator, which would fetch them otherwise.
  const { date, rates } = fakeFx(ago(1));
  db.insert(fxRates).values({ id: 1, date, rates, fetchedAt: new Date() }).run();
  await seedGoals({ read: read.id, meditate: meditate.id, tasks: ["Reply to Sam", "Send invoice to the accountant", "Water the plants"].map((title) => taskIds.get(title)!) });
  await seedMedia(read.id, ahead);
  await seedPerfumes();
  await seedPeople();
  await seedReviews(taskIds.get("Reply to Sam")!);
  await seedQuarters();
  await seedBrain();
  await seedCountdowns();
  await seedParcels();

  db.insert(templates)
    .values([
      {
        name: "Weekend away",
        tasks: [
          { title: "Book somewhere to stay", offsetDays: 0, dueTime: "09:00", listId: home.id, priority: 2 },
          { title: "Ask next door to feed the cat", offsetDays: 3, dueTime: null, listId: null, priority: 0 },
          { title: "Pack", offsetDays: 5, dueTime: "18:00", listId: home.id, priority: 0 },
        ],
      },
      { name: "Month end", tasks: [{ title: "Send invoices", offsetDays: 0, dueTime: null, listId: work.id, priority: 3 }] },
    ])
    .run();

  // Week 10 of a term. Three classes fall on today, whichever day that is, and two of them overlap.
  const termStart = addDays(startOfWeek(today), -9 * 7);
  const term = { validFrom: termStart, weekOne: termStart, validUntil: addDays(termStart, 15 * 7 - 3) };
  const todayIndex = weekdayIndex(today);
  const workday = (step: number) => WEEKDAYS[(Math.min(todayIndex, 4) + step) % 5];
  const classRows = [
    { moduleCode: "COMP2007", title: "Databases", kind: "lecture" as const, lecturer: "Aoife Byrne", room: "A-101", weekday: WEEKDAYS[todayIndex], start: "09:00", end: "11:00", colour: "lagoon" as const },
    { moduleCode: "COMP2012", title: "Operating systems and computer architecture", kind: "lab" as const, lecturer: "Tom Walsh", room: "B-204", weekday: WEEKDAYS[todayIndex], start: "11:00", end: "13:00", colour: "cobalt" as const },
    { moduleCode: "", title: "Study group", kind: "other" as const, room: "Library", weekday: WEEKDAYS[todayIndex], start: "12:00", end: "13:00", colour: "slate" as const },
    { moduleCode: "COMP2007", title: "Databases", kind: "lab" as const, lecturer: "Aoife Byrne", room: "B-110", weekday: workday(1), start: "14:00", end: "16:00", colour: "lagoon" as const },
    { moduleCode: "STAT2301", title: "Statistics", kind: "lecture" as const, lecturer: fits("Maximiliana Featherstonehaugh-Wolstenholme", "Mary Keane"), room: "A-014", weekday: workday(2), start: "10:00", end: "11:00", colour: "violet" as const },
    { moduleCode: "STAT2301", title: "Statistics", kind: "tutorial" as const, lecturer: "Priya Nair", room: "A-020", weekday: workday(3), start: "09:30", end: "10:00", colour: "violet" as const },
    { moduleCode: "COMP2020", title: "Web development", kind: "lecture" as const, lecturer: "Priya Nair", room: "A-101", weekday: workday(3), start: "15:00", end: "17:00", colour: "berry" as const, weekRule: "custom" as const, weeks: [1, 2, 3, 4, 5, 8, 9, 10, 11, 12] },
  ].map((row) => db.insert(classSeries).values({ ...term, ...row }).returning().get());
  const thisWeek = (index: number) => addDays(startOfWeek(today), WEEKDAYS.indexOf(classRows[index].weekday));
  db.insert(classExceptions)
    .values([
      { seriesId: classRows[1].id, date: today, kind: "moved", newRoom: "B-310" },
      { seriesId: classRows[4].id, date: thisWeek(4), kind: "cancelled" },
    ])
    .run();

  const { createAssessment, setGradeTarget } = await import("../src/server/services/grades");
  const marks: [module: string, name: string, weight: string, mark: string | null, dueDate?: string][] = [
    ["COMP2007", "Lab exam", "30", "34/50"],
    ["COMP2007", fits("Group project with a long name, handed in twice", "Group project"), "10", "72.5"],
    ["COMP2007", "Exam", "50", null, ahead(24)],
    ["COMP2007", "Reflection", "10", null],
    ["STAT2301", "Class test", "30", "35"],
    ["STAT2301", "Weekly sheets", "20", "45"],
    ["COMP2020", "Portfolio", "60", "74"],
    ["COMP2020", "Presentation", "40", "66"],
  ];
  for (const [module, name, weight, mark, dueDate] of marks) createAssessment({ module, name, weight, mark, dueDate });
  setGradeTarget("COMP2007", "60");
  setGradeTarget("STAT2301", "70");
  setGradeTarget("COMP2020", "70");

  // DEMO_CLASS_CHANGES=1: the timetable follows a link, which has changed four classes.
  if (process.env.DEMO_CLASS_CHANGES === "1") {
    const { dublinNow, segmentsOf } = await import("../src/server/services/linked-classes");
    const { linkWeeks } = await import("../src/lib/class-link");
    const at = dublinNow(new Date());
    const link = db.insert(classLinks).values({ encryptedUrl: seal("https://timetables.example.com/me.ics", "timetable link"), weekOnes: [termStart], skipped: 2, lastTriedAt: new Date(), lastFetchedAt: new Date(Date.now() - 12 * 60_000) }).returning().get();
    const follow = (index: number) => {
      const texts = { moduleCode: "", title: "", kind: "other" as const, lecturer: "" };
      const { id } = db.insert(linkClasses).values({ linkId: link.id, value: { ...texts, weekday: "monday", start: "", end: "", room: "", weeks: [], oneOffs: {}, uids: [] }, seen: { ...texts, weeks: {}, asks: [] } }).returning().get();
      db.update(classSeries).set({ linkClassId: id }).where(eq(classSeries.id, classRows[index].id)).run();
      const { app } = segmentsOf(id, at)[0];
      return { id, value: { ...app, oneOffs: {}, uids: [] }, texts: { moduleCode: app.moduleCode, title: app.title, kind: app.kind, lecturer: app.lecturer } };
    };
    const save = (id: number, value: typeof linkClasses.$inferInsert.value, seen: typeof linkClasses.$inferInsert.seen) => db.update(linkClasses).set({ value, seen }).where(eq(linkClasses.id, id)).run();
    const each = <T, U>(weeks: Record<string, T>, change: (one: T) => U) => Object.fromEntries(Object.entries(weeks).map(([week, one]) => [week, change(one)]));

    const lab = follow(3);
    const moved = { ...lab.value, room: "Main building, M-112" };
    save(lab.id, moved, { ...lab.texts, weeks: each(linkWeeks(lab.value), (one) => ({ ...one, room: "B-204" })), asks: lab.value.weeks.map((week) => `${week} room`) });
    const lecture = follow(4);
    save(lecture.id, lecture.value, { ...lecture.texts, weeks: each(linkWeeks(lecture.value), (one) => ({ ...one, start: "09:00", end: "10:00", room: "A-020" })), asks: [] });
    const tutorial = follow(5);
    const [week, one] = Object.entries(linkWeeks(tutorial.value)).at(-1)!;
    save(tutorial.id, tutorial.value, { ...tutorial.texts, weeks: { ...linkWeeks(tutorial.value), [addDays(week, 7)]: { ...one, date: addDays(one.date, 7) } }, asks: [] });
    const added = follow(6);
    save(added.id, added.value, { ...added.texts, weeks: {}, asks: [] });
  }

  const fetched = { lastTriedAt: new Date(), lastFetchedAt: new Date(Date.now() - 12 * 60_000) };
  const [family, society] = [
    { name: "Family", colour: "berry" as const, encryptedUrl: seal("https://calendar.example.com/family.ics", "calendar link"), ...fetched },
    { name: "Film society", colour: "cobalt" as const, encryptedUrl: seal("https://films.example.com/events.ics", "calendar link"), ...fetched, lastError: "The calendar's server took too long to answer." },
  ].map((row) => db.insert(externalCalendars).values(row).returning().get());
  db.insert(externalEvents)
    .values([
      { calendarId: family.id, title: "Recycling collection", date: today, endDate: today },
      { calendarId: family.id, title: "Dinner at Nan's", location: "Howth", date: today, start: "19:00", endDate: today, end: "21:30" },
      { calendarId: society.id, title: "Screening: The Third Man", location: "Room A-101", date: ahead(2), start: "18:30", endDate: ahead(2), end: "20:30" },
      { calendarId: family.id, title: "Weekend in Cork", date: ahead(4), endDate: ahead(5) },
    ])
    .run();

  db.insert(passkeys)
    .values({
      userId: user.id,
      credentialId: randomBytes(16).toString("base64url"),
      publicKey: randomBytes(65),
      transports: JSON.stringify(["internal", "hybrid"]),
      name: "iPhone",
    })
    .run();
  db.insert(pushSubscriptions)
    .values({
      endpoint: `https://push.example.test/${randomBytes(12).toString("hex")}`,
      p256dh: randomBytes(65).toString("base64url"),
      auth: randomBytes(16).toString("base64url"),
      deviceLabel: "iPhone",
    })
    .run();

  const sha256 = (value: Buffer) => createHash("sha256").update(value).digest("hex");
  const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000);
  const claude = db
    .insert(apiTokens)
    .values({ name: "Claude Code", scope: "write", tokenHash: sha256(randomBytes(32)), lastUsedAt: hoursAgo(2) })
    .returning()
    .get();
  const widget = db
    .insert(apiTokens)
    .values({ name: "Widget", scope: "read", tokenHash: sha256(randomBytes(32)) })
    .returning()
    .get();
  db.insert(apiTokens)
    .values({ name: "iPhone", scope: "caldav", tokenHash: sha256(randomBytes(32)), lastUsedAt: hoursAgo(1) })
    .run();
  // Claude, connected by signing in, and the same app asking again: /oauth/authorize?client_id=demo-claude…
  db.insert(oauthClients)
    .values({ id: "demo-claude", name: "Claude", redirectUris: ["https://claude.ai/api/mcp/auth_callback"] })
    .run();
  const connection = db
    .insert(apiTokens)
    .values({ name: "Claude", scope: "write", clientId: "demo-claude", tokenHash: sha256(randomBytes(32)), lastUsedAt: hoursAgo(5) })
    .returning()
    .get();
  db.insert(oauthTokens)
    .values({ hash: sha256(randomBytes(32)), connectionId: connection.id, kind: "refresh", expiresAt: new Date(Date.now() + 30 * 86_400_000) })
    .run();
  const shortDate = (date: string) =>
    new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(
      new Date(`${date}T12:00:00Z`),
    );
  const activityRows = [
    { at: hoursAgo(2), source: "mcp", tokenId: claude.id, action: "create", entity: "task", summary: "Added task “Book dentist”" },
    { at: hoursAgo(3), source: "mcp", tokenId: claude.id, action: "create", entity: "task", summary: "Added 3 tasks", entityId: null },
    { at: hoursAgo(20), source: "api", tokenId: widget.id, action: "log", entity: "habit", summary: `Set “Drink water” to 5 for ${shortDate(today)}` },
    { at: hoursAgo(30), source: "mcp", tokenId: claude.id, action: "update", entity: "task", summary: `Moved “${fits("Ring the landlord about the boiler service and ask whether the gas safety certificate has been renewed", "Ring the landlord about the boiler")}” to tomorrow` },
    { at: hoursAgo(52), source: "api", tokenId: claude.id, action: "log", entity: "habit", summary: `Set “Read 20 pages” to done for ${shortDate(ago(2))}` },
  ] as const;
  // Oldest first, so the newest rows get the highest ids the app sorts by.
  for (const row of [...activityRows].reverse()) db.insert(activityLog).values(row).run();

  console.log(
    `Seeded ${path.relative(process.cwd(), dbPath)}: ${habitRows.length} habits, ${taskRows.length} tasks, 4 lists, ${classRows.length} classes, 2 calendars, 2 API tokens, 1 connected app, user "owner"${token ? ", demo session" : ""}.`,
  );
}

/** This week's news, made up. */
function news(fakeNews: typeof import("../tests/fake-news").fakeNews) {
  return fakeNews().map((event) => ({ ...event, title: event.title.startsWith("BOE Gov") ? fits(event.title, "BOE Gov Speaks") : event.title }));
}

async function seedNews() {
  const { fakeNews } = await import("../tests/fake-news");
  const { saveNews } = await import("../src/server/services/news");
  saveNews(news(fakeNews));
}

/** Two months of spending in three lists, an entry in dollars and four subscriptions, one renewing soon. */
async function seedMoney(ago: (days: number) => string, ahead: (days: number) => string) {
  const money = await import("../src/server/services/money");
  const { createSubscription } = await import("../src/server/services/subscriptions");
  const { addCategories } = await import("../src/server/services/money-categories");
  // One that Claude added.
  addCategories([{ name: "Hair and care", help: "Haircuts, soap, shampoo.", icon: "tag" }]);
  const [personal] = money.moneyListItems();
  const trading = money.createMoneyList({ name: "Trading", colour: "violet", countsAsProfit: true }).id;
  const side = money.createMoneyList({ name: fits("Print shop side project with a long name", "Print shop"), colour: "lagoon" }).id;
  money.archiveMoneyList(money.createMoneyList({ name: "Summer trip", colour: "berry" }).id, true);

  const usual = [["Groceries", "23.40", "groceries"], ["Lunch", "8.50", "eating_out"], ["Bus", "2", "transport"], ["Coffee", "3.80", "eating_out"], ["Haircut", "18", "hair_and_care"], ["Shoes", "31.15", "shopping"], ["Cinema with Sam", "12.50", "fun"]] as const;
  for (let day = 60; day >= 1; day--) {
    const [note, amount, category] = usual[day % usual.length];
    if (day % 3 !== 0) money.createEntry({ kind: "expense", amount, currency: "EUR", listId: personal.id, date: ago(day), note, category });
  }
  const reselling = money.createMoneyList({ name: "Reselling", colour: "berry", countsAsProfit: true }).id;
  for (const [day, kind, amount, note] of [[2, "income", "85", "Jacket sold"], [3, "expense", "31.50", "Two jackets"], [16, "income", "120", "Trainers sold"], [18, "expense", "52", "Trainers"], [40, "income", "210", "Camera sold"], [44, "expense", "95", "Camera"]] as const) {
    money.createEntry({ kind, amount, currency: "EUR", listId: reselling, date: ago(day), note, ...(kind === "expense" && { category: "shopping" }) });
  }
  for (const day of [0, 30]) money.createEntry({ kind: "income", amount: "640", currency: "EUR", listId: personal.id, date: ago(day), note: "Wages" });
  money.createEntry({ kind: "expense", amount: "45", currency: "EUR", listId: trading, date: ago(1), note: "Practice account", category: "investing" });
  money.createEntry({ kind: "expense", amount: "20", currency: "USD", listId: trading, date: ago(0), note: "Charting", category: "subscriptions" });
  money.createEntry({ kind: "expense", amount: "64.99", currency: "EUR", listId: side, date: ago(0), note: fits("Business cards, 250 of them, on the thicker paper with rounded corners", "Business cards") });
  money.createEntry({ kind: "expense", amount: "12.40", currency: "EUR", listId: personal.id, date: ago(0), note: "" });

  // Three screenshots of a banking app: one is read, one couldn't be, one waits for Claude.
  const { default: sharp } = await import("sharp");
  const { storeImage } = await import("../src/server/media");
  const { addMoneyShot } = await import("../src/server/services/money-shots");
  const { completeJob, dismissJob, requireOpenJob } = await import("../src/server/services/ai-queue");
  const rows = [90, 170, 250, 330].map((y) => `<circle cx="40" cy="${y}" r="20" fill="#c7d2fe"/><rect x="76" y="${y - 12}" width="110" height="10" fill="#334155"/><rect x="250" y="${y - 6}" width="50" height="12" fill="#334155"/>`);
  const phone = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="330" height="700"><rect width="330" height="700" fill="#f8fafc"/><rect x="20" y="24" width="90" height="16" fill="#0f172a"/>${rows.join("")}</svg>`)).png().toBuffer();
  const read = addMoneyShot((await storeImage("money", phone)).key).id;
  completeJob({ id: requireOpenJob("read_money", read).id, entries: [{ amount: "17.35", date: ago(1), note: "Pharmacy" }] });
  const unread = addMoneyShot((await storeImage("money", phone)).key).id;
  dismissJob(requireOpenJob("read_money", unread).id, "The amounts are cut off on the right.");
  addMoneyShot((await storeImage("money", phone)).key);

  // Paid every month but not a subscription yet: suggested.
  for (const [note, amount, day] of [["Claude", "22.14", 10], ["Cloud storage", "2.99", 12]] as const) {
    for (const months of [0, 1, 2]) money.createEntry({ kind: "expense", amount, currency: "EUR", listId: personal.id, date: ago(day + months * 30), note, category: "subscriptions" });
  }
  createSubscription({ name: "Phone plan", amount: "20", currency: "EUR", cadence: "monthly", nextRenewal: ahead(4), remind: true, listId: personal.id });
  createSubscription({ name: "Netflix", amount: "12.99", currency: "EUR", cadence: "monthly", nextRenewal: ahead(15), remind: true, listId: personal.id });
  createSubscription({ name: "Data feed", amount: "14.95", currency: "USD", cadence: "monthly", nextRenewal: ahead(21), remind: false, listId: trading });
  createSubscription({ name: "Domain name", amount: "14", currency: "EUR", cadence: "yearly", nextRenewal: ahead(200), remind: true, listId: side });

  const splits = await import("../src/server/services/splits");
  const payout = splits.createSplitGroup({ name: "Trading payout", parts: [{ name: "Tax", percent: 30 }, { name: "Savings", percent: 40 }, { name: "Next evaluation", percent: 10 }] }).id;
  const wages = splits.createSplitGroup({ name: "Wages", parts: [{ name: "Rent", amount: 200 }, { name: fits("Savings for the summer trip with friends", "Savings"), percent: 25 }, { name: "Spending", percent: 75 }] }).id;
  splits.archiveSplitGroup(splits.createSplitGroup({ name: "Summer job", parts: [{ name: "Savings", percent: 50 }] }).id, true);
  for (const [groupId, amount] of [[payout, 1200], [wages, 640], [payout, 385.55]] as const) splits.saveSplit({ groupId, amount });
}

/**
 * The made-up wallet of the tests, as if it had traded yesterday afternoon: a trade that closed, one still open and a failed attempt.
 * The closed one has notes, some of them from the old journal, and the Chrome extension has a token.
 */
async function seedSolana(ago: (days: number) => string) {
  const { FakeProvider, fakeDeps, fixtureTxs } = await import("../tests/fake-solana");
  const { CLOSED, keyIn, OPEN } = await import("../tests/fixtures/solana/positions");
  const { WALLET } = await import("../tests/fixtures/solana/wallet");
  const { activeWallet, saveWallet, startSync } = await import("../src/server/services/solana-sync");
  const { createExtensionToken } = await import("../src/server/services/tokens");
  const txs = fixtureTxs();
  const shift = Math.floor(dublinInstant(ago(1), "14:00").getTime() / 1000) - txs[0].blockTime!;
  saveWallet({ address: WALLET, from: ago(30) });
  await startSync(fakeDeps(new FakeProvider(txs.map((tx) => ({ ...tx, blockTime: tx.blockTime! + shift })), 100, "GIGACAT"), undefined, new Date()));
  createExtensionToken();

  const { addListItem, startSession, updateTrade } = await import("../src/server/services/trading");
  const { saveTradingDay } = await import("../src/server/services/trading-days");
  addListItem({ kind: "tag", name: "Rugged", polarity: "mistake", side: "solana" });
  addListItem({ kind: "tag", name: "Good research", polarity: "positive", side: "solana" });
  addListItem({ kind: "rule", name: "Sell half at double", side: "solana" });
  const { getDb } = await import("../src/db/client");
  const { solanaReflections, trades } = await import("../src/db/schema");
  const keyOf = (position: typeof OPEN) => keyIn(activeWallet()!.id, position);
  const idOf = (position: typeof OPEN) => getDb().select({ id: trades.id }).from(trades).where(eq(trades.positionKey, keyOf(position))).get()!.id;
  updateTrade({ id: idOf(CLOSED), setup: "Narrative", lesson: "Let it run", tags: ["Good research"], comment: "Sold too early." });
  updateTrade({ id: idOf(OPEN), comment: "Holding a tenth." });
  getDb()
    .insert(solanaReflections)
    .values({ positionKey: keyOf(CLOSED), grade: "B", confidence: 4, terminal: "padre", planned: true, entryReason: "Volume before the crowd", plannedTargetPct: "100", takeAgain: false, outcomeDriver: "good_execution", updatedAt: new Date() })
    .run();
  startSession({ side: "solana", plan: "Two tokens at most, small size.", maxTrades: 2 });
  await seedChain(ago);
  saveTradingDay({ date: ago(1), side: "solana", comment: "Sold too early, but the size was right." });
}

/** Over a hundred quick trades at 18 different hours and on every weekday, none with a setup or a feeling, and without a price in euro. Three are from today. */
async function seedChain(ago: (days: number) => string) {
  const { getDb } = await import("../src/db/client");
  const { solanaPositions, trades } = await import("../src/db/schema");
  const { activeWallet } = await import("../src/server/services/solana-sync");
  const { queueJobRow } = await import("../src/server/services/ai-queue-rows");
  const { completeJob, requireOpenJob } = await import("../src/server/services/ai-queue");
  const wallet = activeWallet()!;
  const names = ["Brindlo", "Mosslet", "Pixling", "Wobbo", "Kitelet", "Noodlo", "Tofuso", "Glimmo", "Ottolo"];
  const holds = [42, 180, 300, 260, 25, 900, 5400, 340, 30_000, 75, 640];
  const LAMPORTS = 1e9;
  const now = Date.now();
  const midday = dublinInstant(today, "05:00").getTime();
  for (let i = 0; i < 108; i++) {
    const hold = holds[i % holds.length];
    const openedAt = i < 3 ? new Date(now - (i + 1) * 9 * 60_000) : new Date(dublinInstant(ago(1 + Math.floor(i / 3)), `${String(5 + ((i * 7) % 18)).padStart(2, "0")}:${String((i * 13) % 60).padStart(2, "0")}`));
    if (i < 3 && openedAt.getTime() < midday) continue;
    const seconds = i < 3 ? 42 * (i + 1) : hold;
    const stillOpen = i % 27 === 14;
    const solIn = Math.round((0.05 + ((i * 5) % 9) * 0.03) * LAMPORTS);
    const part = i % 13 === 5 ? 0 : (i * 11) % 19 < 8 ? 0.08 + (i % 7) * 0.11 : -0.06 - (i % 5) * 0.07;
    const gross = Math.round(solIn * part);
    const fees = 1_500_000;
    const net = gross - fees;
    const closedAt = stillOpen ? null : new Date(openedAt.getTime() + seconds * 1000);
    const key = `${wallet.id}:demo${i}:buy`;
    const { id: tradeId } = getDb()
      .insert(trades)
      .values({ source: "solana", kind: "live", direction: "long", currency: "SOL", instrument: names[i % names.length], positionKey: key, dedupeKey: key, entryAt: openedAt, exitAt: closedAt, entryPrice: "0.00000003", exitPrice: stillOpen ? null : "0.00000004", size: "1000000", pnlMinor: stillOpen ? null : gross, feesMinor: fees, updatedAt: openedAt })
      .returning({ id: trades.id })
      .get();
    getDb()
      .insert(solanaPositions)
      .values({
        positionKey: key, tradeId, walletId: wallet.id, mint: `demo${i}`, status: stillOpen ? "open" : "closed", openedAt, closedAt, holdingSeconds: stillOpen ? null : seconds,
        buyCount: 1, sellCount: 1, failedCount: 0, qtyBoughtRaw: 1000n, qtySoldRaw: stillOpen ? 500n : 1000n, qtyHeldRaw: stillOpen ? 500n : 0n,
        solIn: BigInt(solIn), solOut: BigInt(stillOpen ? Math.round(solIn * 0.6) : solIn + gross), basisRemaining: BigInt(stillOpen ? Math.round(solIn / 2) : 0), peakCapital: BigInt(solIn),
        feeNetwork: 10_000n, feePriority: 490_000n, feeTip: 1_000_000n, feePlatform: 0n, feeFailed: 0n, feesTotal: BigInt(fees), grossPnl: BigInt(gross), netPnl: BigInt(net),
        roi: stillOpen ? null : String(net / solIn), outcome: stillOpen ? null : part === 0 ? "breakeven" : net > 0 ? "win" : "loss",
        rentPaid: 0n, rentRefunded: 0n, entryVenue: i % 4 === 0 ? "pumpswap" : "pump_curve", tokenAgeAtEntrySeconds: [90, 700, 5000, 40_000, 200_000][i % 5],
      })
      .run();
    if (i >= 3 || stillOpen) continue;
    queueJobRow("review_trade", "trades", tradeId);
    // The newest is still waiting.
    if (i > 0) completeJob({ id: requireOpenJob("review_trade", tradeId).id, wentWrong: `Held ${seconds} seconds with no plan for the exit.`, didWell: "Small size, so it stayed small.", nextTime: "Pick the exit before you buy.", headline: "Small and quick, without an exit" });
  }
}

/** Two goals this month, the first of them part of one of the year's, one to come and one that is over. */
async function seedGoals({ read, meditate, tasks }: { read: number; meditate: number; tasks: number[] }) {
  const goals = await import("../src/server/services/goals");
  const { moneyListItems } = await import("../src/server/services/money");
  const { getDb } = await import("../src/db/client");
  const { goals: goalTable } = await import("../src/db/schema");
  const year = today.slice(0, 4);
  const month = today.slice(0, 7);
  const [nextMonth, lastMonth] = [ahead(32).slice(0, 7), addDays(`${month}-01`, -1).slice(0, 7)];
  const evenings = goals.createGoal({ name: "Read on 300 evenings", period: year, source: { type: "habits", habitIds: [read] }, target: 300 });
  goals.createGoal({ name: "Log 100 trades", period: year, source: { type: "trades", kind: "live" }, target: 100 });
  goals.createGoal({ name: "Make the first thousand after fees", period: year, source: { type: "pnl", currency: "USD", kind: "live" }, target: "1000" });
  goals.createGoal({ name: fits("Get the flat and the paperwork in order before the summer, one thing at a time", "Get the flat in order"), period: year, source: { type: "tasks", taskIds: tasks } });
  goals.createGoal({ name: "Read on 25 evenings", period: month, source: { type: "habits", habitIds: [read] }, target: 25, yearGoalId: month.startsWith(year) ? evenings.id : null });
  goals.createGoal({ name: "Put money aside", period: month, source: { type: "saved", list: moneyListItems()[0].id }, target: "900" });
  goals.createGoal({ name: "20 trades with every rule kept", period: month, source: { type: "rules_kept", kind: "live" }, target: 20 });
  goals.createGoal({ name: "Three workouts a week", period: nextMonth, source: { type: "workout_weeks", perWeek: 3 }, target: 4 });
  goals.createGoal({ name: "Profit", period: month, source: { type: "profit" }, target: "200", repeats: true });
  goals.createGoal({ name: "Profit", period: year, source: { type: "profit" }, target: "1500" });
  // Two long ones: a year ago to two years on, filled from money, and one of steps.
  const far = (years: number) => `${Number(year) + years}`;
  goals.createGoal({ name: "Save for a van", period: `${far(-1)}-09/${far(2)}-08`, source: { type: "saved", list: moneyListItems()[0].id }, target: "9000" });
  const abroad = goals.createGoal({ name: "Move abroad", period: `${month}/${far(3)}-06`, source: { type: "steps" } }).id;
  const [passport] = [["Get the passport", ahead(-40)], ["Learn enough Spanish to order lunch", ahead(120)], ["Find a flat", ahead(400)], ["Sell the furniture", null]].map(([name, day]) => goals.addMilestone(abroad, { name: name!, byMonth: day?.slice(0, 7) ?? null }));
  goals.updateMilestone(passport.id, { done: true });
  goals.createGoal({ name: "Spanish on 100 days", period: far(1), source: { type: "habits", habitIds: [read] }, target: 100, yearGoalId: abroad });
  const over = goals.createGoal({ name: "Meditate on 28 days", period: month, source: { type: "habits", habitIds: [meditate] }, target: 28 });
  // Those of this year and month were added a while ago, so some are behind by now.
  getDb().update(goalTable).set({ createdAt: new Date(Date.now() - 60 * 86_400_000) }).run();
  getDb().update(goalTable).set({ period: lastMonth }).where(eq(goalTable.id, over.id)).run();
}

/** One book being read with a habit that asks about it, one beside it, some to read and some read. Then films, shows and games. */
/** The last two quarters reviewed in full, and this one's under way. */
async function seedQuarters() {
  const { quarterReview, saveQuarter } = await import("../src/server/services/quarter-reviews");
  const { addQuarters, quarterOf } = await import("../src/lib/reviews");
  const current = quarterOf(today);
  const said = [
    ["Reading stuck. Most evenings the phone stayed in the kitchen.", "Reading held up, even in the busy weeks.", "The gym, three times most weeks."],
    ["Too many trades after lunch, and most of them were boredom.\nThe essay started a week late again.", "I moved the same four tasks from week to week.", ""],
    ["If a task has no day, it doesn't happen.", "Two good trades a day beat six.", ""],
    ["Work on it every Tuesday and Thursday before class. What could stop it: saying yes to extra shifts.", "One hour each morning, before the phone. A busy month at college could stop it.", ""],
    ["Checking the charts on days I'm not trading.", "Opening Reddit in bed.", ""],
  ];
  [2, 1, 0].forEach((back, column) => {
    const quarter = addQuarters(current, -back);
    const { questions, goals } = quarterReview(quarter);
    const answers = questions.flatMap(({ id: questionId, perGoal }, row) => {
      const answer = said[row][column];
      if (!answer) return [];
      return perGoal ? goals.slice(0, 2).map((goal) => ({ questionId, goalId: goal.id, answer })) : [{ questionId, answer }];
    });
    saveQuarter({ quarter, answers, done: back > 0 });
  });
}

/** Four weeks and a month that were reviewed, a task that keeps being put off, and what the month's review draws. */
async function seedReviews(putOff: number) {
  const { saveReview, reviewsDue } = await import("../src/server/services/reviews");
  const { getDb } = await import("../src/db/client");
  const { reviews, taskMoves } = await import("../src/db/schema");
  const db = getDb();
  const due = reviewsDue();
  for (let back = 1; back <= 4; back++) saveReview({ week: addDays(due.week.from, -7 * back) });
  const month = addDays(`${due.month.month}-01`, -1).slice(0, 7);
  saveReview({ month, change: "Phone stays out of the bedroom, charger and all" });
  saveReview({ month: due.month.month, change: "Two trades a day at most, then the platform is closed" });
  // The latest month is there to go through again; the one before keeps its place in the list.
  db.update(reviews).set({ plan: [{ taskId: putOff, date: addDays(due.week.from, 1) }] }).where(eq(reviews.period, addDays(due.week.from, -7))).run();
  for (const daysAgo of [18, 12, 5]) db.insert(taskMoves).values({ taskId: putOff, fromDate: ago(daysAgo), toDate: ago(daysAgo - 4), at: dublinInstant(ago(daysAgo), "18:00") }).run();
}

/** One of each kind: soon and live, months away, every year, and one that is over. */
async function seedCountdowns() {
  const { getDb } = await import("../src/db/client");
  const { countdowns: table } = await import("../src/db/schema");
  const { createCountdown } = await import("../src/server/services/countdowns");
  createCountdown({ name: "Flight to Lisbon", date: ahead(4), time: "06:40", format: "live", onCockpit: true });
  createCountdown({ name: "Databases exam", date: ahead(23), onCockpit: true });
  createCountdown({ name: fits("Summer in the van, from Cork along the whole coast", "Summer in the van"), date: ahead(170), format: "months", onCockpit: true });
  createCountdown({ name: "New Year’s Day", date: `${today.slice(0, 4)}-01-01`, yearly: true });
  const { id } = createCountdown({ name: "Climbing competition", date: today });
  getDb().update(table).set({ date: ahead(-6) }).where(eq(table.id, id)).run();
}

/** One that needs him, one on its way today, one with a span of days, one by hand, one nobody can place, and some that have come. */
async function seedParcels() {
  const { getDb } = await import("../src/db/client");
  const { parcels, settings } = await import("../src/db/schema");
  const { createParcel, markArrived } = await import("../src/server/services/parcels");
  const db = getDb();
  const now = Date.now();
  const hoursAgo = (hours: number) => new Date(now - hours * 3_600_000);
  const event = (hours: number, text: string, place: string) => ({ at: hoursAgo(hours).toISOString(), text, place });
  type Values = Partial<typeof parcels.$inferInsert>;
  const add = (input: Parameters<typeof createParcel>[0], values: Values = {}) => {
    const { id } = createParcel(input);
    if (Object.keys(values).length > 0) db.update(parcels).set(values).where(eq(parcels.id, id)).run();
    return id;
  };
  const followed = (hours: number): Values => ({ tracking: "on", registeredAt: hoursAgo(90), checkedAt: hoursAgo(0.1), statusAt: hoursAgo(hours) });
  const way = [event(26, "Arrived at the Athlone hub", "Athlone, IE"), event(49, "Left the depot", "Rotterdam, NL"), event(70, "Collected from the sender", "Rotterdam, NL"), event(88, "Label made", "Eindhoven, NL")];
  add({ name: "Running shoes", number: "DEMO15505123456" }, { ...followed(3), courier: 100142, courierName: "DPD (IE)", courierUrl: "https://dpd.example.com/", status: "out", subStatus: "OutForDelivery_Other", events: [event(3, "Out for delivery with the driver", "Dublin, IE"), event(9, "Arrived at the local depot", "Dublin, IE"), ...way, event(110, "The courier knows about the parcel", "Eindhoven, NL")] });
  add({ name: fits("A climbing guide to the whole west coast, found for Aoife after a long search", "Climbing guide for Aoife"), number: "DEMOCE100200300IE" }, { ...followed(20), courier: 9051, courierName: "An Post", courierUrl: "https://anpost.example.com/", status: "collect", subStatus: "AvailableForPickup_Other", events: [event(20, "Ready to collect at the post office", "Rathmines, IE"), ...way] });
  add({ name: "Desk lamp", number: "DEMOLX123456789CN" }, { ...followed(26), courier: 190012, courierName: "YANWEN", status: "customs", subStatus: "InTransit_CustomsProcessing", expectedFrom: ahead(3), expectedTo: ahead(6), events: way });
  add({ name: "Phone case", number: "DEMO998877665" }, { tracking: "stopped", issue: "courier" });
  add({ name: "Coffee beans", date: ahead(1) });
  for (const [name, days] of [["Kettle", 2], ["Headphones", 6], ["Winter tyres", 15], ["Notebook", 21], ["Chalk bag", 40]] as const) {
    const id = add({ name });
    markArrived(id);
    db.update(parcels).set({ arrivedAt: hoursAgo(days * 24) }).where(eq(parcels.id, id)).run();
  }
  db.update(settings).set({ parcelsLeft: 194, backupAt: dublinInstant(today, "03:30"), backupCheckedAt: dublinInstant(today, "09:00") }).run();
}

/** Every shelf of Brain: a lesson for today, one from a trade, a draft, an idea Claude expanded, links kept and suggested, a long memory. */
async function seedBrain() {
  const { getDb } = await import("../src/db/client");
  const { brainItems } = await import("../src/db/schema");
  const db = getDb();
  const brain = await import("../src/server/services/brain");
  const { createIdeaCategory } = await import("../src/server/services/idea-categories");
  const { linkRecords, suggestLinks } = await import("../src/server/services/links");
  const { completeJob, enqueueJob, queueLesson } = await import("../src/server/services/ai-queue");
  const { searchPeople } = await import("../src/server/services/people");
  const { listTrades } = await import("../src/server/services/trading");
  const { listMedia } = await import("../src/server/services/media-items");
  // Added on earlier days, so one of the lessons is on Today.
  const add = (daysAgo: number, input: Parameters<typeof brain.addBrainItem>[0]) => {
    const { id } = brain.addBrainItem(input);
    db.update(brainItems).set({ createdAt: dublinInstant(ago(daysAgo), "12:00") }).where(eq(brainItems.id, id)).run();
    return { type: "brain" as const, id };
  };
  const [trade] = listTrades({ source: "futures" }).trades;
  const candle = add(15, { kind: "lesson", text: "Wait for the 5-min candle to close before entering.", note: "Three of my last five losses were entries two minutes early.", source: { type: "trade", id: trade.id } });
  add(9, { kind: "lesson", text: "If a task feels vague, write down the question it’s asking before anything else, because most of the time I’m not lazy, I just don’t know what done looks like yet." });
  add(4, { kind: "lesson", text: "Phone out of the bedroom, or no sleep" });
  const buses = add(6, { kind: "idea", text: "An app that says when to leave for the bus", note: "Live times are public. It only needs one stop and one number: minutes until I have to go." });
  const alerts = add(3, { kind: "idea", text: "Set an alert, not a click" });
  brain.updateBrainItem(add(20, { kind: "idea", text: "A tab for perfumes" }).id, { done: true });
  add(1, { kind: "idea", text: "Print the climbing photos for Aoife" });
  add(8, { kind: "idea", text: "A quiz night for the climbing club", categoryId: createIdeaCategory({ name: "Climbing", tone: "lagoon" }).id });
  brain.updateBrainItem(buses.id, { categoryId: createIdeaCategory({ name: "Apps", tone: "cobalt" }).id });
  add(12, { kind: "memory", text: "Mam likes white lilies", note: "Not roses." });
  add(30, { kind: "memory", text: "The night we walked home from Howth", note: "We missed the last train and walked the whole way along the coast. It rained from Sutton on.\n\nSeán sang most of it. We had chips in Raheny at three in the morning, and the sun was nearly up when we got to Fairview.\n\nI want to do it again some summer, on purpose this time, with better shoes and somebody who knows the words to more than two songs." });

  linkRecords(candle, alerts);
  linkRecords(buses, { type: "person", id: searchPeople(["Aoife"])[0].id });
  linkRecords(alerts, { type: "media", id: listMedia({ kind: "book" })[0].id });
  completeJob({ id: enqueueJob("expand_idea", buses.id).id, expansion: { steps: ["One page with one stop and one number", "Add a reminder when it’s time to go", "Let other stops be saved"], tasks: ["Find the live times feed", "Sketch the one page", "Pick the stop"] } });
  brain.decideTask(buses.id, 0, true);
  suggestLinks(buses, [{ ...alerts, reason: "Both are about being told instead of having to look" }], "claude");
  completeJob({ id: queueLesson({ type: "trade", id: trade.id }).id, lesson: { text: "One entry per level: if the first one fails, the level is gone.", note: "The second try was at the same price, with the same stop." } });
  enqueueJob("find_connections", candle.id);
}

/** People in every group: one with everything, one with only a name, a long one, and birthdays near and far. */
async function seedPeople() {
  const { addLine, addPerson, setGiven } = await import("../src/server/services/people");
  const birthday = (days: number, year?: number) => `${year ? `${year}-` : ""}${ahead(days).slice(5)}`;
  const { id } = addPerson({ name: "Aoife Byrne", group: "College", description: "Works at the print shop", birthday: birthday(2, 2005), facts: ["Teaches climbing on Tuesdays", "Allergic to nuts", "Drinks her coffee black"], notes: "Met in the databases lab in first year.\n\nHer brother Mark plays in a band called The Low Tide." });
  setGiven(addLine("gift", id, "A chalk bag").id, true);
  addLine("gift", id, "Tickets for the climbing film festival");
  addPerson({ name: "Daniel Murphy", group: "College", description: "From my databases group", facts: ["Trades gold", "Has a black dog called Pip"] });
  addPerson({ name: fits("Maximiliana Featherstonehaugh-Vandenberghe", "Orla Quinn"), group: "College", description: fits("Organises the hackathon every spring and knows everyone who has ever sponsored it", "Organises the hackathon every spring") });
  addPerson({ name: "Mam", group: "Family", birthday: birthday(20), facts: ["Loves gardening"] });
  addPerson({ name: "Seán", group: "Family", description: "My cousin in Cork", birthday: birthday(130, 1999) });
  addPerson({ name: "Maria", group: "Friends", description: "Runs marathons" });
  addPerson({ name: "pixelfox", group: "Minecraft server", description: "Builds the redstone farms", facts: ["Real name is Tom"] });
  addPerson({ name: "Sam" });
}

async function seedMedia(readHabit: number, ahead: (days: number) => string) {
  const { addMedia, setCover, updateMedia } = await import("../src/server/services/media-items");
  const { createCollection, updatePlace, updateCollection } = await import("../src/server/services/collections");
  const { coverLook } = await import("../src/server/media-covers");
  const { saveScene } = await import("../src/server/services/media-scenes");
  const { logReading } = await import("../src/server/services/reading");
  const { getDb } = await import("../src/db/client");
  const { habits, mediaItems } = await import("../src/db/schema");
  const { storeImage } = await import("../src/server/media");
  const { default: sharp } = await import("sharp");
  const cover = async (ground: string | string[], band: string) => {
    const sky = typeof ground === "string" ? [ground, ground] : ground;
    const stops = sky.map((colour, i) => `<stop offset="${i / (sky.length - 1)}" stop-color="${colour}"/>`).join("");
    const picture = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"><linearGradient id="sky" x2="0" y2="1">${stops}</linearGradient><rect width="400" height="600" fill="url(#sky)"/><rect x="40" y="90" width="320" height="26" fill="${band}"/><rect x="40" y="134" width="210" height="26" fill="${band}"/><circle cx="200" cy="380" r="90" fill="${band}" opacity="0.5"/></svg>`)).png().toBuffer();
    return { key: (await storeImage("cover", picture)).key, ...(await coverLook(picture)) };
  };

  const habitsBook = addMedia({ kind: "book", title: "Atomic Habits", creator: "James Clear", year: 2018, status: "in_progress" }).id;
  setCover(habitsBook, await cover("#f4ecd8", "#b45309"));
  getDb().update(habits).set({ mediaId: habitsBook, mediaSince: ago(9) }).where(eq(habits.id, readHabit)).run();
  const chapters: [daysAgo: number, position: string, summary: string][] = [
    [9, "Chapter 1", "Small changes hardly show at first. The ice cube only melts at zero degrees, but every degree before that counted too."],
    [7, "Chapter 2", "Start with who you want to be, not with what you want to get. Each time you do the habit it's a vote for that person."],
    [5, "Chapter 3", "Every habit goes cue, craving, response, reward. If one is missing it doesn't stick."],
    [3, "Chapter 4", "You stop noticing habits once they run by themselves. He writes down everything he does in a day and marks each one as good, bad or neutral.\n\nThe train drivers in Japan point at every signal and say it out loud. It looks silly and it cuts mistakes by a lot, because it forces them to see what they'd do without looking. I could do the same before I place an order: say the stop and the size out loud.\n\nThe point is that you can't change something you don't see happening, so the list comes before any plan."],
    [2, "Chapter 5", "Say when and where you'll do it. \"I'll read at 22:00 in bed\" beats \"I'll read more\"."],
  ];
  for (const [daysAgo, position, summary] of chapters) logReading({ bookId: habitsBook, habitId: readHabit, date: ago(daysAgo), position, summary });

  const second = addMedia({ kind: "book", title: "The Hitchhiker’s Guide to the Galaxy", creator: "Douglas Adams", year: 1979, status: "in_progress" }).id;
  logReading({ bookId: second, date: ago(12), summary: "The Earth is gone by page thirty, to make room for a bypass." });
  getDb().update(mediaItems).set({ startedOn: ago(9) }).where(eq(mediaItems.id, habitsBook)).run();

  for (const [title, author] of [
    ["Deep Work", "Cal Newport"],
    ["Zen and the Art of Motorcycle Maintenance: An Inquiry into Values", "Robert M. Pirsig"],
    ["Trading in the Zone", "Mark Douglas"],
    ["Dune", ""],
  ]) addMedia({ kind: "book", title, creator: author });
  const read: [title: string, author: string, rating: number | null, take: string, daysAgo: number][] = [
    ["The Psychology of Money", "Morgan Housel", 5, "Getting rich and staying rich are two different skills.", 20],
    ["Project Hail Mary", "Andy Weir", 4, "", 48],
    ["Why We Sleep", "Matthew Walker", null, "", 80],
  ];
  // One is read, and its habit still waits for the next: paused, so Today stays as it is.
  const { createHabit, pauseHabit } = await import("../src/server/services/habits");
  const busHabit = createHabit({ name: "Read on the bus" }).id;
  pauseHabit(busHabit, ahead(6));
  for (const [title, author, rating, take, daysAgo] of read) {
    const { id } = addMedia({ kind: "book", title, creator: author, rating, take });
    if (rating === 5) getDb().update(habits).set({ mediaId: id, mediaSince: ago(daysAgo + 14) }).where(eq(habits.id, busHabit)).run();
    updateMedia(id, { status: "done" });
    getDb().update(mediaItems).set({ startedOn: ago(daysAgo + 14), finishedOn: ago(daysAgo) }).where(eq(mediaItems.id, id)).run();
    if (rating === 5) setCover(id, await cover("#0f3d3e", "#e2dcc8"));
  }

  // Started before the books were last written about, so the book being read stays the big one.
  const others: { kind: "film" | "show" | "game"; title: string; creator?: string; year?: number; colours?: [string, string]; externalId?: string; startedAgo?: number; finishedAgo?: number; rating?: number; take?: string }[] = [
    { kind: "film", title: "Arrival", creator: "Denis Villeneuve", year: 2016, colours: ["#1f4a6b", "#c9d6df"], externalId: "wikipedia:43991244" },
    { kind: "film", title: "Everything Everywhere All at Once", creator: "Daniel Kwan and Daniel Scheinert", year: 2022 },
    { kind: "film", title: "The Grand Budapest Hotel", creator: "Wes Anderson", year: 2014, colours: ["#d98aa3", "#5b2333"] },
    { kind: "film", title: "Spirited Away", creator: "Hayao Miyazaki", year: 2001, colours: ["#7a1f2b", "#f2c14e"], externalId: "wikipedia:113414", finishedAgo: 6, rating: 5, take: "The train over the water, with nobody saying a word." },
    { kind: "film", title: "The Bear", finishedAgo: 30 },
    { kind: "show", title: "Severance", creator: "Apple TV", year: 2022, colours: ["#0d5c63", "#f7fff7"], externalId: "tvmaze:44933", startedAgo: 16 },
    { kind: "show", title: "Chernobyl", creator: "HBO", year: 2019, finishedAgo: 60, rating: 4 },
    { kind: "show", title: "Blue Eye Samurai", creator: "Netflix", year: 2023 },
    { kind: "game", title: "Hollow Knight", creator: "Team Cherry", year: 2017, colours: ["#14213d", "#e5e5e5"] },
    { kind: "game", title: "Portal 2", creator: "Valve", year: 2011, finishedAgo: 90, rating: 5, take: "Still funny the second time." },
  ];
  for (const { colours, startedAgo, finishedAgo, ...details } of others) {
    const { id } = addMedia(details);
    if (colours) setCover(id, await cover(...colours));
    if (startedAgo !== undefined) {
      updateMedia(id, { status: "in_progress" });
      getDb().update(mediaItems).set({ startedOn: ago(startedAgo) }).where(eq(mediaItems.id, id)).run();
    }
    if (finishedAgo !== undefined) {
      updateMedia(id, { status: "done" });
      getDb().update(mediaItems).set({ finishedOn: ago(finishedAgo) }).where(eq(mediaItems.id, id)).run();
    }
  }

  // A made-up saga with everything a collection can have: parts, both routes, an extra, a missing time and one that isn't out.
  const saga: { title: string; year: number; minutes?: number; colours?: [string | string[], string]; section: string; tag?: "optional" | "extra"; note?: string; seen?: number; kind?: "show"; out?: string }[] = [
    { title: "Tidewatch", year: 2011, minutes: 124, colours: ["#0f3b57", "#f2b134"], section: "The first tide", note: "Where the lighthouse crew meets.", seen: 40 },
    { title: "Tidewatch: Low Water", year: 2013, minutes: 118, colours: ["#1d6f6a", "#f4e9cd"], section: "The first tide", tag: "optional", seen: 33 },
    { title: "The Keeper’s Oath", year: 2014, minutes: 131, colours: ["#6b1e2e", "#e8c39e"], section: "The first tide", note: "Ends on the night everything else goes back to.", seen: 21 },
    { title: "Harbour Lights, season 1", year: 2016, minutes: 312, colours: ["#3b2a63", "#f59e6c"], section: "The long night", tag: "extra", kind: "show" },
    { title: "Tidewatch: Undertow", year: 2017, minutes: 142, colours: ["#b4481e", "#0e2433"], section: "The long night", note: "Watch it before anyone tells you who was in the boat." },
    { title: "Saltglass", year: 2019, section: "The long night", tag: "optional", colours: ["#d7dbe0", "#8a9099"] },
    { title: "The Ninth Wave", year: 2021, minutes: 163, colours: [["#9db4bd", "#6f8a95", "#31505c", "#101820"], "#e2f1f2"], section: "The long night", note: "The one it was all for." },
    { title: "Tidewatch: Landfall", year: Number(ahead(120).slice(0, 4)), out: ahead(120), section: "The long night", colours: ["#e2b714", "#5a2a0c"] },
  ];
  const places: { id: number; section: string; tag?: "optional" | "extra"; note?: string }[] = [];
  for (const { colours, section, tag, note, seen, kind = "film", out, ...details } of saga) {
    const { id } = addMedia({ kind, creator: "Made up", ...details, status: seen === undefined ? "backlog" : "done" });
    getDb().update(mediaItems).set({ releasedOn: out ?? null, ...(seen !== undefined && { finishedOn: ago(seen) }) }).where(eq(mediaItems.id, id)).run();
    if (colours) setCover(id, await cover(...colours));
    places.push({ id, section, tag, note });
  }
  const collection = createCollection({ name: "Tidewatch", style: "collection", line: "In the order the story happens", mediaIds: places.map(({ id }) => id) }).id;
  for (const { id, ...place } of places) updatePlace(collection, id, place);
  updateCollection(collection, { pinned: true });
  // One with a storm on its page: rain on the wind, spray off the waves.
  saveScene({
    id: getDb().select().from(mediaItems).where(eq(mediaItems.title, "The Ninth Wave")).get()!.id,
    keep: true,
    scene: {
      light: "top-right",
      haze: [{ tone: "light", strength: 0.16, x: 0.8, y: 0.1, w: 0.6, h: 0.24 }, { tone: "dark", strength: 0.25, x: 0.1, y: 0.42, w: 0.6, h: 0.2 }],
      backdrop: [
        { what: "a far wave", colour: "#2b4a56", strength: 0.5, points: [[0, 0.74], [0.18, 0.7], [0.36, 0.75], [0.56, 0.69], [0.78, 0.74], [1, 0.7], [1, 1], [0, 1]] },
        { what: "a near wave", colour: "#0b141b", strength: 0.6, points: [[0, 0.85], [0.22, 0.88], [0.45, 0.82], [0.7, 0.87], [1, 0.81], [1, 1], [0, 1]] },
      ],
      details: [
        { what: "rain", shape: "drop", colours: ["#dcecef", "#b9d2d8"], amount: 0.65, size: 0.6, lean: 104, spread: 4, move: "fall", speed: 1 },
        { what: "spray", shape: "bubble", colours: ["#e6f4f5", "#b7dbe0"], amount: 0.2, size: 0.4, where: "bottom", move: "rise", speed: 0.8 },
      ],
    },
  });

  // A theme, with one that's in the collection too.
  const byTitle = (title: string) => getDb().select().from(mediaItems).where(eq(mediaItems.title, title)).get()!.id;
  createCollection({ name: "Comfort", style: "theme", mediaIds: ["Spirited Away", "The Grand Budapest Hotel", "The Keeper’s Oath", "Portal 2"].map(byTitle) });

  // Two pages Claude designed, on titles of their own: a collection that is only dark, and a theme in both looks.
  const { saveDesign, saveTaste } = await import("../src/server/services/media-pages");
  const designOf = (name: string) => fs.readFileSync(`tests/fixtures/designs/${name}.html`, "utf8");
  const street: { title: string; year: number; minutes: number; colours: [string | string[], string]; section: string; tag?: "optional" | "extra"; note?: string; seen?: number; rating?: number }[] = [
    { title: "Redline Avenue", year: 2004, minutes: 102, colours: [["#ff5f7e", "#5a1238", "#1b0716"], "#ffd2dc"], section: "The harbour years", seen: 70, rating: 4 },
    { title: "Redline: Harbour Lights", year: 2007, minutes: 109, colours: [["#3fd6cf", "#0f5560", "#062026"], "#e7fffb"], section: "The harbour years", seen: 61, rating: 4.5 },
    { title: "Tollgate", year: 2009, minutes: 96, colours: [["#8f7bff", "#30226e", "#0f0a28"], "#e6e0ff"], section: "The harbour years", tag: "optional", seen: 52 },
    { title: "The Night Shift", year: 2012, minutes: 118, colours: [["#ffb648", "#7a3a10", "#221004"], "#fff0d6"], section: "The harbour years", tag: "extra" },
    { title: "Redline: Last Exit Before the Sea", year: 2015, minutes: 127, colours: [["#6fd3ff", "#1c4f86", "#081a30"], "#ffffff"], section: "Across the water", note: "Picks up the minute the ferry leaves." },
    { title: "Quarter Mile", year: 2018, minutes: 111, colours: [["#ff8a5c", "#7c2236", "#1f0a14"], "#ffe3d6"], section: "Across the water", tag: "optional" },
    { title: "Redline Zero", year: 2021, minutes: 134, colours: [["#e4f45a", "#4e6a1b", "#141d07"], "#1b2207"], section: "Across the water" },
  ];
  const redline: typeof places = [];
  for (const { colours, section, tag, note, seen, ...details } of street) {
    const { id } = addMedia({ kind: "film", creator: "Made up", ...details, status: seen === undefined ? "backlog" : "done" });
    if (seen !== undefined) getDb().update(mediaItems).set({ finishedOn: ago(seen) }).where(eq(mediaItems.id, id)).run();
    setCover(id, await cover(...colours));
    redline.push({ id, section, tag, note });
  }
  const neon = createCollection({ name: "Redline", style: "collection", line: "", mediaIds: redline.map(({ id }) => id) }).id;
  for (const { id, ...place } of redline) updatePlace(neon, id, place);
  const rainy = createCollection({ name: "Rainy days", style: "theme", mediaIds: ["Arrival", "Severance", "Chernobyl", "Hollow Knight", "Redline: Harbour Lights", "Tollgate"].map(byTitle) }).id;
  saveDesign({ collectionId: neon, standard: 1, html: designOf("redline").replace("--lo-poster: 150px", "--lo-poster: 104px"), line: "A wet street at night" });
  saveDesign({ collectionId: neon, standard: 1, edits: [{ old: "--lo-poster: 104px", new: "--lo-poster: 150px" }], line: "Bigger posters" });
  saveDesign({ collectionId: rainy, standard: 1, html: designOf("rainy-days"), line: "Rain on a window" });
  saveTaste({ add: ["Always make the posters bigger"] });

  // Six that Claude has drawn and he hasn't looked at yet. The public demo has no queue of its own.
  const { queueScenes } = await import("../src/server/services/media-scenes");
  const { completeJob, getJob, listQueue } = await import("../src/server/services/ai-queue");
  queueScenes();
  const batch = listQueue().groups.find(({ type }) => type === "draw_scenes")?.jobs[0];
  if (batch) {
    const kinds = [
      { light: "top-left", details: [{ what: "dust", shape: "dust", amount: 0.3, size: 0.4, move: "sway" }] },
      { light: "top", details: [{ what: "snow", shape: "snow", amount: 0.7, size: 0.7, lean: 80, spread: 20, move: "fall" }] },
      { light: "right", details: [{ what: "ash", shape: "flake", rim: true, amount: 0.9, size: 0.9, lean: -40, spread: 25, move: "blow" }] },
      { light: "bottom", details: [{ what: "embers", shape: "ember", amount: 0.4, size: 0.6, move: "rise" }] },
      { light: "top-right", details: [{ what: "petals", shape: "petal", rim: true, amount: 0.5, size: 0.6, lean: 40, spread: 90, move: "fall" }] },
      null,
    ];
    const scenes = getJob(batch.id).scenes!.titles.map(({ id, page }, i) => {
      // Dark things on a pale page and pale ones on a dark one, so all of them can be seen.
      const colours = page!.side === "dark" ? ["#e8eef0", "#b9c6cc"] : ["#4a4238", "#6b6152"];
      const kind = kinds[i % kinds.length];
      return { id, scene: kind && { ...kind, details: kind.details.map((detail) => ({ ...detail, colours })) } };
    });
    completeJob({ id: batch.id, scenes });
  }

  // Two that share a name, so he's asked which it is. Everything else counts as looked up, or it would be on the first start.
  const unsure = addMedia({ kind: "film", title: "Echo", year: 2019 }).id;
  getDb().update(mediaItems).set({ detailsState: "done" }).run();
  getDb().update(mediaItems).set({ detailsState: "unsure" }).where(eq(mediaItems.id, unsure)).run();
}

/** Made-up perfumes by made-up houses: a pale one, a dark one, a red one and one nobody knows, on all four shelves. */
async function seedPerfumes() {
  const { addPerfume, sayNote } = await import("../src/server/services/perfumes");
  const { adviseWear, wearAnswers, wearJob } = await import("../src/server/services/perfume-wear");
  const { cancelJob } = await import("../src/server/services/ai-queue");
  const { queueIfNeeded, describePerfume, perfumeDescription } = await import("../src/server/services/perfume-describe");
  type Seeded = Parameters<typeof addPerfume>[0] & { look?: object; shape?: string; likes?: Record<string, 1 | -1> };
  const own: Seeded[] = [
    { name: "Harbour", house: "Tide & Co", strength: "Eau de parfum", year: 2018, shelf: "own", rating: 4.5, take: "The one people ask about.", top: ["Bergamot"], heart: ["Sichuan Pepper", "Lavender", "Star Anise", "Nutmeg"], base: ["Ambroxan", "Vanilla"], feel: ["Lasts well", "Got compliments"], wear: ["Autumn", "Evening"], likes: { Ambroxan: 1, Vanilla: 1 }, shape: "column", look: { glass: ["#0c1c3f", "#8a5a58"], see: 0.1, liquid: "#26345c", cap: ["#070d1f", "#3a4c7c"], label: { fill: null, ink: "#dfe6f5" } } },
    { name: "Souk", house: "Dune Works", strength: "Eau de parfum", year: 2022, shelf: "own", rating: 4, take: "Christmas in a bottle.", top: ["Cinnamon", "Nutmeg", "Bergamot"], heart: ["Date", "Praline", "Tuberose"], base: ["Vanilla", "Tonka Bean", "Amberwood", "Myrrh", "Benzoin"], feel: ["Lasts well"], wear: ["Winter", "Evening", "Christmas"], likes: { Cinnamon: 1 }, shape: "cut", look: { glass: ["#f3e3cf", "#e2b27a"], see: 0.8, liquid: "#c9671b", cap: ["#cfa877", "#fff2de"], label: { fill: "#c9973f", ink: "#4a2a0c" } } },
    { name: "Cedar Room", house: "Example House", strength: "Eau de parfum", year: 2007, shelf: "tried", rating: 4.5, take: "Quiet, dark and expensive.", top: ["Cardamom", "Pink Pepper"], heart: ["Oud", "Vetiver"], base: ["Amber", "Rosewood", "Patchouli", "Tonka Bean", "Vanilla"], likes: { Oud: 1 }, shape: "stopper", look: { glass: ["#2f2a26", "#4a4038"], see: 0.15, liquid: "#3b2d23", cap: ["#2a2521", "#6d6258"], label: { fill: "#26221f", ink: "#cfc6bb" } } },
    { name: "Red Orchard", house: "Example House", strength: "Eau de parfum", year: 2018, shelf: "tried", rating: 2.5, take: "Lovely for ten minutes, then syrup.", top: ["Black Cherry", "Almond", "Cherry Liqueur"], heart: ["Sour Cherry", "Plum", "Rose", "Jasmine"], base: ["Vanilla", "Tonka Bean", "Cinnamon", "Clove", "Cedar", "Patchouli"], feel: ["Too sweet"], wear: ["Winter"], likes: { "Cherry Liqueur": -1, Almond: -1 }, shape: "stopper", look: { glass: ["#f3c9cd", "#f7d9dc"], see: 0.95, liquid: "#6d0713", cap: ["#e8a3aa", "#fbe3e5"], label: { fill: "#fdf1f2", ink: "#5a0a14" } } },
    { name: "Crystal Avenue Number Nine", house: "Maison Example", strength: "Extrait de parfum", year: 2017, shelf: "tried", rating: 2, take: "Burnt sugar. Everyone wears it.", top: ["Saffron", "Almond"], heart: ["Jasmine", "Cedar"], base: ["Ambergris", "Woody Notes", "Musk", "Ambroxan"], feel: ["Too sweet", "Too strong"], likes: { Saffron: -1 }, shape: "facet", look: { glass: ["#a80f16", "#c81f22"], see: 0.35, liquid: "#8e0a10", cap: ["#bf9c56", "#f6e6b4"], label: { fill: "#e9cf8d", ink: "#5b2c12" } } },
    { name: "Salt Chapel", house: "Tide & Co", strength: "Eau de parfum", year: 2015, shelf: "owned", rating: 5, buyAgain: true, take: "Sea and church incense. My favourite.", top: ["Sea Water", "Bergamot"], heart: ["Rosemary", "Sage", "Geranium"], base: ["Incense", "Patchouli"], feel: ["Lasts well", "Got compliments"], wear: ["Summer", "Day"], likes: { "Sea Water": 1, Incense: 1 }, shape: "slab", look: { glass: ["#0f1013", "#1d1f25"], see: 0.04, liquid: "#15171c", cap: ["#08090b", "#454a55"], label: { fill: null, ink: "#eceef2" } } },
    { name: "Mint Riot", house: "Dune Works", strength: "Parfum", year: 2021, shelf: "owned", rating: 3, buyAgain: false, take: "Loud. Fine for a night out.", top: ["Mint", "Lemon", "Pepper"], heart: ["Apple", "Geranium", "Lavender", "Sage"], base: ["Amber", "Tonka Bean", "Vanilla", "Patchouli"], feel: ["Too strong"], wear: ["Evening"], likes: { Mint: -1 }, shape: "relief", look: { glass: ["#0d6f82", "#0a3f55"], see: 0.35, liquid: "#0c5a70", cap: ["#0a2c3a", "#3d8ea0"], label: { fill: null, ink: "#dcb867" } } },
    { name: "Orchard Smoke", house: "Maison Example", strength: "Eau de parfum", year: 2010, shelf: "try", top: ["Pink Pepper", "Blackcurrant", "Bergamot", "Apple"], heart: ["Pineapple", "Patchouli", "Jasmine"], base: ["Birch", "Oakmoss", "Musk", "Ambroxan"], shape: "shoulder", look: { glass: ["#eef0f2", "#15161a"], cut: 0.42, see: 0.1, liquid: "#d9d6c4", cap: ["#0e0f12", "#6b7079"], label: { fill: "#eef0f2", ink: "#1b1d22" } } },
    { name: "White Linen Day", house: "Example House", strength: "Eau de toilette", year: 2024, shelf: "try", top: ["Lemon", "Neroli"], heart: ["Lily of the Valley", "Jasmine"], base: ["Musk"] },
    { name: "Oud oil, no label", shelf: "tried", rating: 3 },
  ];
  // A real shop with made-up perfumes doesn't belong in the public demo, only in the UI checks.
  const versions: Seeded[] = process.env.DEMO_MODE === "1" ? [] : [
    { name: "Harbour", house: "The Essence Vault", strength: "Parfum", intense: true, number: "197", shelf: "own", rating: 4, take: "Closer to the real one, and it lasts.", top: ["Bergamot", "Star Anise", "Pepper"], heart: ["Nutmeg", "Lavender"], base: ["Ambroxan", "Vanilla", "Woody Notes"], feel: ["Lasts well"], wear: ["Autumn", "Evening"], likes: { Ambroxan: 1 } },
    { name: "Harbour", house: "The Essence Vault", strength: "Eau de parfum", number: "197", shelf: "tried", rating: 3.5, take: "Close at first, sharper after an hour.", top: ["Bergamot", "Elemi"], heart: ["Pepper", "Lavender", "Geranium"], base: ["Patchouli", "Vetiver", "Vanilla", "Cedar"], feel: ["Faded fast"], wear: ["Spring", "Day"] },
    { name: "Red Orchard", house: "The Essence Vault", strength: "Eau de parfum", number: "444", shelf: "try", top: ["Black Cherry", "Almond"], heart: ["Sour Cherry", "Plum"], base: ["Vanilla", "Sandalwood"] },
  ];
  const describe = (id: number, description: object) => describePerfume(id, perfumeDescription.parse(description));
  const ids = new Map<string, number>();
  for (const { look, shape, likes = {}, ...given } of [...own, ...versions]) {
    const { id, title } = addPerfume(given);
    ids.set(title, id);
    if (look) describe(id, { shape, look });
    for (const [note, said] of Object.entries(likes)) sayNote(id, note, said);
    queueIfNeeded(id);
  }
  // One that Claude would change, and one whose bottle can't be drawn yet.
  describe(ids.get("Cedar Room")!, { shape: "slab", look: { glass: ["#3a2f28", "#5a4a3e"], see: 0.2, liquid: "#4a3324", cap: ["#1c1815", "#5c5148"], label: { fill: "#e9e2d6", ink: "#2a2018" } }, facts: { year: 2008, perfumer: "A. Perfumer" }, sources: { year: "example.com", perfumer: "example.com" } });
  describe(ids.get("Crystal Avenue Number Nine")!, { shape: "facet", missingShape: { name: "star-shaped", description: "A five-pointed star standing on two of its points." } });
  // When to wear them, with ideas of Claude's and one tick it isn't sure about.
  const said: Record<string, { advice: string; when: string[]; question?: { tick: string; text: string } }> = {
    Harbour: { advice: "Your safe choice when you’re going out and it’s cool. Two sprays, three if you’ll be outside. Take Souk instead when it’s freezing.", when: ["Date", "Late night", "Winter"] },
    Souk: { advice: "For the coldest nights and Christmas dinners. One spray: it fills a room. Too sweet for a lecture hall.", when: ["Special occasion"] },
    "Harbour Intense, No. 197": { advice: "The same smell as Harbour, so keep it for days you don’t want to use up the real one.", when: ["Uni", "Everyday"], question: { tick: "Autumn", text: "You wear Harbour in autumn already. Is this one for the days in between, or would spring suit it better?" } },
  };
  const usual = { advice: "Light and easy, for warm days and lectures. It would fill the gap you have for the daytime.", when: ["Everyday", "Uni", "Summer", "Day"] };
  adviseWear(wearAnswers.parse(wearJob().perfumes.filter(({ hasNotes }) => hasNotes).map(({ id, title }) => ({ id, ...(said[title] ?? usual) }))));
  cancelJob("wear_perfumes", 1);
}

/** A picture in a task's notes. */
async function seedTaskImage(taskId: number) {
  const { storeImage } = await import("../src/server/media");
  const { addTaskImage } = await import("../src/server/services/task-images");
  const card = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="#e8eef0"/><rect x="120" y="140" width="960" height="520" rx="36" fill="#ffffff"/><rect x="190" y="230" width="420" height="44" rx="10" fill="#2f5d62"/><rect x="190" y="320" width="620" height="28" rx="8" fill="#a9bcc0"/><rect x="190" y="376" width="540" height="28" rx="8" fill="#a9bcc0"/><circle cx="930" cy="300" r="74" fill="#7fb0a8"/></svg>`,
  );
  addTaskImage(taskId, await storeImage("task", card));
}

/** The playlist he learns from, a few videos in. */
async function seedLearning() {
  const { addMoment, finishVideo, setPlaylist, startFrom } = await import("../src/server/services/learning");
  const titles = ["Start here", "Sessions and the clock", "Market structure", "Breaks of structure", "Equal highs and lows", "What liquidity means", "Liquidity sweeps in practice", "Fair value gaps", "Inversions", "Confirming on a lower timeframe", "Where the stop goes", "Risk on a small account"];
  const { videos } = setPlaylist({ link: "PLexample-playlist", title: "Trading from the start", videos: titles.map((title, i) => ({ video: `example-${String(i + 1).padStart(3, "0")}`, title })) });
  startFrom(videos[4].id);
  finishVideo({ id: videos[4].id, note: "Two touches make a level, three make a target." });
  addMoment({ id: videos[6].id, at: "2:10", text: "Marks yesterday’s high and low before anything else" });
  addMoment({ id: videos[6].id, at: "7:45", text: "The sweep needs a close back inside. A wick alone isn’t one" });
  addMoment({ id: videos[6].id, at: "12:30", text: "Stop goes past the wick, never at it" });
  finishVideo({ id: videos[5].id, note: "Stops sit above equal highs, so price often goes there first.", rule: "Wait for the sweep" });
}

/** What has to be there before a breakout is taken, and which of it was there on each of its trades. */
async function seedPlaybook(trading: typeof import("../src/server/services/trading"), latest: number, example: import("../src/server/services/trading-shared").NewImage) {
  const { addSetupExample, updateSetup } = await import("../src/server/services/setups");
  const { id, name } = trading.tradingLists().setups.find((setup) => setup.name === "Opening range break")!;
  const conditions = ["The first 15 minutes have closed", "Price closes outside the range", "Room to the next level is twice the stop", "No news within half an hour"];
  updateSetup({ id, idea: "The first range shows who is in charge. A close outside it traps the other side, and their stops carry the move.", conditions: conditions.map((text) => ({ text })) });
  addSetupExample(id, example);
  for (const [i, trade] of trading.listTrades({ setup: name, kind: "live", limit: 6 }).trades.entries()) {
    trading.updateTrade({ id: trade.id, conditions: trade.id === latest || trade.outcome === "win" ? conditions : conditions.filter((_, at) => at !== i % 4 && at !== 1) });
    // The winners kept every rule there is. The others still have some to mark.
    if (trade.outcome === "win") trading.updateTrade({ id: trade.id, rules: trading.tradingLists(false, "futures_forex").rules.filter((rule) => !rule.auto).map((rule) => ({ rule: rule.name, result: "followed" as const })) });
  }
}

/** Made-up candles for the forex backtest: a slow climb from before its entry to its exit. */
async function seedCandles(tradeId: number) {
  const { getDb } = await import("../src/db/client");
  const { tradeCandles } = await import("../src/db/schema");
  const { getTrade } = await import("../src/server/services/trading");
  const { candleSpan, spanKey } = await import("../src/lib/candles");
  const trade = getTrade(tradeId);
  const [entryAt, exitAt] = [Date.parse(trade.entryAt!), Date.parse(trade.exitAt!)];
  const span = candleSpan({ instrument: trade.instrument!, entryAt, exitAt })!;
  const [entry, exit] = [Number(trade.entryPrice), Number(trade.exitPrice)];
  const price = (at: number) => entry + (exit - entry) * Math.min(1.1, Math.max(-0.25, (at - entryAt) / (exitAt - entryAt))) + 0.0005 * Math.sin(at / 1_300_000) + 0.0003 * Math.sin(at / 400_000);
  const round = (value: number) => Number(value.toFixed(5));
  const candles = Array.from({ length: (span.to - span.from) / (span.minutes * 60_000) }, (_, i): [number, number, number, number, number] => {
    const at = span.from + i * span.minutes * 60_000;
    const [open, close] = [price(at), price(at + span.minutes * 60_000)];
    return [at, round(open), round(Math.max(open, close) + 0.00018), round(Math.min(open, close) - 0.00022), round(close)];
  });
  getDb().insert(tradeCandles).values({ tradeId, key: spanKey(span), candles, tries: 1, triedAt: new Date(), fetchedAt: new Date() }).run();
}

/** Two weeks of trades with a session, tags, a rule, a comment, a screenshot, reviews and an import; plans, a day without trades and a trade that needs details. */
async function seedTrading(ago: (days: number) => string, anHourAgo: Date) {
  const trading = await import("../src/server/services/trading");
  const { createPlan, setPlanCoach } = await import("../src/server/services/trade-plans");
  const { saveTradingDay } = await import("../src/server/services/trading-days");
  const { getDb } = await import("../src/db/client");
  const { trades, tradingRules } = await import("../src/db/schema");
  const { storeImage } = await import("../src/server/media");
  const { commitImport } = await import("../src/server/services/trade-import");
  const { completeJob, requireOpenJob } = await import("../src/server/services/ai-queue");
  const finishReview = (type: "review_trade" | "review_day", targetId: number, coach: { wentWrong: string; didWell: string; nextTime: string; headline?: string }) => completeJob({ id: requireOpenJob(type, targetId).id, ...coach });
  const account = trading.addListItem({ kind: "account", name: "Combine 50K", source: "futures", currency: "USD" });
  // As if the rules had been there before the first trade.
  getDb().update(tradingRules).set({ createdAt: new Date(Date.now() - 60 * 86_400_000) }).run();
  const forex = trading.addListItem({ kind: "account", name: "MT5 demo", source: "forex", currency: "EUR" });
  for (const name of ["MES", "MNQ", "MGC"]) trading.addListItem({ kind: "instrument", name, source: "futures" });
  for (const name of ["EURUSD", "GBPJPY", "XAUUSD"]) trading.addListItem({ kind: "instrument", name, source: "forex" });
  trading.addListItem({ kind: "rule", name: "Wait for the 5-minute close", side: "futures_forex", description: "No entries while the candle is still forming." });
  trading.addListItem({ kind: "rule", name: "Stop never moves away from the entry", side: "futures_forex" });
  const setups = ["Opening range break", "Pullback to VWAP"];
  for (let i = 0; i < 14; i++) {
    const day = ago(i + 1);
    const long = i % 3 !== 0;
    const won = i % 5 !== 1 && i % 5 !== 3;
    const move = won ? 8 + (i % 4) * 2 : -5;
    if (i % 2 === 0) trading.startSession({ date: day, mood: 2 + (i % 4), plan: "Only the opening range.", maxTrades: 3 });
    trading.createTrade({
      instrument: "MES",
      direction: long ? "long" : "short",
      accountId: account.id,
      entryAt: `${day} 14:${35 + i}`,
      exitAt: `${day} 15:${10 + i}`,
      entryPrice: "6012.25",
      exitPrice: String(6012.25 + (long ? move : -move)),
      stopPrice: String(6012.25 + (long ? -5 : 5)),
      size: 2,
      pnl: String(move * 10),
      fees: "2.48",
      setup: setups[i % 2],
      tags: won ? ["Followed plan"] : ["Early entry"],
      emotions: [won ? "Calm" : "Anxious"],
      rules: [{ rule: "Wait for the 5-minute close", result: won ? "followed" : "broken" }],
    });
  }
  const latest = trading.createTrade({
    source: "forex",
    instrument: "EURUSD",
    direction: "short",
    accountId: forex.id,
    entryAt: anHourAgo.toISOString(),
    entryPrice: "1.08450",
    stopPrice: "1.08650",
    size: "0.50",
    setup: setups[0],
    comment: "Entered on the retest. Spread was wide.",
  });
  // Two short ones before it, of 9 and 13 minutes, the first held through news. That makes one more than the plan allowed.
  const early = (minutes: number) => new Date(anHourAgo.getTime() - minutes * 60_000);
  if (dayFor(early(80), 4) === today) {
    const { saveNews } = await import("../src/server/services/news");
    const { fakeNews } = await import("../tests/fake-news");
    const out = new Date(Math.floor(early(66).getTime() / 300_000) * 300_000);
    saveNews([...news(fakeNews), { title: "Consumer Sentiment", country: "USD", date: out.toISOString(), impact: "Medium", forecast: "71.8", previous: "70.4" }]);
    const quick = { instrument: "MES", direction: "long" as const, size: 1, fees: "1.24", rules: [{ rule: "Wait for the 5-minute close", result: "followed" as const }] };
    const first = trading.createTrade({ ...quick, entryAt: early(70).toISOString(), exitAt: early(61).toISOString(), entryPrice: "6020.00", exitPrice: "6028.50", stopPrice: "6015.00", pnl: "42.50", setup: setups[0] });
    const second = trading.createTrade({ ...quick, direction: "short", entryAt: early(40).toISOString(), exitAt: early(27).toISOString(), entryPrice: "6031.00", exitPrice: "6034.00", stopPrice: "6036.00", pnl: "-15" });
    finishReview("review_trade", first.id, { wentWrong: "You held through Consumer Sentiment.", didWell: "Waited for the pullback, and the stop never moved.", nextTime: "Be flat five minutes before news.", headline: "Good entry, but held through news" });
    finishReview("review_trade", second.id, { wentWrong: "It went against the bias you wrote down an hour before.", didWell: "You closed it before the stop.", nextTime: "Only take what fits the bias." });
  }
  trading.startSession({ plan: "First pullback after the open, nothing before news.", bias: "long", mood: 4, maxTrades: 2 });
  // Practice: one paper trade, and a backtest on last year's chart with its P&L worked out from the pips.
  trading.createTrade({
    kind: "paper",
    instrument: "MNQ",
    direction: "long",
    entryAt: `${ago(2)} 15:05`,
    exitAt: `${ago(2)} 15:30`,
    entryPrice: "21480.25",
    exitPrice: "21502.75",
    stopPrice: "21470.25",
    size: 1,
    pnl: "45",
    setup: setups[1],
  });
  const backtest = trading.createTrade({
    kind: "backtest",
    source: "forex",
    instrument: "GBPUSD",
    direction: "long",
    entryAt: `${ago(400)} 09:15`,
    exitAt: `${ago(400)} 11:40`,
    entryPrice: "1.26480",
    exitPrice: "1.26905",
    stopPrice: "1.26310",
    targetPrice: "1.26990",
    size: "0.50",
    setup: setups[1],
    comment: "London open, second touch of the level.",
  });
  const reviewed = trading.listTrades().trades.find((trade) => trade.instrument === "MES" && trade.day < today)!;
  trading.updateTrade({ id: reviewed.id, comment: "Took it at the break, held to the target.", lesson: "Waiting for the close paid." });
  trading.setCoach(reviewed.id, {
    wentWrong: "No target was written down, so the exit was decided on the move.",
    didWell: "You waited for the break and put the stop behind the range.",
    nextTime: "Write the target before you enter.",
  });
  // Also reviewed before the coach had its three parts.
  getDb()
    .update(trades)
    .set({ claudeNotes: "The entry followed the plan and the stop sat behind the range.", claudeFlags: ["No target recorded"], claudeReviewedAt: anHourAgo })
    .where(eq(trades.id, reviewed.id))
    .run();
  const chart = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="#10151c"/><polyline points="${Array.from({ length: 40 }, (_, i) => `${i * 41},${620 - i * 9 + Math.sin(i) * 60}`).join(" ")}" fill="none" stroke="#6fb3ff" stroke-width="6"/></svg>`,
  );
  for (const tradeId of [reviewed.id, latest.id, backtest.id]) trading.addScreenshot(tradeId, await storeImage("trade", chart));
  trading.setScreenshotNote({ id: trading.getTrade(backtest.id).screenshots[0].id, note: "Entry on the close back above the level." });
  trading.setScreenshotDrawing({
    id: trading.getTrade(backtest.id).screenshots[0].id,
    drawing: [
      { tool: "box", colour: "yellow", points: [[0.32, 0.42], [0.55, 0.62]] },
      { tool: "arrow", colour: "green", points: [[0.5, 0.75], [0.66, 0.42]] },
    ],
  });
  await seedPlaybook(trading, reviewed.id, await storeImage("trade", chart));
  await seedCandles(backtest.id);
  const { takeMt5Trades, setMt5Account, listMt5Accounts } = await import("../src/server/services/mt5");
  takeMt5Trades({ account: { login: "50001234", server: "Broker-Live", currency: "EUR", mode: "real" }, offsetMinutes: 120, trades: [] });
  setMt5Account(listMt5Accounts()[0].id, forex.id);

  // Plans: one for today, one from two days ago still to be answered, and one that never filled on a day without trades.
  createPlan({ instrument: "MES", direction: "short", entryPrice: "6040", stopPrice: "6046", targetPrice: "6022", size: 1, setup: setups[1], status: "order_placed", belief: "Third test of yesterday's high." });
  // The reviewed trade came from a plan with its own chart and comment.
  createPlan(
    {
      day: reviewed.day,
      instrument: "MES",
      direction: reviewed.direction,
      entryPrice: "6012",
      stopPrice: "6017",
      size: 2,
      setup: setups[0],
      belief: "Tight range all morning, and sellers defended the high twice.",
      cancelIf: "A close back inside the range.",
      comment: "Only if it breaks before 15:00.",
      tradeId: reviewed.id,
    },
    [await storeImage("trade", chart)],
  );
  createPlan({ day: ago(2), instrument: "MNQ", direction: "long", entryPrice: "21400", status: "order_placed" });
  const missed = createPlan(
    {
      day: ago(16),
      instrument: "MES",
      direction: "long",
      entryPrice: "5998.50",
      stopPrice: "5993.50",
      targetPrice: "6010",
      size: 2,
      setup: setups[1],
      belief: "The 6000 level held twice in the morning.",
      cancelIf: "A 5-minute close under 5995.",
      status: "not_filled",
      reason: "Price never got there",
      priceAfter: "hit_target",
      comment: "Turned a point above my limit.",
    },
    [await storeImage("trade", chart)],
  );
  setPlanCoach(missed.id, { wentWrong: "Nothing: the level made sense and price didn't reach it.", didWell: "You left the order where the plan had it.", nextTime: "Decide beforehand how long the order stays in." });
  trading.startSession({ date: ago(16), plan: "Buy the 6000 retest, nothing else.", mood: 4, maxTrades: 2 }, [await storeImage("trade", chart)]);
  saveTradingDay({ date: ago(16), comment: "Quiet day. I didn't chase it.", noTradesReason: "order_not_filled" }, [await storeImage("trade", chart)]);
  // Only a screenshot so far.
  trading.createTrade({ day: ago(1), instrument: "MGC" }, [await storeImage("trade", chart)]);

  const day = (date: string) => date.split("-").reverse().slice(0, 2).reverse().join("/") + `/${date.slice(0, 4)}`;
  commitImport({
    filename: "Performance.csv",
    accountId: account.id,
    csv: [
      "symbol,qty,buyPrice,sellPrice,pnl,boughtTimestamp,soldTimestamp",
      `MNQH7,1,21480.25,21502.75,$45.00,${day(ago(20))} 14:31:05,${day(ago(20))} 14:40:10`,
      `MNQH7,,21480.25,21502.75,$45.00,${day(ago(20))} 15:31:05,${day(ago(20))} 15:40:10`,
    ].join("\n"),
  });

  // The futures account is an evaluation, some way to its target.
  const { savePropRules } = await import("../src/server/services/prop-firms");
  savePropRules(account.id, {
    firm: "Example Funding",
    stage: "evaluation",
    size: "50000",
    target: "1500",
    dailyLoss: "1000",
    drawdown: "2000",
    drawdownKind: "end_of_day",
    floorStops: "50000",
    consistencyPercent: 40,
    payoutDates: [ago(-20), ago(-50)],
    startedOn: ago(14),
    dayStartsAt: "23:00",
  });

  // A practice account: two attempts that failed, and one that is running.
  const { practiceRules } = await import("../src/lib/practice-rules");
  const practice = await import("../src/server/services/practice");
  const firm = practiceRules.parse({
    name: "Practice 50K",
    firm: "Example Funding",
    source: { link: null, date: ago(30) },
    market: "futures",
    currency: "USD",
    size: 50_000,
    day: { startsAt: "18:00", timeZone: "America/New_York" },
    fees: { evaluation: 150, reset: 90, activation: 130 },
    stages: [
      {
        kind: "evaluation",
        target: { money: 3000 },
        maxLoss: { limit: { money: 2000 }, floor: "end_of_day", measures: "open", stopsAtProfit: 100, onBreak: "end" },
        dailyLoss: { limit: { money: 1000 }, measures: "open", onBreak: "pause" },
        bestDay: { percent: 50, blocks: ["pass"] },
        days: { trading: 5 },
        size: { most: 5, onBreak: "warn" },
        time: { flatBy: { time: "16:10", timeZone: "America/New_York" }, onBreak: "end" },
      },
      {
        kind: "funded",
        maxLoss: { limit: { money: 2000 }, floor: "end_of_day", measures: "open", stopsAtProfit: 100, afterPayoutProfit: 100, onBreak: "end" },
        payout: { winning: { count: 5, profit: 150 }, share: 50, most: [2000, 2500], split: 90 },
      },
    ],
    reminders: ["No copying trades between accounts.", "One account at a time."],
  });
  /** A time on the nth weekday before today. */
  const session = (n: number, time: string) => {
    let day = today;
    for (let left = n; left > 0; ) {
      day = addDays(day, -1);
      if (weekdayBit(day) & 0b0011111) left--;
    }
    return dublinInstant(day, time);
  };
  const { id: practiceId } = practice.setupPractice({ rules: firm, from: session(21, "13:00") });
  /** Paper trades in it: how many sessions ago, the result in points, and the worst and best on the way. */
  const paper = (n: number, points: number, worst: number, best: number, size = 5) =>
    trading.createTrade({
      kind: "paper",
      accountId: practiceId,
      instrument: "MES",
      direction: "long",
      entryAt: session(n, "15:02").toISOString(),
      exitAt: session(n, "15:26").toISOString(),
      entryPrice: "6000",
      exitPrice: String(6000 + points),
      stopPrice: "5985",
      worstPrice: String(6000 + worst),
      bestPrice: String(6000 + best),
      size,
      pnl: String(points * size * 5),
      fees: "6",
      setup: setups[0],
    });
  paper(20, 30, -5, 34);
  paper(19, -38, -39, 4);
  paper(18, -39, -39, 2);
  paper(17, -39, -39, 6);
  practice.startPractice({ id: practiceId, what: "attempt", from: session(16, "13:00") });
  paper(15, -39, -39, 0);
  paper(14, -39, -39, 3);
  paper(13, -12, -14, 8);
  practice.startPractice({ id: practiceId, what: "attempt", from: session(9, "13:00") });
  paper(8, 34, -6, 36);
  paper(7, -15, -15, 9);
  paper(6, 41, -3, 44);
  paper(5, 22, -9, 25);
  // One without its worst price, and one that was too big.
  trading.updateTrade({ id: paper(4, -14, -15, 5).id, worstPrice: null });
  paper(3, 8, -4, 12, 6);

  // Today is wrapped up and reviewed. Last, because anything new on the day queues its review again.
  const { wrapUp } = saveTradingDay({ comment: "One trade, taken on the retest. No rush today." });
  finishReview("review_day", wrapUp!.id, { wentWrong: "You entered while the spread was still wide.", didWell: "Every trade had its stop from the start.", nextTime: "Check the spread before you place the order.", headline: "Three planned trades, one of them too many" });
}

main().catch((err: Error) => {
  console.error(err.message);
  process.exit(1);
});
