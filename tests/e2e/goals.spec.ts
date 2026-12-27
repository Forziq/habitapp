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

test("a goal over three years is made of steps and holds a year's goal", async ({ page }) => {
  await page.goto("/grow");
  await page.getByRole("button", { name: "Add a goal" }).filter({ visible: true }).first().click();
  const sheet = page.getByRole("dialog", { name: "Add a goal" });
  await sheet.getByLabel("Goal", { exact: true }).fill("Move abroad");
  await sheet.getByLabel("For").selectOption({ label: "A year or more" });
  await sheet.getByLabel("Fills itself from").selectOption({ label: "Its own steps" });
  const year = Number(await sheet.getByLabel("From", { exact: true }).inputValue().then((month) => month.slice(0, 4)));
  await sheet.getByLabel("Year", { exact: true }).selectOption(String(year + 3));
  await expect(sheet.getByLabel("Days done")).toHaveCount(0);
  await sheet.getByRole("button", { name: "Save" }).click();
  await page.waitForURL(/\/grow\/goals\/\d+$/);
  await expect(page.getByRole("heading", { level: 1, name: "Move abroad" })).toBeVisible();

  const field = page.getByRole("textbox", { name: "Add a step" });
  for (const name of ["Get the passport", "Find a flat"]) {
    await field.fill(name);
    await field.press("Enter");
    await expect(page.getByRole("list", { name: "Steps" }).getByText(name)).toBeVisible();
  }
  await page.getByRole("region", { name: "Next step" }).getByRole("checkbox", { name: "Get the passport" }).click();
  await expect(page.getByRole("region", { name: "Next step" })).toContainText("Find a flat");
  await expect(page.getByRole("img", { name: "Move abroad, 1 of 2 steps" })).toBeVisible();

  await page.getByRole("region", { name: "Part of this" }).getByRole("button", { name: "Add a goal" }).click();
  await sheet.getByLabel("Goal", { exact: true }).fill("Train every week");
  await sheet.getByLabel("For").selectOption(String(year + 1));
  await sheet.getByLabel("Fills itself from").selectOption({ label: "Workout weeks" });
  await sheet.getByLabel("Weeks", { exact: true }).fill("40");
  await expect(sheet.getByLabel("Part of").locator("option:checked")).toContainText("Move abroad");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Train every week" })).toBeVisible();
  await expect(page.getByText("part of Move abroad")).toBeVisible();

  await page.goto("/grow");
  const row = page.getByRole("region", { name: "Long term" }).getByRole("link", { name: /^Move abroad/ });
  await expect(row).toContainText("1/3");
  await expect(row).toContainText("Next: Find a flat");
});
