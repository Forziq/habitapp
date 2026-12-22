import { expect, test, type Page } from "@playwright/test";
import { openNewTask } from "./helpers";

const phone = { width: 390, height: 844 };

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
});

async function capture(page: Page, text: string) {
  await page.getByRole("button", { name: "Capture", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Capture" });
  await sheet.getByRole("textbox").fill(text);
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText("Saved to Inbox")).toBeVisible();
}

const item = (page: Page, text: string) => page.getByRole("list", { name: "To sort" }).getByRole("listitem").filter({ hasText: text });

test("capture from +, find it under Track → To sort, and sort it to a task", async ({ page }) => {
  await capture(page, "Email the landlord about the boiler");

  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Track" }).click();
  await page.getByRole("link", { name: /^To sort/ }).click();
  await expect(page).toHaveURL(/\/inbox$/);
  await item(page, "Email the landlord").getByRole("button", { name: "To task" }).click();
  await expect(page.getByText("Added task “Email the landlord about the boiler”")).toBeVisible();
  await expect(item(page, "Email the landlord")).toHaveCount(0);

  await page.goto("/tasks/inbox");
  await expect(page.getByRole("button", { name: /^Email the landlord about the boiler/ })).toBeVisible();
});

test("Delete hides an item and Undo brings it back", async ({ page }) => {
  await capture(page, "Delete me then undo");
  await page.goto("/inbox");
  await item(page, "Delete me then undo").getByRole("button", { name: "Delete" }).click();
  await expect(item(page, "Delete me then undo")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(item(page, "Delete me then undo")).toBeVisible();
});

test("picked items queue for Claude and can be cancelled", async ({ page }) => {
  await capture(page, "Sort me with Claude");
  await page.goto("/inbox");
  await page.getByRole("button", { name: "Pick" }).click();
  await item(page, "Sort me with Claude").getByRole("checkbox").check({ force: true });
  await page.getByRole("button", { name: "Queue 1 for Claude" }).click();
  const queued = page.getByRole("list", { name: "Queued" }).getByRole("listitem").filter({ hasText: "Sort me with Claude" });
  await expect(queued).toContainText("Queued for Claude");
  await expect(item(page, "Sort me with Claude")).toHaveCount(0);

  await queued.getByRole("button", { name: "Cancel" }).click();
  await expect(queued).toHaveCount(0);
  await expect(item(page, "Sort me with Claude")).toBeVisible();
});

test("Ask Claude to split queues the task, marks its row, and Cancel takes it back", async ({ page }) => {
  await page.goto("/tasks/inbox");
  await openNewTask(page);
  const create = page.getByRole("dialog", { name: "New task" });
  await create.getByLabel("Title").fill("Plan the move");
  await create.getByRole("button", { name: "Add task" }).click();
  await expect(create).toBeHidden();

  await page.getByRole("button", { name: /^Plan the move/ }).click();
  const edit = page.getByRole("dialog", { name: "Edit task" });
  await edit.getByRole("button", { name: "Ask Claude to split" }).click();
  await expect(edit.getByText("Queued for Claude")).toBeVisible();
  await edit.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("button", { name: /^Plan the move/ })).toContainText("Queued for Claude");

  await page.getByRole("button", { name: /^Plan the move/ }).click();
  await edit.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(edit.getByRole("button", { name: "Ask Claude to split" })).toBeVisible();
});
