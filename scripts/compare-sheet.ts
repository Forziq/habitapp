// Puts each design mockup next to the matching screenshot, at the same width, in
// screenshots/compare-*.png. Run after `npm run shots`. The mockups live in design-exports/,
// which is not in the repository.
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const MOCKUPS = path.resolve("design-exports/screens");
const ROOT = path.resolve("screenshots");
const SCHEMES = ["light", "dark"] as const;

/** Mockup file → screenshot id. */
const PHONE: [string, string][] = [
  ["01-today--phone-21-40", "today"],
  ["01-today--phone-01-30-past-midnight", "today-past-midnight"],
  ["01-today--phone-day-closed", "today-day-closed"],
  ["02-habits--phone", "habits"],
  ["03-habit-detail--phone", "habit-detail"],
  ["04-tasks--phone-upcoming-one-row-swiped", "tasks-swiped-open"],
  ["05-sheets-dialogs--new-task-sheet", "today-new-task"],
  ["05-sheets-dialogs--new-habit-sheet", "habits-new-habit"],
  ["05-sheets-dialogs--edit-lists-sheet", "tasks-edit-lists"],
  ["05-sheets-dialogs--confirm-delete-undo-toast", "habit-detail-delete"],
  ["06-settings--phone-top", "settings"],
  ["07-integrations-activity--phone-integrations", "settings-integrations"],
  ["07-integrations-activity--phone-new-token-shown-once", "integrations-new-token"],
  ["07-integrations-activity--phone-activity", "settings-activity"],
  ["08-login-states--login-wrong-password", "login"],
];
const DESKTOP: [string, string][] = [
  ["01-today--desktop", "today"],
  ["02-habits--desktop", "habits"],
  ["03-habit-detail--desktop", "habit-detail"],
  ["04-tasks--desktop-upcoming-with-a-task-open", "tasks-task-open"],
  ["05-sheets-dialogs--desktop-new-habit-dialog", "habits-new-habit"],
  ["06-settings--desktop-general", "settings"],
  ["07-integrations-activity--desktop-settings-integrations", "settings-integrations"],
  ["07-integrations-activity--desktop-settings-activity", "settings-activity"],
  ["08-login-states--desktop-login", "login"],
];

function sheet(pairs: [string, string][], scheme: string, project: string, width: number): string {
  const cells = pairs
    .filter(([mockup]) => fs.existsSync(path.join(MOCKUPS, scheme, `${mockup}.png`)))
    .map(([mockup, id]) => {
      const images = [path.join(MOCKUPS, scheme, `${mockup}.png`), path.join(ROOT, project, `${id}.png`)];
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
  if (!fs.existsSync(MOCKUPS)) throw new Error("No mockups in design-exports/screens, so there is nothing to compare with.");
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 2040, height: 900 } });
  for (const scheme of SCHEMES) {
    for (const [kind, pairs, project, width] of [
      ["phone", PHONE, `iphone-${scheme}`, 300],
      ["desktop", DESKTOP, `desk-${scheme}`, 980],
    ] as const) {
      const name = `compare-${kind}-${scheme}`;
      const html = path.join(ROOT, `${name}.html`);
      fs.writeFileSync(html, sheet([...pairs], scheme, project, width));
      await page.goto(`file://${html}`);
      await page.waitForFunction(() => Array.from(document.images).every((img) => img.complete && img.naturalWidth > 0));
      await page.screenshot({ path: path.join(ROOT, `${name}.png`), fullPage: true });
    }
  }
  await browser.close();
  console.log(`Comparison sheets written to ${path.relative(process.cwd(), ROOT)}/`);
}

main().catch((err: Error) => {
  console.error(err.message);
  process.exit(1);
});
