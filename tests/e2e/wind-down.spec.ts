import { expect, test } from "@playwright/test";

const phone = { width: 390, height: 844 };

test("the wind-down: a habit, three lines, the inbox, tomorrow's Top 3 and bedtime", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();

  await page.goto("/habits");
  await page.getByRole("button", { name: "New habit" }).click();
  await page.getByLabel("Name").fill("Evening stretch");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("link", { name: /Evening stretch/ })).toBeVisible();
  await page.goto("/tasks/inbox");
  await page.getByRole("button", { name: "Add task" }).click();
  const task = page.getByRole("dialog", { name: "New task" });
  await task.getByLabel("Title").fill("Start the lab report");
  await task.getByRole("button", { name: "Add", exact: true }).click();
  await expect(task).toBeHidden();
  await page.getByRole("button", { name: "Capture", exact: true }).click();
  const capture = page.getByRole("dialog", { name: "Capture" });
  await capture.getByRole("textbox").fill("Buy blue tack");
  await capture.getByRole("button", { name: "Save" }).click();
  await expect(capture).toBeHidden();

  await page.goto("/wind-down");
  const next = page.getByRole("button", { name: "Next", exact: true });
  await page.getByRole("button", { name: "Mark Evening stretch done" }).click();
  await expect(page.getByRole("button", { name: "Mark Evening stretch not done" })).toBeVisible();
  await next.click();

  await expect(page.getByRole("heading", { name: "Three lines" })).toBeVisible();
  await page.getByLabel("What went well").fill("Finished the reading");
  await page.getByLabel("One thing for tomorrow").fill("Gym first");
  await next.click();

  await expect(page.getByRole("heading", { name: "Sort the inbox" })).toBeVisible();
  const note = page.getByRole("list", { name: "To sort" }).getByRole("listitem").filter({ hasText: "Buy blue tack" });
  await note.getByRole("button", { name: "Brain" }).click();
  await expect(note).toHaveCount(0);
  await next.click();

  await page.getByRole("checkbox", { name: /Start the lab report/ }).click();
  await next.click();

  await expect(page.getByRole("heading", { name: "Bedtime" })).toBeVisible();
  await page.getByRole("button", { name: "Good night" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("link", { name: /^Wind down/ })).toHaveCount(0);

  // It was all kept.
  await page.goto("/wind-down");
  await page.getByRole("button", { name: "Skip" }).click();
  await expect(page.getByLabel("What went well")).toHaveValue("Finished the reading");
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "Skip" }).click();
  await expect(page.getByRole("checkbox", { name: /Start the lab report/ })).toBeChecked();
});
