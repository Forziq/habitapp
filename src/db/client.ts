import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "./schema";

export type Db = BetterSQLite3Database<typeof schema>;

function open(): Db {
  const file = process.env.DATABASE_PATH ?? "./data/app.db";
  fs.mkdirSync(path.dirname(file), { recursive: true });

  const sqlite = new Database(file);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  sqlite.pragma("synchronous = NORMAL");
  // Anyone can write in the demo, so its database stops growing at 64 MB.
  if (process.env.DEMO_MODE === "1") sqlite.pragma("max_page_count = 16384");

  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });

  // The Inbox list always exists; it can't be renamed or deleted.
  sqlite
    .prepare(
      "INSERT INTO lists (name, sort_order, is_inbox) SELECT 'Inbox', 0, 1 WHERE NOT EXISTS (SELECT 1 FROM lists WHERE is_inbox = 1)",
    )
    .run();

  return db;
}

// One connection per process. Kept on globalThis so dev hot reloads reuse it.
const globalForDb = globalThis as unknown as { habitDb?: Db };

export function getDb(): Db {
  globalForDb.habitDb ??= open();
  return globalForDb.habitDb;
}
