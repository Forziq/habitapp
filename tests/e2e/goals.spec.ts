import { expect, test } from "@playwright/test";
import { openNewTask } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
});

test("a month's goal fills itself from a task, and is on Today", async ({ page }) => {
  await page.goto("/tasks/inbox");
  await openNewTask(page);
  const task = page.getByRole("dialog", { name: "New task" });
  await task.getByLabel("Title").fill("Book the theory test");
  await task.getByRole("button", { name: "Add task" }).click();
  await expect(task).toBeHidden();

  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Grow" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Goals" })).toBeVisible();
  await page.getByRole("button", { name: "Add a goal" }).click();
  const sheet = page.getByRole("dialog", { name: "Add a goal" });
  await sheet.getByLabel("Goal", { exact: true }).fill("Learn to drive");
  await sheet.getByLabel("Fills itself from").selectOption("Tasks");
  await expect(sheet.getByLabel("Days done")).toBeHidden();
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet.getByRole("alert")).toContainText("Choose at least one");
  await sheet.getByRole("checkbox", { name: /^Book the theory test/ }).click();
  await sheet.getByRole("button", { name: "Save" }).click();

  // It's on Today, and its next step can be ticked on its own page.
  await expect(page.getByRole("link", { name: /Learn to drive/ })).toBeVisible();
  await page.goto("/");
  await page.getByRole("link", { name: /^This month’s goal Learn to drive/ }).click();
  await page.waitForURL(/\/grow\/goals\/\d+$/);
  await expect(page.getByRole("img", { name: "Learn to drive, 0 of 1" })).toBeVisible();
  await page.getByRole("button", { name: "Complete Book the theory test" }).click();
  await expect(page.getByRole("img", { name: "Learn to drive, 1 of 1" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Next step" })).toBeHidden();
  await expect(page.getByRole("region", { name: "Log" })).toContainText("Book the theory test");

  // Another kind of source needs a target of its own.
  await page.getByRole("button", { name: "Edit the goal" }).click();
  const edit = page.getByRole("dialog", { name: "Edit goal" });
  await edit.getByLabel("Fills itself from").selectOption("Money saved");
  await edit.getByLabel(/^To save/).fill("250");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toBeHidden();
  await expect(page.getByText(/ of €250$/)).toBeVisible();

  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Delete the goal" }).click();
  await page.waitForURL("**/grow");
  await expect(page.getByRole("link", { name: /Learn to drive/ })).toBeHidden();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByRole("link", { name: /Learn to drive/ })).toBeVisible();
});

test("Body is in Track, and says how to fill it while it's empty", async ({ page }) => {
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Track" }).click();
  await page.getByRole("main").getByRole("link", { name: /^Body/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Body" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Set it up" }).or(page.getByRole("region", { name: /^Sleep, this week/ }))).toBeVisible();
});
