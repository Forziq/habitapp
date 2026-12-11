import { expect, test } from "@playwright/test";

function dublinToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Dublin" }).format(new Date());
}

test("habit and task flow", async ({ page }) => {
  await page.goto("/login");
  const nav = page.getByRole("navigation", { name: "Main" });
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  await nav.getByRole("link", { name: "Habits", exact: true }).click();
  await page.getByRole("button", { name: "New habit" }).click();
  await page.getByLabel("Name").fill("Drink water");
  await page.getByText("Tick", { exact: true }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: /Drink water/ })).toBeVisible();

  await nav.getByRole("link", { name: "Today", exact: true }).click();
  const tick = page.getByRole("button", { name: "Mark Drink water done" });
  await tick.click();
  await expect(page.getByRole("button", { name: "Mark Drink water not done" })).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(page.getByRole("button", { name: "Mark Drink water not done" })).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: "Add task" }).click();
  const todayDialog = page.getByRole("dialog", { name: "New task" });
  await todayDialog.getByLabel("Title").fill("Call mum");
  await todayDialog.getByRole("button", { name: "Add task" }).click();
  await expect(page.getByText("Call mum")).toBeVisible();

  await nav.getByRole("link", { name: "Tasks", exact: true }).click();
  await page.getByRole("button", { name: "Add task" }).click();
  const dialog = page.getByRole("dialog", { name: "New task" });
  await dialog.getByLabel("Title").fill("Buy milk");
  await dialog.getByLabel("Due date").fill(dublinToday());
  await dialog.getByRole("button", { name: "Add task" }).click();
  await expect(page.getByRole("button", { name: "Buy milk" })).toBeVisible();

  await page.getByRole("checkbox", { name: "Complete Buy milk" }).click();
  await page.getByRole("button", { name: "Completed (1)" }).click();
  await page.getByRole("button", { name: /Buy milk/ }).click();
  await page.getByRole("button", { name: "Delete task" }).click();
  await expect(page.getByText("Task deleted")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: /Buy milk/ })).toBeVisible();
});
