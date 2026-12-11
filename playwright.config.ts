import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  use: { baseURL: "http://localhost:3100" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    // The passkey sheet bug was iOS-specific, so that spec runs in WebKit as well.
    { name: "webkit-iphone", testMatch: "passkey-sheet.spec.ts", use: { ...devices["iPhone SE (3rd gen)"] } },
  ],
  webServer: {
    // Reset and seed the database, then run a production build. A production
    // server doesn't take the dev-server lock, so it works while `npm run dev` runs.
    command: "npx tsx tests/e2e/prepare-db.ts && npx next build && npx next start --port 3100",
    url: "http://localhost:3100/login",
    reuseExistingServer: false,
    timeout: 300_000,
    env: {
      DATABASE_PATH: "./test-results/e2e.db",
      SESSION_SECRET: "e2e-only-secret-e2e-only-secret-e2e-only",
      APP_URL: "http://localhost:3100",
      RP_ID: "localhost",
      TZ: "Europe/Dublin",
    },
  },
});
