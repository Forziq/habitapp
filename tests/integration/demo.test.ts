import { execFile } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import Database from "better-sqlite3";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { users } from "@/db/schema";
import { openDemo } from "@/server/actions/auth";
import { assertDemoIsApart, demoIsStale } from "@/server/demo";
import { MediaError, storeImage } from "@/server/media";
import { FIXTURE_NAMES, loadFixture } from "../fake-solana";
import { WALLET } from "../fixtures/solana/wallet";
import { freshDb } from "./helpers";

const createSession = vi.hoisted(() => vi.fn());
vi.mock("@/server/auth/session", async (original) => ({ ...(await original<typeof import("@/server/auth/session")>()), createSession }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));

const folder = mkdtempSync(path.join(tmpdir(), "demo-"));
const fileOf = (name: string) => path.join(folder, name, "demo.db");

/** Makes the public demo's data the way its container does, as if it were that moment. */
async function seed(name: string, at?: string) {
  const clock = `const Real = Date, shift = Real.parse(process.env.AT) - Real.now(); globalThis.Date = class extends Real { constructor(...a) { a.length ? super(...a) : super(Real.now() + shift); } static now() { return Real.now() + shift; } };`;
  await promisify(execFile)(process.execPath, [...(at ? ["--import", `data:text/javascript,${encodeURIComponent(clock)}`] : []), "--import", "tsx", "scripts/seed-demo.ts"], {
    env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: "production", TZ: "Europe/Dublin", DATABASE_PATH: fileOf(name), DEMO_TIDY: "1", ...(at && { AT: at }) },
  });
}

/** Every text in every table, with where it stands. */
function texts(): { where: string; text: string }[] {
  const db = new Database(fileOf("now"), { readonly: true });
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND sql NOT LIKE 'CREATE VIRTUAL%' AND name NOT LIKE '%_fts%' AND name NOT LIKE '%_trigrams%'").pluck().all() as string[];
  const found = tables.flatMap((table) =>
    (db.prepare(`SELECT * FROM "${table}"`).all() as Record<string, unknown>[]).flatMap((row) =>
      Object.entries(row).flatMap(([column, value]) => (typeof value === "string" ? [{ where: `${table}.${column}`, text: value }] : [])),
    ),
  );
  db.close();
  return found;
}

const matches = (pattern: RegExp, allowed: (match: string) => boolean) =>
  texts().flatMap(({ where, text }) => (text.match(pattern) ?? []).filter((match) => !allowed(match)).map((match) => `${where}: ${match}`));

beforeAll(async () => {
  // Its own start at 04:00: an ordinary night, the first of a year and the two clock changes.
  await Promise.all([seed("now"), seed("new-year", "2027-01-01T04:00:20Z"), seed("spring", "2027-03-28T03:00:20Z"), seed("autumn", "2027-10-31T04:00:20Z")]);
}, 60_000);
afterAll(() => rmSync(folder, { recursive: true, force: true }));
afterEach(() => vi.unstubAllEnvs());

describe("the demo's data", () => {
  it("has something in every module", () => {
    const db = new Database(fileOf("now"), { readonly: true });
    const tables = ["habits", "habit_logs", "tasks", "templates", "class_series", "assessments", "review_answers", "external_events", "wake_times", "alarm_logs", "health_days", "inbox_items", "ai_jobs", "trades", "trade_plans", "trading_days", "prop_accounts", "practice_attempts", "solana_positions", "news_feed", "fx_rates", "money_entries", "subscriptions", "split_groups", "saved_splits", "goals", "reviews", "people", "media_items", "reading_logs", "perfumes", "perfume_notes", "perfume_changes", "brain_items", "record_links", "learn_videos"];
    expect(tables.filter((table) => db.prepare(`SELECT count(*) FROM "${table}"`).pluck().get() === 0)).toEqual([]);
    db.close();
  });

  it("names nobody real, and holds no address, link or key of anyone's", () => {
    expect(matches(/\b(egor|grigorciuc)/gi, () => false)).toEqual([]);
    expect(matches(/[\w.%+-]+@[\w-]+\.[a-z]{2,}/gi, () => false)).toEqual([]);
    expect(matches(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, () => false)).toEqual([]);
    // The pages Claude designed take their typefaces from Google.
    const madeUp = /^https:\/\/([\w-]+\.)*(example\.(com|org|test)|claude\.ai|fonts\.googleapis\.com)$/;
    expect(matches(/https?:\/\/[^/\s"\\]+/g, (origin) => madeUp.test(origin))).toEqual([]);
  });

  it("has no wallet, token or transaction but the made-up ones of the fixtures", () => {
    const known = [WALLET, ...FIXTURE_NAMES.map((name) => JSON.stringify(loadFixture(name)))].join(" ");
    // Hashes of the demo's own tokens are hex, and its made-up secrets are in columns of their own.
    const secret = /^(api_tokens|oauth_tokens|passkeys|push_subscriptions|users|settings|external_calendars|class_links)\./;
    const strangers = texts().flatMap(({ where, text }) => (secret.test(where) ? [] : (text.match(/\b[1-9A-HJ-NP-Za-km-z]{32,88}\b/g) ?? []).filter((one) => !/^[0-9a-f]+$/.test(one) && !known.includes(one)).map((one) => `${where}: ${one}`)));
    expect(strangers).toEqual([]);
  });

  it("draws its own pictures: it reads no file but the fixtures", () => {
    const sources = ["scripts/seed-demo.ts", ...readdirSync("tests").filter((name) => name.startsWith("fake-")).map((name) => `tests/${name}`)];
    const reads = sources.flatMap((source) => readFileSync(source, "utf8").match(/(?:readFile|createReadStream|copyFile)\w*\([^)]*/g) ?? []);
    expect(reads.length).toBeGreaterThan(0);
    expect(reads.filter((read) => !read.includes("(`tests/fixtures/solana/${name}.json`") && !read.includes("(`tests/fixtures/designs/${name}.html`"))).toEqual([]);
  });
});

describe("demo mode", () => {
  const real = { DATABASE_PATH: "/data/demo.db", VAPID_PRIVATE_KEY: "", HELIUS_API_KEY: "", MEDIA_ACCOUNT: "", BACKUP_ACCOUNT: "" };
  const given = (values: Partial<typeof real>) => Object.entries({ ...real, ...values }).forEach(([name, value]) => vi.stubEnv(name, value));

  it("doesn't start on another database or with a real key", () => {
    given({});
    expect(assertDemoIsApart).not.toThrow();
    given({ DATABASE_PATH: "/data/app.db" });
    expect(assertDemoIsApart).toThrow("demo.db");
    given({ BACKUP_ACCOUNT: "account", HELIUS_API_KEY: "key" });
    expect(assertDemoIsApart).toThrow("HELIUS_API_KEY, BACKUP_ACCOUNT");
  });

  it("starts again once the day has changed at 04:00", () => {
    const started = new Date("2027-01-10T04:00:30Z");
    expect(demoIsStale(started, new Date("2027-01-11T03:59:00Z"))).toBe(false);
    expect(demoIsStale(started, new Date("2027-01-11T04:00:10Z"))).toBe(true);
  });

  it("is the only place that lets someone in without a password", async () => {
    freshDb();
    getDb().insert(users).values({ username: "owner", passwordHash: "x" }).run();
    const form = new FormData();
    form.set("next", "/habits");
    vi.stubEnv("DEMO_MODE", "");
    await expect(openDemo(null, form)).rejects.toThrow("redirect /login");
    expect(createSession).not.toHaveBeenCalled();
    vi.stubEnv("DEMO_MODE", "1");
    await expect(openDemo(null, form)).rejects.toThrow("redirect /habits");
    expect(createSession).toHaveBeenCalledOnce();
  });

  it("takes no pictures", async () => {
    vi.stubEnv("DEMO_MODE", "1");
    await expect(storeImage("trade", Buffer.from("x"))).rejects.toThrow(MediaError);
  });

  it("runs in a container that shares nothing with the app and can't reach the internet", () => {
    const compose = readFileSync("deploy/docker-compose.yml", "utf8");
    const demo = compose.split(/^ {2}(?=\w)/m).find((service) => service.startsWith("demo:\n    image"))!;
    expect(demo).not.toMatch(/env_file|volumes:|\.\/data/);
    expect(demo).toContain("networks: [demo]");
    expect(compose).toMatch(/^networks:\n(?: {2}.*\n)* {2}demo:\n {4}internal: true/m);
  });
});
