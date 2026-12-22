// Lighthouse CI: mobile run against the seeded demo database.
// Chrome comes from CHROME_PATH, else from Playwright's bundled Chromium.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- CommonJS config file
const { chromium } = require("@playwright/test");

const PORT = 3201;
const TOKEN = "ui-demo-session-token-test-only"; // keep in step with tests/ui/env.ts
const build = process.env.UI_SKIP_BUILD === "1" ? "" : "npx next build && ";

module.exports = {
  ci: {
    collect: {
      startServerCommand: `DATABASE_PATH=./test-results/lighthouse.db DEMO_SESSION_TOKEN=${TOKEN} SESSION_SECRET=ui-only-secret-ui-only-secret-ui-only-secret APP_URL=http://localhost:${PORT} RP_ID=localhost TZ=Europe/Dublin sh -c 'npx tsx scripts/seed-demo.ts && ${build}npx next start --port ${PORT}'`,
      startServerReadyPattern: "Ready",
      startServerReadyTimeout: 300000,
      url: ["/login", "/", "/habits", "/classes", "/tasks/inbox", "/settings"].map((p) => `http://localhost:${PORT}${p}`),
      // Shared machines hiccup, so each page is scored on the median of five runs.
      numberOfRuns: 5,
      chromePath: process.env.CHROME_PATH || chromium.executablePath(),
      settings: {
        formFactor: "mobile",
        chromeFlags: "--no-sandbox --headless=new",
        extraHeaders: JSON.stringify({ Cookie: `habit_session=${TOKEN}` }),
      },
    },
    assert: {
      assertions: {
        "categories:accessibility": ["error", { minScore: 0.95, aggregationMethod: "median" }],
        "categories:best-practices": ["error", { minScore: 0.95, aggregationMethod: "median" }],
        "categories:performance": ["error", { minScore: 0.85, aggregationMethod: "median" }],
      },
    },
    upload: { target: "filesystem", outputDir: ".lighthouseci" },
  },
};
