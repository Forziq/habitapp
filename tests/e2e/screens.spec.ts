import { expect, test, type Page } from "@playwright/test";
import { addDays, dayFor } from "../../src/lib/day";

// The app's day runs until 04:00, so in the small hours "today" is still the day before.
const appToday = () => dayFor(new Date(), 4);

const phone = { width: 390, height: 844 };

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
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(dialog).toBeHidden();
}

test("Move to tomorrow in the Edit task sheet shows Undo and the task leaves Today", async ({ page }) => {
  await page.setViewportSize(phone);
  await signIn(page);
  await page.goto("/tasks/inbox");
  await addTask(page, "Snooze me", appToday());

  await page.goto("/tasks/today");
  await page.getByRole("button", { name: /Snooze me/ }).click();
  await page.getByRole("dialog", { name: "Edit task" }).getByRole("button", { name: "Move to tomorrow" }).click();

  await expect(page.getByText("Moved to tomorrow")).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Snooze me/ })).toBeHidden();
});

test("Reorder mode moves a habit up and the order survives a reload", async ({ page }) => {
  await page.setViewportSize(phone);
  await signIn(page);
  await page.goto("/habits");
  for (const name of ["Reorder first", "Reorder second"]) {
    await page.getByRole("button", { name: "New habit" }).click();
    await page.getByLabel("Name").fill(name);
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByRole("link", { name: new RegExp(name) })).toBeVisible();
  }

  const order = async () =>
    (await page.getByRole("link", { name: /Reorder (first|second)/ }).allTextContents()).map((text) =>
      text.includes("first") ? "first" : "second",
    );
  expect(await order()).toEqual(["first", "second"]);

  await page.getByRole("button", { name: "Reorder", exact: true }).click();
  await page.getByRole("button", { name: "Move Reorder second up" }).click();
  await expect.poll(order).toEqual(["second", "first"]);

  await page.reload();
  expect(await order()).toEqual(["second", "first"]);
});

test("the Inbox chip counts its open tasks", async ({ page }) => {
  await page.setViewportSize(phone);
  await signIn(page);
  await page.goto("/tasks/inbox");
  const inbox = page.getByRole("navigation", { name: "Task views" }).getByRole("link", { name: /^Inbox/ });
  const before = Number(((await inbox.textContent()) ?? "").replace(/\D/g, "") || "0");

  await addTask(page, "Count me");
  await expect(inbox).toHaveText(new RegExp(`^Inbox\\s*${before + 1}`));
});

test("appearance settings apply at once and survive a reload", async ({ page }) => {
  await signIn(page);
  await page.goto("/settings");
  const html = page.locator("html");
  const accent = () => html.evaluate((el) => getComputedStyle(el).getPropertyValue("--accent"));
  const before = await accent();

  await page.getByText("Dark", { exact: true }).click();
  await page.getByText("True black", { exact: true }).click();
  await page.getByText("Calm", { exact: true }).click();
  await page.getByRole("radio", { name: "Violet" }).click();
  for (const reload of [false, true]) {
    if (reload) {
      await page.waitForLoadState("networkidle");
      await page.reload();
    }
    await expect(html).toHaveAttribute("data-theme", "dark");
    await expect(html).toHaveAttribute("data-dark", "black");
    await expect(html).toHaveAttribute("data-motion", "calm");
    expect(await accent()).not.toBe(before);
  }

  await page.getByText("Sunday", { exact: true }).click();
  await expect(page.getByRole("radio", { name: "Sunday" })).toBeChecked();
});

test("a day that was missed can be ticked afterwards", async ({ page }) => {
  await signIn(page);
  await page.goto("/habits");
  await page.getByRole("button", { name: "New habit" }).click();
  await page.getByLabel("Name").fill("Fix a day");
  await page.getByRole("button", { name: "Add habit" }).click();
  await page.getByRole("link", { name: /^Fix a day/ }).click();
  await page.getByRole("button", { name: "Change a past day" }).click();
  const dialog = page.getByRole("dialog", { name: "Change a day" });
  await dialog.getByLabel("Day").fill(addDays(appToday(), -1));
  await dialog.getByText("Yes", { exact: true }).click();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("1 full days")).toBeVisible();
});

test("Enter in search adds a task when nothing matches", async ({ page }) => {
  await signIn(page);
  await page.getByRole("button", { name: /Search or add/ }).click();
  await page.getByRole("combobox").fill("Nothing called this");
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.waitForTimeout(400); // until the search has come back empty
  await page.keyboard.press("Enter");
  await expect(page.getByText("Added to the Inbox")).toBeVisible();
  await page.goto("/tasks/inbox");
  await expect(page.getByRole("button", { name: /^Nothing called this/ })).toBeVisible();
});
