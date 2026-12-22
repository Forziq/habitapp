import { expect, test, type Page } from "@playwright/test";
import { openNewHabit } from "./helpers";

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
    const opener = page.getByRole("button", { name: /^(New habit|Add a habit)$/ });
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

  test("a confirmation sheet starts with focus on the question, not on a button", async ({ page }) => {
    await signIn(page);
    await page.goto("/habits");
    await openNewHabit(page);
    await page.getByLabel("Name").fill("Sheet check");
    await page.getByRole("button", { name: "Add habit" }).click();
    await page.getByRole("link", { name: /Sheet check/ }).click();
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();

    const confirm = page.getByRole("alertdialog", { name: "Delete Sheet check?" });
    await expect(confirm).toBeVisible();
    await expect(confirm.locator("[tabindex='-1']")).toBeFocused();
    await expect(confirm.getByRole("button", { name: "Cancel" })).toBeVisible();
    await expect(confirm.getByRole("button", { name: "Delete habit" })).toBeVisible();

    // The safe way out keeps the history.
    await confirm.getByRole("button", { name: "Archive instead" }).click();
    await expect(page.getByText("Sheet check archived")).toBeVisible();
    await page.getByRole("button", { name: "More actions" }).click();
    await expect(page.getByRole("menuitem", { name: "Restore" })).toBeVisible();
  });
});
