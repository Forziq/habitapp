import { expect, test } from "@playwright/test";
import { openNewHabit, openNewTask } from "./helpers";

const phone = { width: 390, height: 844 };

test("the wind-down: a habit, three lines, the inbox, tomorrow's Top 3 and bedtime", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();

  await page.goto("/habits");
  await openNewHabit(page);
  await page.getByLabel("Name").fill("Evening stretch");
  await page.getByRole("button", { name: "Add habit" }).click();
  await expect(page.getByRole("link", { name: /Evening stretch/ })).toBeVisible();
  await page.goto("/tasks/inbox");
  await openNewTask(page);
  const task = page.getByRole("dialog", { name: "New task" });
  await task.getByLabel("Title").fill("Start the lab report");
  await task.getByRole("button", { name: "Add task" }).click();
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

  await expect(page.getByRole("heading", { name: "Three lines about today" })).toBeVisible();
  await page.getByLabel("What went well").fill("Finished the reading");
  await page.getByLabel("For tomorrow").fill("Gym first");
  await next.click();

  await expect(page.getByRole("heading", { name: "Where does this go?" })).toBeVisible();
  // One note at a time, the one that has waited longest first.
  const note = page.getByText("Buy blue tack");
  const toBrain = async () => {
    await page.getByRole("button", { name: "Brain" }).click();
    await page.getByRole("dialog", { name: "What is it?" }).getByRole("button", { name: /^Idea/ }).click();
    await expect(page.getByRole("dialog", { name: "What is it?" })).toBeHidden();
  };
  await expect(async () => {
    if (!(await note.isVisible())) await toBrain();
    await expect(note).toBeVisible({ timeout: 1000 });
  }).toPass();
  await toBrain();
  await expect(note).toBeHidden();
  await next.click();

  await page.getByRole("checkbox", { name: /Start the lab report/ }).click();
  await next.click();

  await expect(page.getByRole("heading", { name: "Up at" })).toBeVisible();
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
