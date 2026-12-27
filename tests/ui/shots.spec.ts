import { test } from "./fixtures";
import { desktopInventory, inventory, screens, showEntry, type ScreenEntry } from "./screens";

const fullPageIds = new Set(screens.map((s) => s.id));

function shoot(entry: ScreenEntry, { fullPage }: { fullPage: boolean }) {
  test(`shot ${entry.id}`, async ({ page }, testInfo) => {
    await showEntry(page, entry);
    // A page's big figure may still be counting up.
    await page.waitForFunction(() => !document.querySelector("[data-counting]"));
    const base = `screenshots/${testInfo.project.name}/${entry.id}`;
    const options = { animations: "disabled", caret: "hide" } as const;
    await page.screenshot({ path: `${base}.png`, ...options });
    if (fullPage) await page.screenshot({ path: `${base}-full.png`, fullPage: true, ...options });
  });
}

test.describe("phone", () => {
  test.skip(({ isMobile }) => !isMobile);
  for (const entry of inventory) shoot(entry, { fullPage: fullPageIds.has(entry.id) });
});

test.describe("desktop", () => {
  test.skip(({ isMobile }) => isMobile);
  for (const entry of desktopInventory) shoot(entry, { fullPage: false });
});
