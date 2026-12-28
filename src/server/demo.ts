// The public demo: the same image as the app, in a container of its own with DEMO_MODE=1 (scripts/start-demo.sh).
// Its database holds made-up data only and is made again on every start. Nothing here runs in the real app.
import path from "node:path";
import { dayFor } from "@/lib/day";

/** What the real server has and the demo must never be given: its keys, and the way to its files. */
const REAL_ONLY = ["VAPID_PRIVATE_KEY", "HELIUS_API_KEY", "YOUTUBE_API_KEY", "MASSIVE_API_KEY", "TRACK17_API_KEY", "TMDB_TOKEN", "TMDB_API_KEY", "MEDIA_ACCOUNT", "BACKUP_ACCOUNT"];
const DAY_END_HOUR = 4;
const CHECK_MS = 60_000;

/** Throws when the demo has been given anything real, so it doesn't start at all. */
export function assertDemoIsApart(): void {
  if (path.basename(process.env.DATABASE_PATH ?? "") !== "demo.db") throw new Error("The demo only opens a database called demo.db.");
  const given = REAL_ONLY.filter((name) => process.env[name]);
  if (given.length > 0) throw new Error(`The demo must not be given ${given.join(", ")}.`);
}

/** Whether a new day has begun since the demo's data was made. */
export function demoIsStale(startedAt: Date, now: Date): boolean {
  return dayFor(startedAt, DAY_END_HOUR) !== dayFor(now, DAY_END_HOUR);
}

/** Every night at 04:00 the server stops, and Docker starts it again with fresh data and nothing of what visitors wrote. */
export function startDemoReset(): void {
  const startedAt = new Date();
  setInterval(() => {
    if (demoIsStale(startedAt, new Date())) process.exit(0);
  }, CHECK_MS).unref();
}
