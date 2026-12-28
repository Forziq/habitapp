import { defineConfig, devices } from "@playwright/test";
import { DEMO_SESSION_TOKEN } from "./tests/ui/env";

const PORT = 3200;
const build = process.env.UI_SKIP_BUILD === "1" ? "" : "npx next build && ";

// Left out rather than skipped, because CI splits the tests over its machines by number.
const PHONE_ONLY = /phone (checks|shot) /;
const DESKTOP_ONLY = /desktop (checks|shot) /;

// Requests made under a service worker can't be intercepted by the specs, so only the pwa project runs one.
const webkit = (name: string, device: (typeof devices)[string]) =>
  (["light", "dark"] as const).map((colorScheme) => ({
    name: `${name}-${colorScheme}`,
    testIgnore: ["pwa.spec.ts", "desktop.spec.ts"],
    grepInvert: DESKTOP_ONLY,
    use: { ...device, colorScheme, serviceWorkers: "block" as const },
  }));

export default defineConfig({
  testDir: "tests/ui",
  workers: 2,
  timeout: 60_000,
  reporter: [["list"], ["html", { outputFolder: "playwright-report-ui", open: "never" }]],
  use: { baseURL: `http://localhost:${PORT}`, locale: "en-GB", timezoneId: "Europe/Dublin" },
  projects: [
    ...webkit("se", devices["iPhone SE (3rd gen)"]),
    ...webkit("iphone", devices["iPhone 16"]),
    ...webkit("max", devices["iPhone 16 Pro Max"]),
    // The phone behaviour specs don't apply to the desktop layout.
    ...(["light", "dark"] as const).map((colorScheme) => ({
      name: `desk-${colorScheme}`,
      testMatch: ["checks.spec.ts", "shots.spec.ts", "desktop.spec.ts", "pages.spec.ts"],
      grepInvert: PHONE_ONLY,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, colorScheme, serviceWorkers: "block" as const },
    })),
    { name: "pwa", testMatch: "pwa.spec.ts", use: { ...devices["Pixel 7"] } },
  ],
  webServer: [{
    command: "npx tsx tests/fake-solana.ts 3203",
    url: "http://localhost:3203",
    reuseExistingServer: false,
  }, {
    command: "npx tsx tests/fake-openrouter.ts 3202",
    url: "http://localhost:3202",
    reuseExistingServer: false,
  }, {
    command: `npx tsx scripts/seed-demo.ts && ${build}npx next start --port ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: false,
    timeout: 300_000,
    env: {
      DATABASE_PATH: "./test-results/ui.db",
      DEMO_SESSION_TOKEN,
      DEMO_CLASS_CHANGES: "1",
      SESSION_SECRET: "ui-only-secret-ui-only-secret-ui-only-secret",
      APP_URL: `http://localhost:${PORT}`,
      RP_ID: "localhost",
      TZ: "Europe/Dublin",
      TRADES_EVERY_DAY: "1",
      OPENROUTER_URL: "http://localhost:3202",
      OPENROUTER_API_KEY: "fake-key",
      OPENROUTER_MODEL: "fake/vision-1",
      HELIUS_URL: "http://localhost:3203",
      SOL_RATES_URL: "http://localhost:3203",
      HELIUS_API_KEY: "fake-key",
      NEWS_FEED_URL: "http://localhost:3203/ff_calendar_thisweek.json",
      FX_RATES_URL: "http://localhost:3203/fx",
      BOOKS_URL: "http://localhost:3203/books",
      TVMAZE_URL: "http://localhost:3203/tvmaze",
      WIKIPEDIA_URL: "http://localhost:3203/wikipedia",
      PERFUMES_URL: "http://localhost:3203/perfumes/mcp",
      SCENTO_URL: "http://localhost:3203/scento",
      YOUTUBE_URL: "http://localhost:3203/youtube",
      YOUTUBE_API_KEY: "fake-key",
      MASSIVE_URL: "http://localhost:3203",
      MASSIVE_API_KEY: "fake-key",
      TRACK17_URL: "http://localhost:3203",
      TRACK17_API_KEY: "fake-key",
    },
  }],
});
