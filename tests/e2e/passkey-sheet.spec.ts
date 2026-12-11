import { expect, test } from "@playwright/test";

const PHONES = [
  { name: "iPhone SE", width: 375, height: 667 },
  { name: "iPhone Pro Max", width: 440, height: 956 },
];

for (const phone of PHONES) {
  test(`the passkey sheet sits fully inside the viewport on ${phone.name}`, async ({ page }) => {
    await page.setViewportSize({ width: phone.width, height: phone.height });
    await page.goto("/login");
    await page.getByLabel("Password").fill("e2e-test-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
    await page.goto("/settings");

    const add = page.getByRole("button", { name: "Add a passkey" });
    await add.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await add.click();

    const dialog = page.getByRole("dialog", { name: "Add a passkey" });
    await expect(dialog).toBeVisible();
    const panel = dialog.locator("[data-sheet-panel]");
    await expect(panel).toBeVisible();
    await page.waitForTimeout(500); // let the slide-in finish

    const viewport = await page.evaluate(() => ({
      height: window.visualViewport?.height ?? window.innerHeight,
      width: window.visualViewport?.width ?? window.innerWidth,
    }));
    for (const target of [dialog, panel, dialog.getByLabel("Passkey name"), dialog.getByRole("button", { name: "Continue" })]) {
      const box = await target.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height + 1);
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 1);
    }
  });
}
