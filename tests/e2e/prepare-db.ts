import { execFileSync } from "node:child_process";
import fs from "node:fs";
import Database from "better-sqlite3";

const db = process.env.DATABASE_PATH ?? "./test-results/e2e.db";
for (const suffix of ["", "-wal", "-shm"]) fs.rmSync(`${db}${suffix}`, { force: true });

execFileSync("npx", ["tsx", "scripts/set-password.ts"], {
  input: "e2e-test-password\ne2e-test-password\n",
  env: { ...process.env, DATABASE_PATH: db },
  stdio: ["pipe", "ignore", "inherit"],
});

// Every day is a market day here, so the lock would hide what the trading specs look at. trading-lock.spec.ts turns it on.
const ready = new Database(db);
ready.prepare("UPDATE settings SET trading_hide_until_wrap = 0").run();
ready.close();
