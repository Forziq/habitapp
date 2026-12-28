import { expect, test, type Page } from "@playwright/test";
import { openNewHabit } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
});

async function remove(page: Page, name: string) {
  await page.goto("/habits");
  await page.getByRole("link", { name: new RegExp(name) }).filter({ visible: true }).first().click();
  await page.waitForURL(/\/habits\/\d+$/);
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: /^Delete/ }).click();
  await page.waitForURL("**/habits");
}

test("two habits share a streak: one tick is enough, and the other can still be ticked", async ({ page }) => {
  await page.goto("/habits");
  await openNewHabit(page);
  const form = page.getByRole("dialog", { name: "New habit" });
  await form.getByLabel("Name").fill("E2E trading");
  await form.getByRole("button", { name: "Add habit" }).click();
  await expect(form).toBeHidden();
  await openNewHabit(page);
  await form.getByLabel("Name").fill("E2E side project");
  await form.getByLabel("Shares its streak with").selectOption({ label: "E2E trading" });
  // Only a daily habit that is ticked once can share one.
  await form.getByText("Times a week").click();
  await expect(form.getByLabel("Shares its streak with")).toHaveCount(0);
  await form.getByText("Every day", { exact: true }).first().click();
  await expect(form.getByLabel("Shares its streak with")).toHaveValue(/\d+/);
  await form.getByRole("button", { name: "Add habit" }).click();
  await expect(form).toBeHidden();

  await page.goto("/");
  const habits = page.getByRole("region", { name: "Habits" });
  const row = (name: string) => habits.getByRole("listitem").filter({ hasText: name });
  const ring = habits.getByRole("img", { name: /^Habits: \d+ of \d+ done$/ });
  const [done, due] = (await ring.getAttribute("aria-label"))!.match(/\d+/g)!.map(Number);
  await page.getByRole("button", { name: "Mark E2E side project done" }).click();
  await expect(row("E2E trading")).toContainText("Not needed today");
  await expect(row("E2E side project")).toContainText("1-day shared streak");
  await expect(habits.getByRole("img", { name: `Habits: ${done + 1} of ${due} done` })).toBeVisible();
  await page.reload();
  await expect(row("E2E trading")).toContainText("Not needed today");

  await page.getByRole("button", { name: "Mark E2E trading done" }).click();
  await expect(row("E2E trading")).toContainText("1-day shared streak");
  await expect(habits.getByRole("img", { name: `Habits: ${done + 1} of ${due} done` })).toBeVisible();

  await row("E2E trading").getByRole("link").click();
  await page.waitForURL(/\/habits\/\d+$/);
  await expect(page.getByRole("region", { name: "Details" }).getByRole("link", { name: "E2E side project" })).toBeVisible();

  // The other specs count the habits, so these go.
  await remove(page, "E2E trading");
  await remove(page, "E2E side project");
});

test("a paused habit can still be ticked off, and its streak goes up", async ({ page }) => {
  await page.goto("/habits");
  await openNewHabit(page);
  const form = page.getByRole("dialog", { name: "New habit" });
  await form.getByLabel("Name").fill("E2E paused");
  await form.getByRole("button", { name: "Add habit" }).click();
  await expect(form).toBeHidden();

  const row = page.getByRole("list", { name: "Habits" }).getByRole("listitem").filter({ hasText: "E2E paused" });
  await row.getByRole("link").click();
  await page.waitForURL(/\/habits\/\d+$/);
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Pause until…" }).click();
  await page.getByRole("dialog", { name: "Pause E2E paused" }).getByRole("button", { name: "Pause E2E paused" }).click();
  await expect(page.getByText(/^Paused until /)).toBeVisible();
  const today = page.getByRole("region", { name: "Today" });
  await today.getByRole("button", { name: /^Mark E2E paused done/ }).click();
  await expect(today).toContainText("Done today");

  await page.goto("/habits");
  await expect(row).toContainText(/Paused until .* · 1 day/);
  await expect(row).toContainText("Done");

  await remove(page, "E2E paused");
});
