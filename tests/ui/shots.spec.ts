import { test } from "./fixtures";
import { inventory, screens, showEntry } from "./screens";

const fullPageIds = new Set(screens.map((s) => s.id));

for (const entry of inventory) {
  test(`shot ${entry.id}`, async ({ page }, testInfo) => {
    await showEntry(page, entry);
    const base = `screenshots/${testInfo.project.name}/${entry.id}`;
    const options = { animations: "disabled", caret: "hide" } as const;
    await page.screenshot({ path: `${base}.png`, ...options });
    if (fullPageIds.has(entry.id)) {
      await page.screenshot({ path: `${base}-full.png`, fullPage: true, ...options });
    }
  });
}
