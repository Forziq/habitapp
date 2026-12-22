// Puts each design mockup next to the matching screenshot, at the same width, in
// screenshots/compare-*.png. Run after `npm run shots`. The mockups live in design-exports/,
// which is not in the repository.
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const MOCKUPS = path.resolve("design-exports/lifeos/shots");
const ROOT = path.resolve("screenshots");
/** Mockup → screenshot id. The dark mockups are fewer: most screens were drawn in light only. */
const PHONE: [string, string][] = [
  ["TodayEvening", "today-evening"],
  ["TodayMorning", "today-morning"],
  ["TodayMidnight", "today-past-midnight"],
  ["TodayDone", "today-day-closed"],
  ["Top3Sheet", "today-top-3"],
  ["WakeSheet", "today-wake-up"],
  ["CaptureSheet", "today-capture"],
  ["TrackPage", "track"],
  ["Search", "track-search"],
  ["Habits", "habits"],
  ["HabitCount", "habit-detail"],
  ["HabitTimed", "habit-timed"],
  ["HabitQuit", "habit-quit"],
  ["HabitNew", "habits-new-habit"],
  ["DaySheet", "habit-detail-past-day"],
  ["ConfirmSafe", "habit-detail-delete"],
  ["TasksInbox", "tasks-inbox"],
  ["TasksToday", "tasks-today"],
  ["TasksUpcoming", "tasks-upcoming"],
  ["TasksSwiped", "tasks-swiped-open"],
  ["TasksQuickAdd", "tasks-quick-add"],
  ["TaskNew", "tasks-new-task"],
  ["TaskEdit", "tasks-edit-task"],
  ["TaskLists", "tasks-edit-lists"],
  ["Templates", "tasks-templates"],
  ["TemplateEdit", "tasks-edit-template"],
  ["Classes", "classes"],
  ["ClassChanges", "classes-link-changes"],
  ["Sleep", "sleep"],
  ["ToSort", "to-sort"],
  ["Trading", "trading"],
  ["Trade", "trading-trade"],
  ["Plan", "trading-plan"],
  ["TradingDay", "trading-day"],
  ["TradingStats", "trading-stats"],
  ["LogTrade", "trading-log"],
  ["SessionSheet", "trading-session"],
  ["Wind1", "wind-down-habits"],
  ["Wind2", "wind-down-journal"],
  ["Wind3", "wind-down-inbox"],
  ["Wind4", "wind-down-top-3"],
  ["Wind5", "wind-down-bedtime"],
  ["Settings", "settings"],
  ["Appearance", "settings-appearance"],
  ["AccentWheel", "settings-own-accent"],
  ["Notifications", "settings-notifications"],
  ["Calendars", "settings-calendar"],
  ["Integrations", "settings-integrations"],
  ["TokenOnce", "integrations-new-token"],
  ["Activity", "settings-activity"],
  ["SignIn", "settings-sign-in"],
  ["Login", "login"],
  ["ConnectApp", "connect-app"],
];
const PHONE_DARK: [string, string][] = [
  ["TasksTodayDark", "tasks-today"],
  ["TrackPageDark", "track"],
  ["HabitsDark", "habits"],
  ["ClassesDark", "classes"],
  ["SleepDark", "sleep"],
  ["TradingDark", "trading"],
  ["TradeDark", "trading-trade"],
  ["SearchDark", "track-search"],
  ["Wind5Dark", "wind-down-bedtime"],
  ["AppearanceDark", "settings-appearance"],
  ["LoginDark", "login"],
];
const DESKTOP: [string, string][] = [
  ["HabitsDesk", "habits"],
  ["HabitDesk", "habit-detail"],
  ["TasksDesk", "tasks-task-open"],
  ["ClassesDesk", "classes"],
  ["ToSortDesk", "to-sort"],
  ["TradingDesk", "trading"],
  ["TradeDesk", "trading-trade"],
  ["PlanDesk", "trading-plan"],
  ["DayDesk", "trading-day"],
  ["StatsDesk", "trading-stats"],
  ["WindDesk", "wind-down-journal"],
  ["GeneralDesk", "settings"],
  ["IntegrationsDesk", "settings-integrations"],
  ["ActivityDesk", "settings-activity"],
  ["LoginDesk", "login"],
];

function sheet(pairs: [string, string][], project: string, width: number): string {
  const cells = pairs
    .filter(([mockup]) => fs.existsSync(path.join(MOCKUPS, `${mockup}.png`)))
    .map(([mockup, id]) => {
      const images = [path.join(MOCKUPS, `${mockup}.png`), path.join(ROOT, project, `${id}.png`)];
      return `<figure><figcaption>${id}: mockup · app</figcaption>${images
        .map((file) => (fs.existsSync(file) ? `<img width="${width}" src="file://${file}">` : `<b>missing</b>`))
        .join("")}</figure>`;
    })
    .join("");
  return `<!doctype html><meta charset="utf-8"><title>${project}</title>
<style>
body{margin:16px;display:flex;flex-wrap:wrap;gap:20px;font:12px system-ui;background:#888;color:#fff;width:max-content;max-width:2000px}
figure{margin:0;display:flex;gap:6px;flex-wrap:wrap;align-items:flex-start}
figcaption{width:100%}
</style>${cells}`;
}

async function main() {
  if (!fs.existsSync(MOCKUPS)) throw new Error("No mockups in design-exports/lifeos/shots, so there is nothing to compare with.");
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 2040, height: 900 } });
  for (const [name, pairs, project, width] of [
    ["compare-phone-light", PHONE, "iphone-light", 300],
    ["compare-phone-dark", PHONE_DARK, "iphone-dark", 300],
    ["compare-desktop-light", DESKTOP, "desk-light", 980],
  ] as const) {
    const html = path.join(ROOT, `${name}.html`);
    fs.writeFileSync(html, sheet([...pairs], project, width));
    await page.goto(`file://${html}`);
    await page.waitForFunction(() => Array.from(document.images).every((img) => img.complete && img.naturalWidth > 0));
    await page.screenshot({ path: path.join(ROOT, `${name}.png`), fullPage: true });
  }
  await browser.close();
  console.log(`Comparison sheets written to ${path.relative(process.cwd(), ROOT)}/`);
}

main().catch((err: Error) => {
  console.error(err.message);
  process.exit(1);
});
