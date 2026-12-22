import { expect, test } from "@playwright/test";
import { dayFor } from "../../src/lib/day";
import { openNewHabit, openNewTask } from "./helpers";

// The app's day runs until 04:00, so in the small hours "today" is still the day before.
const appToday = () => dayFor(new Date(), 4);

test("habit and task flow", async ({ page }) => {
  await page.goto("/login");
  const nav = page.getByRole("navigation", { name: "Main" });
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  await nav.getByRole("link", { name: "Track" }).click();
  await page.getByRole("main").getByRole("link", { name: /^Habits/ }).click();
  await openNewHabit(page);
  await page.getByLabel("Name").fill("Drink water");
  await page.getByLabel("Emoji").fill("💧");
  await page.getByText("Tick once", { exact: true }).first().click();
  await page.getByRole("button", { name: "Add habit" }).click();
  await expect(page.getByRole("link", { name: /Drink water/ })).toBeVisible();

  await nav.getByRole("link", { name: /^Today/ }).click();
  const tick = page.getByRole("button", { name: "Mark Drink water done" });
  await tick.click();
  await expect(page.getByRole("button", { name: "Mark Drink water not done" })).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(page.getByRole("button", { name: "Mark Drink water not done" })).toHaveAttribute("aria-pressed", "true");

  await expect(page.getByRole("img", { name: "Habits: 1 of 1 done" })).toBeVisible();

  await nav.getByRole("link", { name: "Track" }).click();
  await nav.getByRole("link", { name: /^Tasks/ }).click();
  await nav.getByRole("link", { name: /^Inbox/ }).click();
  await page.waitForURL("**/tasks/inbox");
  await openNewTask(page);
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

test("a task ticked on Today stays in its place and can be reopened", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
  await page.goto("/tasks/today");
  await openNewTask(page);
  const dialog = page.getByRole("dialog", { name: "New task" });
  await dialog.getByLabel("Title").fill("Reopen me");
  await dialog.getByLabel("Due date").fill(appToday());
  await dialog.getByRole("button", { name: "Add task" }).click();
  await expect(dialog).toBeHidden();

  await page.goto("/");
  const top = page.getByRole("region", { name: "Top 3 today" });
  // Whatever was picked before, only this one now.
  await top.getByRole("button", { name: /^(Edit|Choose)$/ }).click();
  const sheet = page.getByRole("dialog", { name: "Today’s Top 3" });
  const picked = sheet.getByRole("checkbox", { checked: true });
  while ((await picked.count()) > 0) await picked.first().click();
  await sheet.getByRole("checkbox", { name: /^Reopen me/ }).click();
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  await top.getByRole("button", { name: "Complete Reopen me" }).click();
  await expect(top.getByRole("button", { name: "Reopen Reopen me" })).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(top.getByText(/^Done \d\d:\d\d$/)).toBeVisible();
  await top.getByRole("button", { name: "Reopen Reopen me" }).click();
  await expect(top.getByRole("button", { name: "Complete Reopen me" })).toBeVisible();
});
