import { expect, test, type Page } from "@playwright/test";

function dublinToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Dublin" }).format(new Date());
}

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
}

async function addTask(page: Page, title: string, dueDate?: string) {
  await page.getByRole("button", { name: "Add task" }).click();
  const dialog = page.getByRole("dialog", { name: "New task" });
  await dialog.getByLabel("Title").fill(title);
  if (dueDate) await dialog.getByLabel("Due date").fill(dueDate);
  await dialog.getByRole("button", { name: "Add task" }).click();
  await expect(dialog).toBeHidden();
}

test("Move to tomorrow in the Edit task sheet shows Undo and the task leaves Today", async ({ page }) => {
  await signIn(page);
  await page.goto("/tasks/inbox");
  await addTask(page, "Snooze me", dublinToday());

  await page.goto("/tasks/today");
  await page.getByRole("button", { name: /Snooze me/ }).click();
  await page.getByRole("dialog", { name: "Edit task" }).getByRole("button", { name: "Move to tomorrow" }).click();

  await expect(page.getByText("Moved to tomorrow")).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Snooze me/ })).toBeHidden();
});

test("Reorder mode moves a habit up and the order survives a reload", async ({ page }) => {
  await signIn(page);
  await page.goto("/habits");
  for (const name of ["Reorder first", "Reorder second"]) {
    await page.getByRole("button", { name: "New habit" }).click();
    await page.getByLabel("Name").fill(name);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("link", { name: new RegExp(name) })).toBeVisible();
  }

  const order = async () =>
    (await page.getByRole("link", { name: /Reorder (first|second)/ }).allTextContents()).map((text) =>
      text.includes("first") ? "first" : "second",
    );
  expect(await order()).toEqual(["first", "second"]);

  await page.getByRole("button", { name: "Reorder" }).click();
  await page.getByRole("button", { name: "Move Reorder second up" }).click();
  await expect.poll(order).toEqual(["second", "first"]);

  await page.reload();
  expect(await order()).toEqual(["second", "first"]);
});

test("the Inbox chip counts its open tasks", async ({ page }) => {
  await signIn(page);
  await page.goto("/tasks/inbox");
  const inbox = page.getByRole("navigation", { name: "Task views" }).getByRole("link", { name: /^Inbox/ });
  const before = Number(((await inbox.textContent()) ?? "").replace(/\D/g, "") || "0");

  await addTask(page, "Count me");
  await expect(inbox).toHaveText(new RegExp(`^Inbox\\s*${before + 1}$`));
});
