import { expect, test } from "@playwright/test";
import { dayFor } from "../../src/lib/day";

// The app's day runs until 04:00, so in the small hours "today" is still the day before.
const appToday = () => dayFor(new Date(), 4);

test("habit and task flow", async ({ page }) => {
  await page.goto("/login");
  const nav = page.getByRole("navigation", { name: "Main" });
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  await nav.getByRole("link", { name: /^Habits/ }).click();
  await page.getByRole("button", { name: "New habit" }).click();
  await page.getByLabel("Name").fill("Drink water");
  await page.getByLabel("Emoji").fill("💧");
  await page.getByText("Tick once", { exact: true }).first().click();
  await page.getByRole("button", { name: "Add habit" }).click();
  await expect(page.getByRole("link", { name: /Drink water/ })).toBeVisible();

  await nav.getByRole("link", { name: /^Today/ }).click();
  const tick = page.getByRole("button", { name: "Mark Drink water done" });
  // The emoji waits in the ring until the tick covers it.
  await expect(tick).toContainText("💧");
  await tick.click();
  await expect(page.getByRole("button", { name: "Mark Drink water not done" })).not.toContainText("💧");
  await expect(page.getByRole("button", { name: "Mark Drink water not done" })).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(page.getByRole("button", { name: "Mark Drink water not done" })).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: "Add task" }).click();
  const todayDialog = page.getByRole("dialog", { name: "New task" });
  await todayDialog.getByLabel("Title").fill("Call mum");
  await todayDialog.getByRole("button", { name: "Add task" }).click();
  await expect(page.getByRole("checkbox", { name: "Complete Call mum" })).toBeVisible();

  await nav.getByRole("link", { name: /^Inbox/ }).click();
  await page.getByRole("button", { name: "Add task" }).click();
  const dialog = page.getByRole("dialog", { name: "New task" });
  await dialog.getByLabel("Title").fill("Buy milk");
  await dialog.getByLabel("Due date").fill(appToday());
  await dialog.getByRole("button", { name: "Add task" }).click();
  await expect(page.getByRole("button", { name: "Buy milk" })).toBeVisible();

  await page.getByRole("checkbox", { name: "Complete Buy milk" }).click();
  await expect(page.getByText("Task done")).toBeVisible();
  // The row stays, struck through, for a moment before it joins the completed ones.
  await expect(page.getByRole("checkbox", { name: "Reopen Buy milk" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Reopen Buy milk" })).toBeHidden();
  await page.getByRole("button", { name: /^Completed/ }).click();
  await page.getByRole("button", { name: /^Buy milk/ }).click();
  await page.getByRole("complementary", { name: "Edit task" }).getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Task deleted")).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Buy milk/ })).toBeVisible();
});

test("Undo brings back a task completed on Today", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Add task" }).click();
  const dialog = page.getByRole("dialog", { name: "New task" });
  await dialog.getByLabel("Title").fill("Undo me");
  await dialog.getByRole("button", { name: "Add task" }).click();

  await page.getByRole("checkbox", { name: "Complete Undo me" }).click();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "Complete Undo me" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("checkbox", { name: "Complete Undo me" })).toBeVisible();
});
