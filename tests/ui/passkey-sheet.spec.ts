import { expect, test } from "./fixtures";

// Regression for the iOS bug where the passkey name sheet opened below the fold.
// Runs on every iPhone size in the UI config; the session cookie comes from the
// fixture because Linux WebKit drops the Secure login cookie on http://localhost.
test("the passkey sheet sits fully inside the viewport", async ({ page }) => {
  await page.goto("/settings/sign-in");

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
