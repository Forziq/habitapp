import { execFileSync } from "node:child_process";
import fs from "node:fs";

const db = process.env.DATABASE_PATH ?? "./test-results/e2e.db";
for (const suffix of ["", "-wal", "-shm"]) fs.rmSync(`${db}${suffix}`, { force: true });

execFileSync("npx", ["tsx", "scripts/set-password.ts"], {
  input: "e2e-test-password\ne2e-test-password\n",
  env: { ...process.env, DATABASE_PATH: db },
  stdio: ["pipe", "ignore", "inherit"],
});
