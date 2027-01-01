import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { splitNote } from "@/lib/brain";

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

describe("0003_task_upgrades", () => {
  it("keeps existing tasks, which don't repeat", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0003").forEach((file) => apply(db, file));
    db.exec(`
      INSERT INTO lists (id, name, is_inbox) VALUES (1, 'Inbox', 1);
      INSERT INTO tasks (id, list_id, title, notes, priority, due_date, due_time, reminder_offset_min, completed_at, sort_order)
      VALUES (1, 1, 'Open', 'n', 2, '2026-12-14', '09:00', 15, NULL, 4), (2, 1, 'Done', '', 0, NULL, NULL, NULL, 1797000000000, 5);
    `);
    const before = db.prepare("SELECT * FROM tasks").all() as object[];

    apply(db, files.find((file) => file.startsWith("0003"))!);

    expect(db.prepare("SELECT * FROM tasks").all()).toEqual(before.map((row) => ({ ...row, series_id: null, series_date: null })));
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});

describe("0004_reminders_sync", () => {
  it("keeps tasks, settings and tokens as they are, with the habits list off", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0004").forEach((file) => apply(db, file));
    db.exec(`
      INSERT INTO users (id, username, password_hash) VALUES (1, 'owner', 'x');
      INSERT INTO settings (user_id, week_start) VALUES (1, 'sunday');
      INSERT INTO lists (id, name, is_inbox) VALUES (1, 'Inbox', 1);
      INSERT INTO tasks (id, list_id, title) VALUES (1, 1, 'Open'), (2, 1, 'Other');
      INSERT INTO api_tokens (id, name, token_hash, scope) VALUES (1, 'Claude', 'h', 'write');
    `);
    const read = () => ["tasks", "settings", "api_tokens"].map((table) => db.prepare(`SELECT * FROM ${table}`).all() as object[]);
    const [tasks, settings, tokens] = read();

    apply(db, files.find((file) => file.startsWith("0004"))!);

    expect(read()).toEqual([
      tasks.map((row) => ({ ...row, dav_name: null, dav_uid: null })),
      settings.map((row) => ({ ...row, habits_in_reminders: 0 })),
      tokens,
    ]);
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});

describe("0005_oauth", () => {
  it("keeps tokens and what they did, none of them connected by signing in", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0005").forEach((file) => apply(db, file));
    db.exec(`
      INSERT INTO api_tokens (id, name, token_hash, scope, last_used_at, revoked_at)
      VALUES (1, 'Claude Code', 'h1', 'write', 1797000000000, NULL), (2, 'iPhone', 'h2', 'caldav', NULL, NULL), (3, 'Old', 'h3', 'read', NULL, 1797000000000);
      INSERT INTO activity_log (id, source, token_id, action, entity, summary) VALUES (1, 'mcp', 1, 'create', 'task', 'Added a task');
    `);
    const read = () => ["api_tokens", "activity_log"].map((table) => db.prepare(`SELECT * FROM ${table}`).all() as object[]);
    const [tokens, activity] = read();

    apply(db, files.find((file) => file.startsWith("0005"))!);

    expect(read()).toEqual([tokens.map((row) => ({ ...row, client_id: null })), activity]);
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});

describe("0006_classes_calendars", () => {
  it("only adds tables, and leaves everything else alone", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0006").forEach((file) => apply(db, file));
    db.exec(`
      INSERT INTO users (id, username, password_hash) VALUES (1, 'owner', 'x');
      INSERT INTO settings (user_id, calendar_token) VALUES (1, 'feed-token');
      INSERT INTO lists (id, name, is_inbox) VALUES (1, 'Inbox', 1);
      INSERT INTO tasks (id, list_id, title) VALUES (1, 1, 'Open');
    `);
    const read = () => ["users", "settings", "lists", "tasks"].map((table) => db.prepare(`SELECT * FROM ${table}`).all());
    const before = read();

    apply(db, files.find((file) => file.startsWith("0006"))!);

    expect(read()).toEqual(before);
    for (const table of ["class_series", "class_exceptions", "external_calendars", "external_events"]) expect(db.prepare(`SELECT * FROM ${table}`).all()).toEqual([]);
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});

describe("0007_class_link", () => {
  it("keeps the timetable and its one-week changes, with no class following a link", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0007").forEach((file) => apply(db, file));
    db.exec(`
      INSERT INTO class_series (id, title, weekday, start, end, valid_from, week_one, colour)
      VALUES (1, 'Databases', 'monday', '09:00', '11:00', '2026-09-21', '2026-09-21', 'lagoon'), (2, 'Networks', 'friday', '10:00', '11:00', '2026-09-21', '2026-09-21', 'cobalt');
      INSERT INTO class_exceptions (series_id, date, kind, new_room) VALUES (1, '2026-10-05', 'moved', 'B-2'), (2, '2026-10-09', 'cancelled', NULL);
      INSERT INTO external_calendars (id, name, encrypted_url, colour) VALUES (1, 'Family', 'sealed', 'slate');
    `);
    const read = () => ["class_series", "class_exceptions", "external_calendars"].map((table) => db.prepare(`SELECT * FROM ${table}`).all() as object[]);
    const [series, exceptions, calendars] = read();

    apply(db, files.find((file) => file.startsWith("0007"))!);

    expect(read()).toEqual([series.map((row) => ({ ...row, link_class_id: null })), exceptions, calendars]);
    for (const table of ["class_links", "link_classes"]) expect(db.prepare(`SELECT * FROM ${table}`).all()).toEqual([]);
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});

describe("0008_class_lecturer", () => {
  it("keeps the timetable, with no lecturer yet", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0008").forEach((file) => apply(db, file));
    db.exec(`
      INSERT INTO class_links (id, encrypted_url) VALUES (1, 'sealed');
      INSERT INTO link_classes (id, link_id, value, seen) VALUES (1, 1, '{}', '{}');
      INSERT INTO class_series (id, title, weekday, start, end, valid_from, week_one, colour, link_class_id)
      VALUES (1, 'Databases', 'monday', '09:00', '11:00', '2026-09-21', '2026-09-21', 'lagoon', 1);
    `);
    const before = db.prepare("SELECT * FROM class_series").all() as object[];

    apply(db, files.find((file) => file.startsWith("0008"))!);

    expect(db.prepare("SELECT * FROM class_series").all()).toEqual(before.map((row) => ({ ...row, lecturer: "" })));
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});

describe("0009_habit_upgrades", () => {
  it("keeps habits, their logs and settings, with logs done, no notes and the new settings at their defaults", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0009").forEach((file) => apply(db, file));
    db.exec(`
      INSERT INTO users (id, username, password_hash) VALUES (1, 'owner', 'x');
      INSERT INTO settings (user_id, week_start) VALUES (1, 'sunday');
      INSERT INTO habits (id, name, type, target, unit) VALUES (1, 'Read', 'check', 1, NULL), (2, 'Water', 'count', 8, 'glasses');
      INSERT INTO habit_logs (habit_id, date, value) VALUES (1, '2026-12-10', 1), (2, '2026-12-10', 5);
    `);
    const read = () => ["habits", "habit_logs", "settings"].map((table) => db.prepare(`SELECT * FROM ${table}`).all() as object[]);
    const [habits, logs, settings] = read();

    apply(db, files.find((file) => file.startsWith("0009"))!);

    expect(read()).toEqual([
      habits.map((row) => ({ ...row, per_week: 3, timer_started_at: null })),
      logs.map((row) => ({ ...row, status: "done", note: "" })),
      settings.map((row) => ({ ...row, mood_on: 0, streak_alert_on: 1, streak_alert_time: "22:30" })),
    ]);
    for (const table of ["habit_pauses", "habit_slips", "moods"]) expect(db.prepare(`SELECT * FROM ${table}`).all()).toEqual([]);
    db.exec("DELETE FROM habits WHERE id = 1");
    expect(db.prepare("SELECT habit_id FROM habit_logs").all()).toEqual([{ habit_id: 2 }]);
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});

describe("0011_lifeos_capture_queue", () => {
  it("keeps tasks, settings and moods, with every module open to Claude and no energy yet", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0011").forEach((file) => apply(db, file));
    db.exec(`
      INSERT INTO users (id, username, password_hash) VALUES (1, 'owner', 'x');
      INSERT INTO settings (user_id, mood_on) VALUES (1, 1);
      INSERT INTO lists (id, name, is_inbox) VALUES (1, 'Inbox', 1);
      INSERT INTO tasks (id, list_id, title, due_date) VALUES (1, 1, 'Essay', '2026-12-18');
      INSERT INTO moods (date, value) VALUES ('2026-12-10', 4);
    `);
    const read = () => ["tasks", "settings", "moods"].map((table) => db.prepare(`SELECT * FROM ${table}`).all() as object[]);
    const [tasks, settings, moods] = read();

    apply(db, files.find((file) => file.startsWith("0011"))!);

    expect(read()).toEqual([
      tasks.map((row) => ({ ...row, energy: null })),
      settings.map((row) => ({ ...row, claude_modules_off: "[]" })),
      moods,
    ]);
    for (const table of ["inbox_items", "ai_jobs"]) expect(db.prepare(`SELECT * FROM ${table}`).all()).toEqual([]);
    const job = "INSERT INTO ai_jobs (type, target_table, target_id, status) VALUES ('split_task', 'tasks', 1, ?)";
    db.prepare(job).run("queued");
    expect(() => db.prepare(job).run("claimed")).toThrow(/UNIQUE/);
    db.prepare(job).run("done");
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});

describe("0012_lifeos_energy_focus", () => {
  it("renames medium energy to okay, keeps tasks and the notification log, and adds empty tables", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0012").forEach((file) => apply(db, file));
    db.exec(`
      INSERT INTO users (id, username, password_hash) VALUES (1, 'owner', 'x');
      INSERT INTO settings (user_id) VALUES (1);
      INSERT INTO lists (id, name, is_inbox) VALUES (1, 'Inbox', 1);
      INSERT INTO tasks (id, list_id, title, energy) VALUES (1, 1, 'Essay', 'medium'), (2, 1, 'Gym', 'high'), (3, 1, 'Bins', NULL);
      INSERT INTO notification_log (key, sent_at) VALUES ('morning:2026-12-16', 1765872000000);
    `);
    const read = () => ["tasks", "notification_log"].map((table) => db.prepare(`SELECT * FROM ${table}`).all() as { energy?: string }[]);
    const [tasks, log] = read();

    apply(db, files.find((file) => file.startsWith("0012"))!);

    expect(read()).toEqual([
      tasks.map((row) => ({ ...row, energy: row.energy === "medium" ? "okay" : row.energy, is_assignment: 0, class_module: null })),
      log.map((row) => ({ ...row, essential: 0 })),
    ]);
    for (const table of ["energy_log", "focus_sessions", "stuck_logs"]) expect(db.prepare(`SELECT * FROM ${table}`).all()).toEqual([]);
    db.exec("INSERT INTO focus_sessions (task_id, started_at, preset) VALUES (1, 0, 5); INSERT INTO stuck_logs (task_id, reason, at) VALUES (NULL, 'bored', 0);");
    expect(() => db.exec("INSERT INTO focus_sessions (task_id, started_at, preset) VALUES (99, 0, 5)")).toThrow(/FOREIGN KEY/);
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});

describe("0015_lifeos_practice_forex", () => {
  it("keeps every trade as it is, as a live one, and screenshots without a comment", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0015").forEach((file) => apply(db, file));
    db.exec(`
      INSERT INTO trades (id, source, instrument, direction, entry_at, exit_at, entry_price, exit_price, size, pnl_minor, fees_minor, currency, dedupe_key, updated_at)
      VALUES (1, 'futures', 'MES', 'long', 1797000000000, 1797000600000, '6000', '6010', '2', 10000, 420, 'USD', 'a', 1797000600000),
             (2, 'forex', 'EURUSD', 'short', 1797000000000, NULL, '1.0845', NULL, '0.5', NULL, 0, 'EUR', 'b', 1797000600000);
      INSERT INTO trade_screenshots (id, trade_id, key, width, height) VALUES (1, 1, 'trade/k', 1600, 900);
    `);
    const trades = db.prepare("SELECT * FROM trades").all() as object[];
    const shots = db.prepare("SELECT * FROM trade_screenshots").all() as object[];

    apply(db, files.find((file) => file.startsWith("0015"))!);

    expect(db.prepare("SELECT * FROM trades").all()).toEqual(trades.map((row) => ({ ...row, kind: "live", pnl_auto: 0 })));
    expect(db.prepare("SELECT * FROM trade_screenshots").all()).toEqual(shots.map((row) => ({ ...row, note: null })));
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});

describe("0016_lifeos_trade_plans", () => {
  it("keeps every trade with all that hangs off it, and lets a trade miss its details", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0016").forEach((file) => apply(db, file));
    db.exec(`
      INSERT INTO trades (id, source, kind, instrument, direction, entry_at, exit_at, entry_price, exit_price, size, pnl_minor, fees_minor, currency, claude_notes, claude_flags, claude_reviewed_at, dedupe_key, updated_at)
      VALUES (1, 'futures', 'live', 'MES', 'long', 1797000000000, 1797000600000, '6000', '6010', '2', 10000, 420, 'USD', 'Good patience.', '["No target"]', 1797000700000, 'a', 1797000600000),
             (2, 'forex', 'paper', 'EURUSD', 'short', 1797000000000, NULL, '1.0845', NULL, '0.5', NULL, 0, 'EUR', NULL, NULL, NULL, 'b', 1797000600000);
      INSERT INTO trade_screenshots (id, trade_id, key, width, height, note) VALUES (1, 1, 'trade/k', 1600, 900, 'Entry');
      INSERT INTO trade_comments (id, trade_id, body) VALUES (1, 1, 'Clean break.');
      INSERT INTO trade_tag_links (trade_id, tag_id) VALUES (1, 1);
      INSERT INTO trading_sessions (date, plan, mood, updated_at) VALUES ('2026-12-11', 'One setup.', 4, 0);
      INSERT INTO ai_jobs (type, target_table, target_id) VALUES ('review_trade', 'trades', 2);
    `);
    const tables = ["trades", "trade_screenshots", "trade_comments", "trade_tag_links", "trading_sessions", "ai_jobs"];
    const read = () => tables.map((table) => db.prepare(`SELECT * FROM ${table}`).all() as object[]);
    const [trades, shots, comments, ...rest] = read();

    apply(db, files.find((file) => file.startsWith("0016"))!);

    expect(read()).toEqual([
      trades.map((row) => ({ ...row, entry_time_known: 1, coach: null, marks: "{}" })),
      shots.map((row) => ({ ...row, plan_id: null, day_id: null, after: 0 })),
      comments.map((row) => ({ ...row, plan_id: null })),
      ...rest,
    ]);
    for (const table of ["trade_plans", "trading_days"]) expect(db.prepare(`SELECT * FROM ${table}`).all()).toEqual([]);
    db.exec("INSERT INTO trades (source, entry_at, dedupe_key, updated_at) VALUES ('futures', 0, '', 0)");
    expect(() => db.exec("DELETE FROM trades WHERE id = 1")).toThrow(/FOREIGN KEY/);
    expect(db.pragma("foreign_key_check")).toEqual([]);
    expect(db.pragma("integrity_check")).toEqual([{ integrity_check: "ok" }]);
  });
});

describe("0017_lifeos_cockpit", () => {
  it("keeps settings, tasks and focus sessions, with the reminder off and nothing paused", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0017").forEach((file) => apply(db, file));
    db.exec(`
      INSERT INTO users (id, username, password_hash) VALUES (1, 'owner', 'x');
      INSERT INTO settings (user_id, evening_time, motion) VALUES (1, '20:15', 'calm');
      INSERT INTO lists (id, name, is_inbox) VALUES (9, 'College', 0);
      INSERT INTO tasks (id, list_id, title) VALUES (1, 9, 'Essay');
      INSERT INTO focus_sessions (id, task_id, started_at, preset, minutes, ended_at) VALUES (1, 1, 1797000000000, 25, 25, 1797001500000), (2, NULL, 1797002000000, 5, NULL, NULL);
    `);
    const read = () => ["settings", "tasks", "focus_sessions"].map((table) => db.prepare(`SELECT * FROM ${table}`).all() as object[]);
    const [settings, tasks, sessions] = read();

    apply(db, files.find((file) => file.startsWith("0017"))!);

    const added = { wind_down_on: 0, wind_down_time: "22:00", wind_down_done_on: null, trading_open_time: "14:30", now_task_id: null, now_task_date: null };
    expect(read()).toEqual([settings.map((row) => ({ ...row, ...added })), tasks, sessions.map((row) => ({ ...row, paused_at: null, paused_ms: 0 }))]);
    // A task that's purged leaves the Top 3 too.
    db.exec("INSERT INTO top_tasks (date, task_id, position) VALUES ('2026-12-21', 1, 0); DELETE FROM focus_sessions; DELETE FROM tasks WHERE id = 1");
    expect(db.prepare("SELECT * FROM top_tasks").all()).toEqual([]);
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});

describe("0019_openrouter", () => {
  it("adds the switch, off, and the cap to settings that are in use", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0019").forEach((file) => apply(db, file));
    db.exec("INSERT INTO users (id, username, password_hash) VALUES (1, 'owner', 'x'); INSERT INTO settings (user_id, day_end_hour) VALUES (1, 3);");
    const before = db.prepare("SELECT * FROM settings").get() as object;
    apply(db, files.find((file) => file.startsWith("0019"))!);
    expect(db.prepare("SELECT * FROM settings").get()).toEqual({ ...before, ai_on: 0, ai_cap_cents: 500 });
    expect(db.prepare("SELECT * FROM ai_usage").all()).toEqual([]);
  });
});

describe("0020_lifeos_money", () => {
  it("adds Money with one list and leaves the rest alone", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0020").forEach((file) => apply(db, file));
    db.exec(`
      INSERT INTO users (id, username, password_hash) VALUES (1, 'owner', 'x');
      INSERT INTO settings (user_id, claude_modules_off) VALUES (1, '["trading"]');
      INSERT INTO lists (id, name, is_inbox) VALUES (9, 'College', 0);
    `);
    const read = () => ["settings", "lists"].map((table) => db.prepare(`SELECT * FROM ${table}`).all());
    const before = read();
    apply(db, files.find((file) => file.startsWith("0020"))!);
    expect(read()).toEqual(before);
    expect(db.prepare("SELECT id, name, colour, sort_order, archived_at FROM money_lists").all()).toEqual([{ id: 1, name: "Personal", colour: "cobalt", sort_order: 1, archived_at: null }]);
    db.exec("INSERT INTO money_entries (list_id, kind, amount_minor, date, updated_at) VALUES (1, 'expense', 2340, '2026-12-22', 0)");
    expect(db.prepare("SELECT currency, note, subscription_id FROM money_entries").get()).toEqual({ currency: "EUR", note: "", subscription_id: null });
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});

describe("0025_lifeos_money_category_rows", () => {
  it("has a row for every category entries had, and leaves the entries alone", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0025").forEach((file) => apply(db, file));
    const had = ["groceries", "eating_out", "shopping", "transport", "subscriptions", "health", "fun", "other"];
    const insert = db.prepare("INSERT INTO money_entries (list_id, kind, amount_minor, date, updated_at, category) VALUES (1, 'expense', 100, '2026-12-22', 0, ?)");
    for (const category of [...had, null]) insert.run(category);
    const read = () => db.prepare("SELECT * FROM money_entries").all();
    const before = read();
    apply(db, files.find((file) => file.startsWith("0025"))!);
    expect(read()).toEqual(before);
    expect(db.prepare("SELECT count(*) AS count FROM money_entries JOIN money_categories ON key = category").get()).toEqual({ count: had.length });
    expect(db.prepare("SELECT key FROM money_categories ORDER BY sort_order DESC LIMIT 1").get()).toEqual({ key: "other" });
  });
});

describe("0018_redesign_accent", () => {
  const migrated = (accent: string) => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0018").forEach((file) => apply(db, file));
    db.exec("INSERT INTO users (id, username, password_hash) VALUES (1, 'owner', 'x');");
    db.prepare("INSERT INTO settings (user_id, accent, day_end_hour) VALUES (1, ?, 3)").run(accent);
    apply(db, files.find((file) => file.startsWith("0018"))!);
    return db.prepare("SELECT accent, accent_slots, day_end_hour FROM settings").get();
  };

  it("swaps an old preset for the new one nearest to it", () => {
    expect(migrated("#08716b")).toEqual({ accent: "#0369a1", accent_slots: "[]", day_end_hour: 3 });
    expect(migrated("#6A3FC9")).toEqual({ accent: "#7c3aed", accent_slots: "[]", day_end_hour: 3 });
  });

  it("keeps a colour of his own, in the first slot", () => {
    expect(migrated("#FF9500")).toEqual({ accent: "#ff9500", accent_slots: '[{"colour":"#ff9500","name":"My colour"}]', day_end_hour: 3 });
  });
});

describe("0021_lifeos_solana", () => {
  it("adds the Solana tables and leaves the trades in the journal alone", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0021").forEach((file) => apply(db, file));
    db.exec(`
      INSERT INTO trades (id, source, instrument, direction, entry_at, entry_price, size, pnl_minor, dedupe_key, updated_at) VALUES (1, 'futures', 'MES', 'long', 1, '5000', '1', 1250, 'a', 1), (2, 'forex', 'EURUSD', 'short', 2, '1.1', '0.1', -300, 'b', 2);
      INSERT INTO trade_comments (trade_id, body) VALUES (1, 'Mine');
    `);
    const before = db.prepare("SELECT * FROM trades").all() as object[];
    apply(db, files.find((file) => file.startsWith("0021"))!);
    expect(db.prepare("SELECT * FROM trades").all()).toEqual(before.map((row) => ({ ...row, position_key: null })));
    expect(db.prepare("SELECT body FROM trade_comments").all()).toEqual([{ body: "Mine" }]);
    // Any number of trades without a key, one trade for each key.
    db.exec("UPDATE trades SET position_key = 'w:m:s' WHERE id = 1");
    expect(() => db.exec("UPDATE trades SET position_key = 'w:m:s' WHERE id = 2")).toThrow("UNIQUE");
    db.exec("INSERT INTO solana_wallets (id, address, activated_at) VALUES ('w', 'x', 1)");
    expect(db.prepare("SELECT breakeven_pct, dust_pct, dust_lamports, backfill_complete FROM solana_wallets").get()).toEqual({ breakeven_pct: "1", dust_pct: "1", dust_lamports: 1000000, backfill_complete: 0 });
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});

describe("0028_lifeos_solana_move", () => {
  it("only adds tables: a wallet, its trade and a token stay as they are", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0028").forEach((file) => apply(db, file));
    db.exec(`
      INSERT INTO solana_wallets (id, address, activated_at) VALUES ('w', 'x', 1);
      INSERT INTO trades (id, source, instrument, direction, entry_at, currency, dedupe_key, position_key, updated_at) VALUES (1, 'solana', 'CAT', 'long', 1, 'SOL', 'w:m:s', 'w:m:s', 1);
      INSERT INTO api_tokens (name, scope, token_hash) VALUES ('Mine', 'write', 'h');
    `);
    const rows = () => ["solana_wallets", "trades", "api_tokens"].map((table) => db.prepare(`SELECT * FROM ${table}`).all());
    const before = rows();
    apply(db, files.find((file) => file.startsWith("0028"))!);
    expect(rows()).toEqual(before);
    for (const table of ["solana_imports", "solana_captures", "solana_passes", "extension_settings"]) expect(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});

describe("0030_lifeos_trading_sides", () => {
  it("keeps every day and list, and gives Solana what came with the old journal", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0030").forEach((file) => apply(db, file));
    const imported = 1_797_500_000_000;
    // The old ids are its own: 5 is the tag "chased pump" there, and "FOMO" was here before.
    const backup = { tables: { tags: [{ id: "5" }, { id: "6" }, { id: "7" }], strategies: [{ id: "s" }], rules: [{ id: "r" }], daily_reviews: [{ day: "2026-01-05" }, { day: "2026-01-06" }], ai_daily_reviews: [{ day: "2026-01-07" }] } };
    db.exec(`
      INSERT INTO users (id, username, password_hash) VALUES (1, 'owner', 'x');
      INSERT INTO settings (user_id) VALUES (1);
      INSERT INTO trade_tags (id, name, polarity, created_at) VALUES (90, 'chased pump', 'mistake', ${imported - 5}), (91, 'greedy', 'mistake', ${imported - 5}), (92, 'mine', 'mistake', ${imported + 9_000_000});
      INSERT INTO setups (id, name, created_at) VALUES (90, 'Narrative', ${imported - 5}), (91, 'Liq sweep', 1);
      INSERT INTO trading_rules (id, name, created_at) VALUES (90, 'Session limit', ${imported - 5});
      INSERT INTO trades (id, source, entry_at, dedupe_key, updated_at) VALUES (1, 'forex', 1, 'a', 1), (2, 'solana', 2, 'b', 1);
      INSERT INTO trade_tag_links (trade_id, tag_id) VALUES (1, 91), (2, 90), (2, 91);
      INSERT INTO trading_sessions (id, date, plan, updated_at) VALUES (1, '2026-01-05', 'One setup.', 0);
      INSERT INTO trading_days (id, date, comment, created_at, updated_at) VALUES (1, '2026-01-05', 'Mine, with the old words', 1, 0), (2, '2026-01-06', 'Old words', ${imported + 3}, 0), (3, '2026-01-07', NULL, ${imported + 3}, 0), (4, '2026-12-22', 'Forex day', ${imported + 9}, 0);
      INSERT INTO trade_screenshots (id, day_id, key, width, height) VALUES (1, 1, 'trade/k', 1, 1);
      INSERT INTO trade_screenshots (id, session_id, key, width, height) VALUES (2, 1, 'trade/l', 1, 1);
    `);
    db.prepare("INSERT INTO solana_imports (backup, lists, created_at) VALUES (?, ?, ?)").run(JSON.stringify(backup), JSON.stringify({ 5: 90, 6: 91, 7: 1, s: 90, r: 90 }), imported);
    const tables = ["trading_sessions", "trading_days", "trade_tags", "setups", "trading_rules", "trade_screenshots", "trades"];
    const read = () => tables.map((table) => (db.prepare(`SELECT * FROM ${table} ORDER BY id`).all() as Record<string, unknown>[]).map((row) => ({ ...row, side: undefined })));
    const before = read();

    apply(db, files.find((file) => file.startsWith("0030"))!);

    expect(read()).toEqual(before);
    const solana = (table: string) => db.prepare(`SELECT id FROM ${table} WHERE side = 'solana' ORDER BY id`).pluck().all();
    // "greedy" is on a forex trade too, and "FOMO" was here first: both stay shared.
    expect(solana("trade_tags")).toEqual([90]);
    expect(solana("setups")).toEqual([90]);
    expect(solana("trading_rules")).toEqual([90]);
    expect(solana("trading_days")).toEqual([2, 3]);
    expect(solana("trading_sessions")).toEqual([]);
    expect(db.prepare("SELECT count(*) FROM trade_tags WHERE side = 'futures_forex'").pluck().get()).toBe(0);
    expect(db.prepare("SELECT trading_side FROM settings").pluck().get()).toBe("futures_forex");
    // One a side and day.
    db.exec("INSERT INTO trading_sessions (date, side, updated_at) VALUES ('2026-01-05', 'solana', 0)");
    expect(() => db.exec("INSERT INTO trading_sessions (date, side, updated_at) VALUES ('2026-01-05', 'solana', 0)")).toThrow("UNIQUE");
    expect(() => db.exec("INSERT INTO trading_days (date, updated_at) VALUES ('2026-01-05', 0)")).toThrow("UNIQUE");
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });

  it("runs on a journal that never had Solana", () => {
    const db = new Database(":memory:");
    files.filter((file) => file < "0030").forEach((file) => apply(db, file));
    apply(db, files.find((file) => file.startsWith("0030"))!);
    expect(db.prepare("SELECT count(*) FROM trade_tags WHERE side IS NOT NULL").pluck().get()).toBe(0);
  });
});

describe("0031_lifeos_goals", () => {
  it("only adds a table", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0031").forEach((file) => apply(db, file));
    db.exec(`
      INSERT INTO habits (id, name) VALUES (1, 'Read');
      INSERT INTO habit_logs (habit_id, date, value) VALUES (1, '2026-12-22', 1);
      INSERT INTO lists (id, name, is_inbox) VALUES (1, 'Inbox', 1);
      INSERT INTO tasks (id, list_id, title) VALUES (1, 1, 'Open');
    `);
    const all = () => ["habits", "habit_logs", "tasks", "lists"].map((table) => db.prepare(`SELECT * FROM ${table}`).all());
    const before = all();

    apply(db, files.find((file) => file.startsWith("0031"))!);

    expect(all()).toEqual(before);
    expect(db.prepare("SELECT count(*) AS count FROM goals").get()).toEqual({ count: 0 });
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});

describe("0032_lifeos_books", () => {
  it("keeps habits, their days and tasks as they are, without a book, and lets go of one that is removed", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0032").forEach((file) => apply(db, file));
    db.exec(`
      INSERT INTO lists (id, name, is_inbox) VALUES (1, 'Inbox', 1);
      INSERT INTO habits (id, name, reminder_time) VALUES (1, 'Read', '22:00'), (2, 'Run', NULL);
      INSERT INTO habit_logs (habit_id, date, value, note) VALUES (1, '2026-12-20', 1, 'Late');
      INSERT INTO tasks (id, list_id, title, due_date) VALUES (1, 1, 'Return the book', '2026-12-24');
    `);
    const read = () => ["habits", "habit_logs", "tasks"].map((table) => db.prepare(`SELECT * FROM ${table}`).all() as object[]);
    const [habits, logs, tasks] = read();

    apply(db, files.find((file) => file.startsWith("0032"))!);

    expect(read()).toEqual([habits.map((row) => ({ ...row, media_id: null, media_since: null })), logs, tasks.map((row) => ({ ...row, media_id: null }))]);
    db.exec(`
      INSERT INTO media_items (id, kind, title) VALUES (1, 'book', 'Deep Work');
      UPDATE habits SET media_id = 1 WHERE id = 1;
      INSERT INTO reading_logs (media_id, date, summary, habit_id) VALUES (1, '2026-12-20', 'Focus', 1);
    `);
    expect(() => db.exec("INSERT INTO reading_logs (media_id, date, summary, habit_id) VALUES (1, '2026-12-20', 'Again', 1)")).toThrow("UNIQUE");
    db.exec("DELETE FROM media_items");
    expect(db.prepare("SELECT media_id FROM habits WHERE id = 1").get()).toEqual({ media_id: null });
    expect(db.prepare("SELECT count(*) AS n FROM reading_logs").get()).toEqual({ n: 0 });
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});

describe("0033_lifeos_trading_redesign", () => {
  it("only adds: trades, wrap-ups and syncs stay as they are, and every day there is counts as wrapped up", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0033").forEach((file) => apply(db, file));
    db.exec(`
      INSERT INTO trades (id, source, instrument, direction, entry_at, pnl_minor, dedupe_key, coach, updated_at) VALUES (1, 'futures', 'MES', 'long', 1797000000000, 5000, 'k', '{"wentWrong":"a","didWell":"b","nextTime":"c"}', 1);
      INSERT INTO trading_days (id, date, comment, updated_at) VALUES (1, '2026-12-18', 'Fine.', 1);
      INSERT INTO trading_days (id, date, side, coach, updated_at) VALUES (2, '2026-12-18', 'solana', '{"wentWrong":"a","didWell":"b","nextTime":"c"}', 1);
      INSERT INTO solana_wallets (id, address, activated_at) VALUES ('w', 'addr', 1);
      INSERT INTO solana_sync_runs (id, wallet_id, kind, status, started_at) VALUES (1, 'w', 'backfill', 'ok', 1);
      INSERT INTO ai_jobs (id, type, target_table, target_id, status, error) VALUES (1, 'review_trade', 'trades', 1, 'dismissed', 'No.');
    `);
    const read = () => ["trades", "trading_days", "solana_sync_runs", "ai_jobs"].map((table) => db.prepare(`SELECT * FROM ${table}`).all() as object[]);
    const [trades, days, runs, jobs] = read();

    apply(db, files.find((file) => file.startsWith("0033"))!);

    expect(read()).toEqual([trades.map((row) => ({ ...row, held_news: null })), days.map((row) => ({ ...row, review_only: 0 })), runs.map((row) => ({ ...row, added: 0 })), jobs]);
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});

describe("0034_lifeos_practice", () => {
  it("only adds: accounts stay real ones, and trades and plans stay as they are", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0034").forEach((file) => apply(db, file));
    db.exec(`
      INSERT INTO trading_accounts (id, name, source, currency) VALUES (1, 'Combine', 'futures', 'USD');
      INSERT INTO prop_accounts (account_id, firm, stage, size_minor, drawdown_minor, drawdown_kind, started_on, updated_at) VALUES (1, 'Firm', 'evaluation', 5000000, 200000, 'end_of_day', '2026-12-01', 1);
      INSERT INTO trades (id, source, kind, account_id, instrument, direction, entry_at, pnl_minor, dedupe_key, updated_at) VALUES (1, 'futures', 'paper', 1, 'MES', 'long', 1797000000000, 5000, 'k', 1);
      INSERT INTO trade_plans (id, day, kind, instrument, trade_id, updated_at) VALUES (1, '2026-12-18', 'paper', 'MES', 1, 1);
    `);
    const read = () => ["trading_accounts", "prop_accounts", "trades", "trade_plans"].map((table) => db.prepare(`SELECT * FROM ${table}`).all() as object[]);
    const [accounts, props, trades, plans] = read();

    apply(db, files.find((file) => file.startsWith("0034"))!);

    expect(read()).toEqual([
      accounts.map((row) => ({ ...row, practice: 0 })),
      props,
      trades.map((row) => ({ ...row, worst_price: null, best_price: null, near_news: null })),
      plans.map((row) => ({ ...row, account_id: null })),
    ]);
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});

describe("0035_lifeos_reviews", () => {
  it("only adds: tasks and settings stay as they are, with the weekly review on Sunday at 19:00", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0035").forEach((file) => apply(db, file));
    db.exec(`
      INSERT INTO users (id, username, password_hash) VALUES (1, 'owner', 'x');
      INSERT INTO settings (user_id, accent, evening_time) VALUES (1, '#0369a1', '20:30');
      INSERT INTO lists (id, name, is_inbox) VALUES (1, 'Inbox', 1);
      INSERT INTO tasks (id, list_id, title, due_date) VALUES (1, 1, 'Call', '2026-12-20');
    `);
    const read = () => ["settings", "tasks", "lists"].map((table) => db.prepare(`SELECT * FROM ${table}`).all() as object[]);
    const [settings, tasks, lists] = read();

    apply(db, files.find((file) => file.startsWith("0035"))!);

    expect(read()).toEqual([settings.map((row) => ({ ...row, review_on: 1, review_day: 6, review_time: "19:00" })), tasks, lists]);
    db.exec("INSERT INTO task_moves (task_id, from_date, to_date, at) VALUES (1, '2026-12-20', '2026-12-22', 1); DELETE FROM tasks");
    expect(db.prepare("SELECT count(*) AS n FROM task_moves").get()).toEqual({ n: 0 });
    db.exec("INSERT INTO reviews (kind, period, updated_at) VALUES ('week', '2026-12-21', 1)");
    expect(() => db.exec("INSERT INTO reviews (kind, period, updated_at) VALUES ('week', '2026-12-21', 1)")).toThrow("UNIQUE");
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});

describe("0036_lifeos_people", () => {
  it("only adds: captured notes stay as they are, with four groups to start from", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0036").forEach((file) => apply(db, file));
    db.exec("INSERT INTO inbox_items (id, text, sorted_at, sorted_to) VALUES (1, 'Waiting', NULL, NULL), (2, 'Kept', 1, 'brain')");
    const read = () => db.prepare("SELECT * FROM inbox_items").all() as object[];
    const before = read();

    apply(db, files.find((file) => file.startsWith("0036"))!);

    expect(read()).toEqual(before.map((row) => ({ ...row, person_id: null })));
    expect(db.prepare("SELECT name, aliases FROM people_groups").all()).toEqual([
      { name: "College", aliases: '["uni","university","TU Dublin"]' },
      { name: "Family", aliases: '["relatives"]' },
      { name: "Friends", aliases: '["mates"]' },
      { name: "Minecraft server", aliases: '["Minecraft","server"]' },
    ]);
    db.exec("INSERT INTO people_fts (rowid, name, facts) VALUES (1, 'Dan', 'Trades gold'); INSERT INTO people_trigrams (rowid, words) VALUES (1, 'Trades gold')");
    expect(db.prepare("SELECT rowid AS id FROM people_fts WHERE people_fts MATCH 'trading'").all()).toEqual([{ id: 1 }]);
    expect(db.prepare("SELECT rowid AS id FROM people_trigrams WHERE people_trigrams MATCH 'gol'").all()).toEqual([{ id: 1 }]);
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});

describe("0037_lifeos_brain", () => {
  it("moves what was kept for Brain there as ideas, and leaves the notes themselves alone", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0037").forEach((file) => apply(db, file));
    const add = db.prepare("INSERT INTO inbox_items (id, text, created_at, sorted_at, sorted_to) VALUES (?, ?, ?, ?, ?)");
    const long = `${"word ".repeat(80)}end`;
    add.run(1, "Waiting", 1, null, null);
    add.run(2, "An app for bus times", 2, 9, "brain");
    add.run(3, "  Mam likes lilies \r\n\nThe white ones.\nNot roses.\n", 3, 9, "brain");
    add.run(4, "Wait for the close", 4, 9, "trade_note");
    add.run(5, `${long}\nmore`, 5, 9, "brain");
    const read = () => db.prepare("SELECT * FROM inbox_items").all();
    const before = read();

    apply(db, files.find((file) => file.startsWith("0037"))!);

    expect(read()).toEqual(before);
    const items = db.prepare("SELECT kind, text, note, draft, source_type, source_id, created_at FROM brain_items ORDER BY id").all() as { text: string; note: string }[];
    expect(items.slice(0, 2)).toEqual([
      { kind: "idea", text: "An app for bus times", note: "", draft: 0, source_type: "capture", source_id: 2, created_at: 2 },
      { kind: "idea", text: "Mam likes lilies", note: "The white ones.\nNot roses.", draft: 0, source_type: "capture", source_id: 3, created_at: 3 },
    ]);
    // The app cuts a long one the same way.
    expect(items[2]).toMatchObject(splitNote(`${long}\nmore`));
    expect(items).toHaveLength(3);
    expect(db.prepare("SELECT rowid AS id FROM brain_fts WHERE brain_fts MATCH 'lily'").all()).toEqual([{ id: 2 }]);
    expect(db.prepare("SELECT rowid AS id FROM brain_trigrams WHERE brain_trigrams MATCH 'ose'").all()).toEqual([{ id: 2 }]);
    db.exec("INSERT INTO record_links (a_type, a_id, b_type, b_id, status) VALUES ('brain', 1, 'task', 1, 'kept')");
    expect(() => db.exec("INSERT INTO record_links (a_type, a_id, b_type, b_id, status) VALUES ('brain', 1, 'task', 1, 'removed')")).toThrow("UNIQUE");
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});

describe("0038_trading_results", () => {
  it("only adds: settings stay as they are, with every new one switched on", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0038").forEach((file) => apply(db, file));
    db.exec("INSERT INTO users (id, username, password_hash) VALUES (1, 'owner', 'x'); INSERT INTO settings (user_id, theme, trading_mode) VALUES (1, 'dark', 'live')");
    const read = () => db.prepare("SELECT * FROM settings").get() as object;
    const before = read();

    apply(db, files.find((file) => file.startsWith("0038"))!);

    expect(read()).toEqual({
      ...before,
      trading_neutral_colours: 1,
      trading_lead: "rules",
      trading_write_first: 1,
      trading_calendar: "rules",
      trading_fold_totals: "session",
      trading_rate_range: 1,
      trading_rates_from: 20,
      trading_without_best: 1,
      trading_size_drift: 50,
      trading_luck: 1,
      trading_losing_runs: 1,
      trading_planned_loss: 1,
      trading_compare_last: 20,
    });
  });
});

describe("0039_instruments_and_task_images", () => {
  it("starts the list with what was traded and planned, each once", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0039").forEach((file) => apply(db, file));
    const trade = db.prepare("INSERT INTO trades (source, instrument, entry_at, dedupe_key, updated_at, deleted_at) VALUES (?, ?, 1, ?, 1, ?)");
    trade.run("forex", "GBPJPY", "a", null);
    trade.run("forex", "gbpjpy ", "b", null);
    trade.run("futures", null, "c", null);
    trade.run("futures", "NQ", "d", 5);
    trade.run("solana", "WIF", "e", null);
    db.prepare("INSERT INTO trade_plans (day, source, instrument, updated_at) VALUES ('2026-12-24', 'futures', 'MES', 1)").run();
    const before = db.prepare("SELECT * FROM trades").all();

    apply(db, files.find((file) => file.startsWith("0039"))!);

    expect(db.prepare("SELECT name, source, archived FROM trading_instruments ORDER BY name").all()).toEqual([
      { name: "GBPJPY", source: "forex", archived: 0 },
      { name: "MES", source: "futures", archived: 0 },
    ]);
    expect(db.prepare("SELECT * FROM trades").all()).toEqual(before);
  });
});

describe("0040_learning", () => {
  it("leaves the trades as they were, with nothing said about them yet", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0040").forEach((file) => apply(db, file));
    db.exec("INSERT INTO trades (source, instrument, entry_at, dedupe_key, updated_at) VALUES ('forex', 'GBPJPY', 1, 'a', 1)");
    const before = db.prepare("SELECT * FROM trades").get() as object;
    apply(db, files.find((file) => file.startsWith("0040"))!);
    expect(db.prepare("SELECT * FROM trades").get()).toEqual({ ...before, take_again: null });
  });
});

describe("0042_profit_goals", () => {
  it("turns profit on for Reselling and Trading only, and says nothing about entries", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0042").forEach((file) => apply(db, file));
    for (const name of ["Reselling", "trading", "Trading course"]) db.prepare("INSERT INTO money_lists (name, colour) VALUES (?, 'violet')").run(name);
    db.exec("INSERT INTO money_entries (list_id, kind, amount_minor, date, updated_at) VALUES (1, 'expense', 500, '2026-12-01', 1)");
    db.exec(`INSERT INTO goals (name, period, source, updated_at) VALUES ('Read', '2026-12', '{"type":"habits","habitIds":[1]}', 1)`);
    apply(db, files.find((file) => file.startsWith("0042"))!);
    expect(db.prepare("SELECT name FROM money_lists WHERE counts_as_profit = 1 ORDER BY id").pluck().all()).toEqual(["Reselling", "trading"]);
    expect(db.prepare("SELECT profit, profit_by FROM money_entries").get()).toEqual({ profit: null, profit_by: null });
    expect(db.prepare("SELECT repeats, seen_reached_at FROM goals").get()).toEqual({ repeats: 0, seen_reached_at: null });
  });
});

describe("0043_long_goals", () => {
  it("leaves the goals there are as they were", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0043").forEach((file) => apply(db, file));
    const insert = db.prepare("INSERT INTO goals (name, period, source, target, year_goal_id, updated_at) VALUES (?, ?, ?, ?, ?, 1)");
    insert.run("Read", "2026", '{"type":"habits","habitIds":[1]}', 200, null);
    insert.run("Read", "2026-12", '{"type":"habits","habitIds":[1]}', 25, 1);
    const before = db.prepare("SELECT * FROM goals").all() as object[];
    apply(db, files.find((file) => file.startsWith("0043"))!);
    expect(db.prepare("SELECT * FROM goals").all()).toEqual(before.map((row) => ({ ...row, reached_on: null })));
  });
});

describe("0048_perfumes", () => {
  it("leaves his films and books as they were, and their stars can be halves from now on", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0048").forEach((file) => apply(db, file));
    db.exec("INSERT INTO media_items (kind, title, rating) VALUES ('film', 'Arrival', 4), ('book', 'Dune', NULL)");
    const before = db.prepare("SELECT * FROM media_items").all();
    apply(db, files.find((file) => file.startsWith("0048"))!);
    expect(db.prepare("SELECT * FROM media_items").all()).toEqual(before);
    db.exec("UPDATE media_items SET rating = 4.5 WHERE id = 1");
    expect(db.prepare("SELECT rating, typeof(rating) AS type FROM media_items WHERE id = 1").get()).toEqual({ rating: 4.5, type: "real" });
    expect(db.prepare("SELECT count(*) FROM perfumes").pluck().get()).toBe(0);
  });
});

describe("0054_parcels", () => {
  it("leaves the settings as they were, with news about parcels on", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0054").forEach((file) => apply(db, file));
    db.exec("INSERT INTO users (id, username, password_hash) VALUES (1, 'owner', 'x'); INSERT INTO settings (user_id, evening_on, accent) VALUES (1, 0, '#a8219a')");
    const before = db.prepare("SELECT * FROM settings").get() as object;
    apply(db, files.find((file) => file.startsWith("0054"))!);
    expect(db.prepare("SELECT * FROM settings").get()).toEqual({ ...before, parcels_on: 1, parcels_left: null });
    expect(db.prepare("SELECT count(*) FROM parcels").pluck().get()).toBe(0);
  });
});

describe("0055_linked_habits and 0056_trading_rules", () => {
  it("leave habits, rules and their marks as they were, and add only the rules he hasn't got", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0055").forEach((file) => apply(db, file));
    db.exec("INSERT INTO habits (id, name) VALUES (4, 'Work on trading')");
    db.exec("INSERT INTO trading_rules (id, name, side, archived) VALUES (1, 'Try out BPR', 'futures_forex', 0), (2, 'didn''t MOVE the target', NULL, 1)");
    const before = { habit: db.prepare("SELECT * FROM habits").get() as object, rules: db.prepare("SELECT * FROM trading_rules ORDER BY id").all() as object[] };
    files.filter((file) => file >= "0055" && file < "0057").forEach((file) => apply(db, file));
    expect(db.prepare("SELECT * FROM habits").get()).toEqual({ ...before.habit, streak_group: null });
    const rules = db.prepare("SELECT * FROM trading_rules ORDER BY id").all() as { name: string; side: string; auto: string | null }[];
    expect(rules.slice(0, 2)).toEqual(before.rules.map((rule) => ({ ...rule, auto: null, archived_at: null })));
    expect(rules.slice(2).map(({ name, side, auto }) => [name, side, auto])).toEqual([["Didn't chase the entry", "futures_forex", null], ["Followed my strategy", "futures_forex", "conditions"]]);
  });
});

describe("0059_media_collections", () => {
  it("leaves the titles as they were, and queues each one without a cover", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0059").forEach((file) => apply(db, file));
    db.exec("INSERT INTO media_items (kind, title, rating, cover_key, deleted_at) VALUES ('film', 'Iron Man', 4.5, NULL, NULL), ('film', 'Arrival', 5, 'cover/x', NULL), ('book', 'Gone', NULL, NULL, 1)");
    const before = db.prepare("SELECT * FROM media_items").all() as object[];
    apply(db, files.find((file) => file.startsWith("0059"))!);
    const after = db.prepare("SELECT * FROM media_items").all() as { details_state: string }[];
    expect(after).toMatchObject(before);
    expect(after.map((row) => row.details_state)).toEqual(["waiting", "done", "done"]);
    expect(after[0]).toMatchObject({ genres: "[]", tmdb_fields: "[]", minutes: null, colours: null });
    expect(db.prepare("SELECT count(*) FROM media_collections").pluck().get()).toBe(0);
  });
});

describe("0062_scene_batches", () => {
  it("leaves the scenes that are there as they were, in no batch", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0062").forEach((file) => apply(db, file));
    db.exec(`INSERT INTO media_items (id, kind, title) VALUES (13, 'film', 'Tidewatch'); INSERT INTO media_scenes (media_id, recipe, state, updated_at) VALUES (13, '{"light":"top"}', 'kept', 1)`);
    const before = db.prepare("SELECT * FROM media_scenes").get() as object;
    apply(db, files.find((file) => file.startsWith("0062"))!);
    expect(db.prepare("SELECT * FROM media_scenes").get()).toEqual({ ...before, batch_id: null, asked_at: null });
  });
});

describe("0063_designed_pages", () => {
  it("leaves collections and the queue as they were, with no page designed", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0063").forEach((file) => apply(db, file));
    db.exec("INSERT INTO media_collections (id, name, style) VALUES (2, 'Tidewatch', 'collection'); INSERT INTO ai_jobs (type, target_table, target_id) VALUES ('draw_scenes', 'media_scene_batches', 1)");
    const all = () => ["media_collections", "ai_jobs"].map((table) => db.prepare(`SELECT * FROM ${table}`).all());
    const before = all();
    apply(db, files.find((file) => file.startsWith("0063"))!);
    expect(all()).toEqual(before);
    for (const table of ["media_pages", "media_page_versions", "media_page_taste"]) expect(db.prepare(`SELECT count(*) FROM ${table}`).pluck().get()).toBe(0);
  });
});

describe("0064_quarterly_review", () => {
  it("leaves the reviews that are there as they were, and brings Egor's five questions", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0064").forEach((file) => apply(db, file));
    db.exec("INSERT INTO reviews (kind, period, change, updated_at) VALUES ('week', '2026-12-21', '', 1), ('month', '2026-11', 'Lights out by eleven', 1)");
    const before = db.prepare("SELECT * FROM reviews").all() as object[];
    apply(db, files.find((file) => file.startsWith("0064"))!);
    expect(db.prepare("SELECT * FROM reviews").all()).toEqual(before.map((row) => ({ ...row, finished_at: null })));
    expect(db.prepare("SELECT text, per_goal, position, archived FROM review_questions ORDER BY id").raw().all()).toEqual([
      ["What went well?", 0, 1, 0],
      ["What didn't?", 0, 2, 0],
      ["What did you learn?", 0, 3, 0],
      ["What's the number, what will you do each week, and what could stop it?", 1, 4, 0],
      ["What will you stop doing?", 0, 5, 0],
    ]);
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});

describe("0065_assessment_dates", () => {
  it("leaves the marks as they were, and lets go of a task that is removed", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0065").forEach((file) => apply(db, file));
    db.exec("INSERT INTO assessments (id, module, name, weight, mark, updated_at) VALUES (1, 'CMPU2007', 'Labs', 4000, 6800, 1)");
    db.exec("INSERT INTO lists (id, name, is_inbox) VALUES (1, 'Inbox', 1); INSERT INTO tasks (id, list_id, title) VALUES (5, 1, 'Labs')");
    const before = db.prepare("SELECT * FROM assessments").get() as object;
    apply(db, files.find((file) => file.startsWith("0065"))!);
    expect(db.prepare("SELECT * FROM assessments").get()).toEqual({ ...before, due_date: null, task_id: null });
    db.exec("UPDATE assessments SET task_id = 5; DELETE FROM tasks");
    expect(db.prepare("SELECT task_id FROM assessments").get()).toEqual({ task_id: null });
  });
});

describe("0066_perfume_wear", () => {
  it("keeps perfumes with their stars and ticks, and nothing by Claude yet", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0066").forEach((file) => apply(db, file));
    db.exec(`INSERT INTO perfumes (id, name, house, shelf, rating, feel, wear) VALUES (1, 'Aventus', 'The Essence Vault', 'own', 2.5, '["Smells cheap"]', '["Summer","Day"]');`);
    const before = db.prepare("SELECT * FROM perfumes").all() as object[];

    apply(db, files.find((file) => file.startsWith("0066"))!);

    expect(db.prepare("SELECT * FROM perfumes").all()).toEqual(before.map((row) => ({ ...row, wear_by_claude: "[]", wear_refused: "[]", wear_advice: "", wear_question: null, wear_settled: "[]" })));
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});

describe("0067_sleep_choices", () => {
  it("keeps the last alarm of each night and every other setting", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0067").forEach((file) => apply(db, file));
    db.exec("INSERT INTO users (id, username, password_hash) VALUES (1, 'owner', 'x'); INSERT INTO settings (user_id, sleep_wake_default, sleep_fall_asleep_min) VALUES (1, '09:00', 20)");
    const add = db.prepare("INSERT INTO alarm_logs (set_at, alarm_at, cycles) VALUES (?, ?, 5)");
    const at = (iso: string) => Date.parse(`${iso}:00Z`);
    // Twice on one night, on both sides of midnight and after 04:00, then once the evening after.
    for (const [set, alarm] of [["2026-12-24T23:50", "2026-12-25T07:36"], ["2026-12-25T01:16", "2026-12-25T07:36"], ["2026-12-25T04:20", "2026-12-25T09:06"], ["2026-12-25T23:30", "2026-12-26T07:00"]]) add.run(at(set), at(alarm));
    const before = db.prepare("SELECT * FROM settings").get() as Record<string, unknown>;
    delete before.sleep_wake_default;
    delete before.sleep_allowance_min;

    apply(db, files.find((file) => file.startsWith("0067"))!);

    expect(db.prepare("SELECT set_at FROM alarm_logs ORDER BY set_at").raw().all()).toEqual([[at("2026-12-25T04:20")], [at("2026-12-25T23:30")]]);
    expect(db.prepare("SELECT * FROM settings").get()).toEqual(before);
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});

describe("0068_small_things", () => {
  it("ties an idea to the task it was made into, not to a suggested or removed one, and marks none as done", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0068").forEach((file) => apply(db, file));
    db.exec(`
      INSERT INTO lists (id, name, is_inbox) VALUES (1, 'Inbox', 1);
      INSERT INTO tasks (id, list_id, title, completed_at) VALUES (1, 1, 'A perfumes tab', 1), (2, 1, 'Suggested', NULL), (3, 1, 'Unlinked', NULL);
      INSERT INTO brain_items (id, kind, text, expansion, updated_at) VALUES (4, 'idea', 'A perfumes tab', '{"steps":[],"tasks":[{"title":"Suggested","state":"added","taskId":2},{"title":"No","state":"dropped","taskId":null}],"by":"claude","at":""}', 1), (5, 'idea', 'A bus app', NULL, 1), (6, 'lesson', 'Wait', NULL, 1);
      INSERT INTO record_links (a_type, a_id, b_type, b_id, status) VALUES ('brain', 4, 'task', 1, 'kept'), ('brain', 4, 'task', 2, 'kept'), ('brain', 5, 'task', 3, 'removed'), ('brain', 6, 'task', 3, 'kept');
    `);
    const before = db.prepare("SELECT * FROM brain_items").all() as { id: number }[];

    apply(db, files.find((file) => file.startsWith("0068"))!);

    expect(db.prepare("SELECT * FROM brain_items").all()).toEqual(before.map((row) => ({ ...row, task_id: row.id === 4 ? 1 : null, done_at: null })));
    db.exec("DELETE FROM record_links; DELETE FROM tasks");
    expect(db.prepare("SELECT task_id FROM brain_items WHERE id = 4").get()).toEqual({ task_id: null });
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});

describe("0069_splits", () => {
  it("adds two empty tables and leaves Money as it was", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0069").forEach((file) => apply(db, file));
    db.exec("INSERT INTO money_entries (list_id, kind, amount_minor, date, updated_at) SELECT id, 'expense', 2340, '2026-12-30', 1 FROM money_lists LIMIT 1");
    const before = ["money_lists", "money_entries"].map((table) => db.prepare(`SELECT * FROM ${table}`).all());
    expect(before[1]).toHaveLength(1);

    apply(db, files.find((file) => file.startsWith("0069"))!);

    expect(["money_lists", "money_entries"].map((table) => db.prepare(`SELECT * FROM ${table}`).all())).toEqual(before);
    expect(db.prepare("SELECT (SELECT count(*) FROM split_groups) + (SELECT count(*) FROM saved_splits)").pluck().get()).toBe(0);
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});

describe("0070_notification_settings", () => {
  it("leaves the settings as they were, and sends what was sent before", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    files.filter((file) => file < "0070").forEach((file) => apply(db, file));
    db.exec("INSERT INTO users (id, username, password_hash) VALUES (1, 'owner', 'x'); INSERT INTO settings (user_id, morning_time, parcels_on) VALUES (1, '10:00', 0)");
    const before = db.prepare("SELECT * FROM settings").get() as object;

    apply(db, files.find((file) => file.startsWith("0070"))!);

    expect(db.prepare("SELECT * FROM settings").get()).toEqual({ ...before, all_day_time: "09:00", renewal_days: 2, birthdays_on: 1, birthday_days: 14, daily_limit_on: 1, daily_limit: 3, quiet_on: 1, quiet_from: "22:00", quiet_until: "08:00" });
  });
});
