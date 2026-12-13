import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";

const FOLDER = path.resolve("drizzle");
const files = fs.readdirSync(FOLDER).filter((file) => file.endsWith(".sql")).sort();

function apply(db: Database.Database, file: string) {
  const statements = fs.readFileSync(path.join(FOLDER, file), "utf8").split("--> statement-breakpoint");
  db.transaction(() => statements.forEach((statement) => db.exec(statement)))();
}

describe("0002_appearance_settings", () => {
  it("keeps existing settings, adds the new ones with defaults and switches the accent", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0002").forEach((file) => apply(db, file));
    db.exec(`
      INSERT INTO users (id, username, password_hash) VALUES (1, 'owner', 'x');
      INSERT INTO settings (user_id, day_end_hour, morning_time, morning_on, evening_time, evening_on, accent, calendar_token)
      VALUES (1, 3, '07:15', 0, '22:45', 1, '#ff9500', 'feed-token');
    `);

    apply(db, files.find((file) => file.startsWith("0002"))!);

    expect(db.prepare("SELECT * FROM settings").all()).toEqual([
      {
        user_id: 1,
        day_end_hour: 3,
        morning_time: "07:15",
        morning_on: 0,
        evening_time: "22:45",
        evening_on: 1,
        accent: "#08716b",
        theme: "system",
        dark_style: "graphite",
        motion: "full",
        week_start: "monday",
        calendar_token: "feed-token",
      },
    ]);
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});
