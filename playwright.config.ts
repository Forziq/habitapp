import { defineConfig, devices } from "@playwright/test";

/** UI_SKIP_BUILD=1 uses the build that is there, so these and the UI checks can run side by side. */
const build = process.env.UI_SKIP_BUILD === "1" ? "" : "npx next build && ";

export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  // These are about what the app does. How it moves is checked in tests/ui/motion.spec.ts.
  use: { baseURL: "http://localhost:3100", contextOptions: { reducedMotion: "reduce" } },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    // The frame round a page Claude designed is locked by rules that each browser keeps in its own way.
    { name: "webkit", testMatch: "designed-pages.spec.ts", use: { ...devices["iPhone 16"] } },
    { name: "safari", testMatch: "designed-pages.spec.ts", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: [{
    command: "npx tsx tests/fake-solana.ts 3103",
    url: "http://localhost:3103",
    reuseExistingServer: false,
  }, {
    // Reset and seed the database, then run a production build. A production
    // server doesn't take the dev-server lock, so it works while `npm run dev` runs.
    command: `npx tsx tests/e2e/prepare-db.ts && ${build}npx next start --port 3100`,
    url: "http://localhost:3100/login",
    reuseExistingServer: false,
    timeout: 300_000,
    env: {
      DATABASE_PATH: "./test-results/e2e.db",
      SESSION_SECRET: "e2e-only-secret-e2e-only-secret-e2e-only",
      APP_URL: "http://localhost:3100",
      RP_ID: "localhost",
      TZ: "Europe/Dublin",
      TRADES_EVERY_DAY: "1",
      HELIUS_URL: "http://localhost:3103",
      SOL_RATES_URL: "http://localhost:3103",
      HELIUS_API_KEY: "fake-key",
      NEWS_FEED_URL: "http://localhost:3103/ff_calendar_thisweek.json",
      FX_RATES_URL: "http://localhost:3103/fx",
      BOOKS_URL: "http://localhost:3103/books",
      TVMAZE_URL: "http://localhost:3103/tvmaze",
      TMDB_URL: "http://localhost:3103/tmdb",
      TMDB_TOKEN: "example",
      WIKIPEDIA_URL: "http://localhost:3103/wikipedia",
      PERFUMES_URL: "http://localhost:3103/perfumes/mcp",
      SCENTO_URL: "http://localhost:3103/scento",
      YOUTUBE_URL: "http://localhost:3103/youtube",
      YOUTUBE_API_KEY: "fake-key",
      MASSIVE_URL: "http://localhost:3103",
      MASSIVE_API_KEY: "fake-key",
      TRACK17_URL: "http://localhost:3103",
      TRACK17_API_KEY: "fake-key",
    },
  }],
});
