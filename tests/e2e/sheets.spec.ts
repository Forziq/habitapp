import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
}

test.describe("sheets", () => {
  test("Esc closes a sheet, focus returns to the opener and Tab stays inside", async ({ page }) => {
    await signIn(page);
    await page.goto("/habits");
    const opener = page.getByRole("button", { name: "New habit" });
    await opener.click();
    const dialog = page.getByRole("dialog", { name: "New habit" });
    await expect(dialog).toBeVisible();

    for (let i = 0; i < 25; i++) {
      await page.keyboard.press("Tab");
      // Focus may leave to the browser's own UI (body), but never lands on the inert page behind.
      const inside = await dialog.evaluate((el) => el.contains(document.activeElement) || document.activeElement === document.body);
      expect(inside).toBe(true);
    }

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
  });

  test("a confirmation sheet starts with focus on Cancel", async ({ page }) => {
    await signIn(page);
    await page.goto("/habits");
    await page.getByRole("button", { name: "New habit" }).click();
    await page.getByLabel("Name").fill("Sheet check");
    await page.getByRole("button", { name: "Save" }).click();
    await page.getByRole("link", { name: /Sheet check/ }).click();
    await page.getByRole("button", { name: "Delete habit" }).click();

    const confirm = page.getByRole("alertdialog", { name: "Delete habit" });
    await expect(confirm).toBeVisible();
    await expect(confirm.getByRole("button", { name: "Cancel" })).toBeFocused();
    await expect(confirm.getByRole("button", { name: "Delete habit" })).toBeVisible();
  });
});
