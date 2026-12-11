// Fills a throwaway database with realistic demo data for screenshots and visual checks.
// Usage: npm run seed:demo   (DATABASE_PATH defaults to ./data/demo.db)
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { addDays, dayFor } from "../src/lib/day";

const DEMO_PASSWORD = "demo-password";
const SESSION_DAYS = 30;
const HISTORY_DAYS = 90;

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
const MON_WED_FRI = 0b0010101;

// Deterministic gaps so screenshots are stable between runs.
const gap = (daysAgo: number, every: number) => daysAgo % every === 0;

async function main() {
  // Imported after DATABASE_PATH is set; the client reads it when first used.
  const { getDb } = await import("../src/db/client");
  const { habitLogs, habits, lists, passkeys, pushSubscriptions, sessions, settings, tasks, users } =
    await import("../src/db/schema");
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
    .values({ userId: user.id, calendarToken: randomBytes(32).toString("base64url") })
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
    { name: "Drink water", emoji: "💧", type: "count" as const, target: 8, unit: "glasses" },
    { name: "Read", emoji: "📚" },
    { name: "Gym", emoji: "🏋️", schedule: "weekdays" as const, weekdays: MON_WED_FRI, reminderTime: "07:30" },
    { name: "Meditate", emoji: "🧘" },
    { name: "Stretch for ten minutes every morning before breakfast, even at weekends", emoji: "🤸" },
    { name: "Learn Spanish", emoji: "🇪🇸", archivedAt: new Date(Date.now() - 20 * 86_400_000) },
  ].map((h, sortOrder) => db.insert(habits).values({ ...h, sortOrder }).returning().get());
  const [water, read, gym, meditate, stretch] = habitRows;

  // 14-day streak ending today (today partly done), then patchy history.
  logsFor(water.id, (d) => (d === 0 ? 5 : d < 14 ? 8 : gap(d, 4) ? null : 5 + (d % 4)));
  // 32-day streak, done today.
  logsFor(read.id, (d) => (d < 32 || !gap(d, 3) ? 1 : null));
  // Mon/Wed/Fri with a missed week in every four.
  logsFor(gym.id, (d) => {
    if (!(weekdayBit(ago(d)) & MON_WED_FRI)) return null;
    return Math.floor(d / 7) % 4 === 2 ? null : 1;
  });
  // Streak broken three days ago.
  logsFor(meditate.id, (d) => (d < 4 ? null : d < 20 || gap(d, 2) ? 1 : null));
  logsFor(stretch.id, (d) => (d === 1 || d === 4 || d === 9 ? 1 : null));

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
    // Upcoming
    { title: "Plan the quarterly review", listId: work.id, dueDate: ahead(1), priority: 2, notes: "Pull last quarter's numbers first." },
    { title: "Pick up prescription", listId: inbox.id, dueDate: ahead(2) },
    {
      title: "Ring the landlord about the boiler service and ask whether the gas safety certificate has been renewed",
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
  taskRows.forEach((t, sortOrder) => db.insert(tasks).values({ ...t, sortOrder }).run());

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

  console.log(
    `Seeded ${path.relative(process.cwd(), dbPath)}: ${habitRows.length} habits, ${taskRows.length} tasks, 4 lists, user "owner"${token ? ", demo session" : ""}.`,
  );
}

main().catch((err: Error) => {
  console.error(err.message);
  process.exit(1);
});
