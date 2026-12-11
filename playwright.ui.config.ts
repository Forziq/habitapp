import { defineConfig, devices } from "@playwright/test";
import { DEMO_SESSION_TOKEN } from "./tests/ui/env";

const PORT = 3200;
const build = process.env.UI_SKIP_BUILD === "1" ? "" : "npx next build && ";

const webkit = (name: string, device: (typeof devices)[string]) =>
  (["light", "dark"] as const).map((colorScheme) => ({
    name: `${name}-${colorScheme}`,
    testIgnore: "pwa.spec.ts",
    use: { ...device, colorScheme },
  }));

export default defineConfig({
  testDir: "tests/ui",
  workers: 2,
  timeout: 60_000,
  reporter: [["list"], ["html", { outputFolder: "playwright-report-ui", open: "never" }]],
  use: { baseURL: `http://localhost:${PORT}` },
  projects: [
    ...webkit("se", devices["iPhone SE (3rd gen)"]),
    ...webkit("iphone", devices["iPhone 16"]),
    ...webkit("max", devices["iPhone 16 Pro Max"]),
    { name: "pwa", testMatch: "pwa.spec.ts", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: `npx tsx scripts/seed-demo.ts && ${build}npx next start --port ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: false,
    timeout: 300_000,
    env: {
      DATABASE_PATH: "./test-results/ui.db",
      DEMO_SESSION_TOKEN,
      SESSION_SECRET: "ui-only-secret-ui-only-secret-ui-only-secret",
      APP_URL: `http://localhost:${PORT}`,
      RP_ID: "localhost",
      TZ: "Europe/Dublin",
    },
  },
});
