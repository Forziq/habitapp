// Builds screenshots/contact-sheet*.html and renders them to PNG so a whole
// redesign can be reviewed at a glance. Run after `playwright test shots.spec.ts`.
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";
import { inventory } from "../tests/ui/screens";

const ROOT = path.resolve("screenshots");
const SIZES = ["se", "iphone", "max"] as const;
const SCHEMES = ["light", "dark"] as const;
const THUMB_WIDTH = 180;

const projects = SIZES.flatMap((size) => SCHEMES.map((scheme) => `${size}-${scheme}`));

function sheet(columns: string[], dark: boolean | null): string {
  const head = columns.map((c) => `<th>${c}</th>`).join("");
  const rows = inventory
    .map((entry) => {
      const cells = columns
        .map((project) => {
          const file = `${project}/${entry.id}.png`;
          return fs.existsSync(path.join(ROOT, file))
            ? `<td><img src="${file}" loading="eager" decoding="sync" width="${THUMB_WIDTH}" alt="${project} ${entry.id}"></td>`
            : `<td class="missing">missing</td>`;
        })
        .join("");
      return `<tr><th scope="row">${entry.id}</th>${cells}</tr>`;
    })
    .join("");
  const background = dark === null ? "#fff" : dark ? "#111" : "#fff";
  const colour = dark ? "#eee" : "#111";
  return `<!doctype html><meta charset="utf-8"><title>Contact sheet</title>
<style>
body{margin:16px;font:12px -apple-system,system-ui,sans-serif;background:${background};color:${colour}}
table{border-collapse:collapse}
th,td{padding:4px;vertical-align:top;text-align:left}
th[scope=row]{white-space:nowrap;position:sticky;left:0}
img{display:block;border:1px solid #8884;border-radius:6px}
.missing{color:#c00}
</style>
<table><thead><tr><th></th>${head}</tr></thead><tbody>${rows}</tbody></table>`;
}

async function main() {
  const sheets = [
    { name: "contact-sheet", columns: projects, dark: null },
    { name: "contact-sheet-light", columns: SIZES.map((s) => `${s}-light`), dark: false },
    { name: "contact-sheet-dark", columns: SIZES.map((s) => `${s}-dark`), dark: true },
  ];
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  for (const { name, columns, dark } of sheets) {
    const html = path.join(ROOT, `${name}.html`);
    fs.writeFileSync(html, sheet(columns, dark));
    await page.goto(`file://${html}`);
    await page.waitForLoadState("load");
    await page.waitForFunction(() => Array.from(document.images).every((img) => img.complete && img.naturalWidth > 0));
    await page.screenshot({ path: path.join(ROOT, `${name}.png`), fullPage: true });
  }
  await browser.close();
  console.log(`Contact sheets written to ${path.relative(process.cwd(), ROOT)}/`);
}

main().catch((err: Error) => {
  console.error(err.message);
  process.exit(1);
});
