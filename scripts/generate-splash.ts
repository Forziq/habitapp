// Renders the iOS launch images (apple-touch-startup-image) into public/splash with Playwright's Chromium.
// Run `npx tsx scripts/generate-splash.ts` after changing the mark or the ground.
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const MARK_POINTS = 88;
const OUT = path.resolve("public/splash");

/** Portrait sizes in points and device pixel ratio. */
const DEVICES = [
  { name: "se", width: 375, height: 667, ratio: 2 },
  { name: "iphone-15", width: 390, height: 844, ratio: 3 },
  { name: "iphone-16", width: 393, height: 852, ratio: 3 },
  { name: "iphone-16-pro", width: 402, height: 874, ratio: 3 },
  { name: "iphone-16-plus", width: 430, height: 932, ratio: 3 },
  { name: "iphone-16-pro-max", width: 440, height: 956, ratio: 3 },
] as const;

const SCHEMES = [
  { name: "light", background: "#edf0f6", ink: "#0b1222" },
  { name: "dark", background: "#070a12", ink: "#e8eef8" },
] as const;

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  for (const device of DEVICES) {
    const page = await browser.newPage({
      viewport: { width: device.width, height: device.height },
      deviceScaleFactor: device.ratio,
    });
    for (const scheme of SCHEMES) {
      await page.setContent(
        `<body style="margin:0;height:100vh;display:grid;place-items:center;background:${scheme.background}">
           <svg width="${MARK_POINTS}" height="${MARK_POINTS}" viewBox="0 0 26 26" fill="${scheme.ink}">
             <rect x="7" y="2" width="16" height="12" rx="4" opacity=".2"/><rect x="5" y="6" width="16" height="12" rx="4" opacity=".45"/><rect x="3" y="10" width="16" height="12" rx="4"/>
             <circle cx="15" cy="16" r="2" fill="${scheme.background}"/>
           </svg>
         </body>`,
      );
      await page.screenshot({ path: path.join(OUT, `${device.name}-${scheme.name}.png`) });
    }
    await page.close();
  }
  await browser.close();
  console.log(`Splash images written to ${path.relative(process.cwd(), OUT)}/`);
}

main().catch((error: Error) => {
  console.error(error.message);
  process.exit(1);
});
