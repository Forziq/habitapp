import { expect, test, type Locator, type Page } from "@playwright/test";
import { ACCENT_PALETTE, accentShades } from "../../src/lib/accent";
import { addDays, dayFor } from "../../src/lib/day";
import { openNewHabit, openNewTask } from "./helpers";

// The app's day runs until 04:00, so in the small hours "today" is still the day before.
const appToday = () => dayFor(new Date(), 4);

const phone = { width: 390, height: 844 };
const violet = ACCENT_PALETTE.find(({ name }) => name === "Violet")!.light;

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
}

async function addTask(page: Page, title: string, dueDate?: string) {
  await openNewTask(page);
  const dialog = page.getByRole("dialog", { name: "New task" });
  await dialog.getByLabel("Title").fill(title);
  if (dueDate) await dialog.getByLabel("Due date").fill(dueDate);
  await dialog.getByRole("button", { name: "Add task" }).click();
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
    await openNewHabit(page);
    await page.getByLabel("Name").fill(name);
    await page.getByRole("button", { name: "Add habit" }).click();
    await expect(page.getByRole("link", { name: new RegExp(name) })).toBeVisible();
  }

  const order = async () =>
    (await page.getByRole("listitem").filter({ hasText: /Reorder (first|second)/ }).filter({ visible: true }).allTextContents()).map((text) =>
      text.includes("first") ? "first" : "second",
    );
  expect(await order()).toEqual(["first", "second"]);

  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Reorder" }).click();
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
  await page.goto("/settings/appearance");
  const html = page.locator("html");
  const accent = () => html.evaluate((el) => getComputedStyle(el).getPropertyValue("--accent"));
  /** Clicks and waits for the save to be answered, so a reload can't cut it off. */
  const choose = async (option: Locator) => {
    await Promise.all([page.waitForResponse((response) => response.request().method() === "POST"), option.click()]);
  };

  await choose(page.getByRole("radio", { name: "Dark", exact: true }));
  await choose(page.getByRole("radio", { name: "True black" }));
  await choose(page.getByText("Calm", { exact: true }));
  await choose(page.getByRole("radio", { name: "Violet" }));
  for (const reload of [false, true]) {
    if (reload) await page.reload();
    await expect(html).toHaveAttribute("data-theme", "dark");
    await expect(html).toHaveAttribute("data-dark", "black");
    await expect(html).toHaveAttribute("data-motion", "calm");
    expect(await accent()).toBe(accentShades(violet).dark.accent);
  }

  await page.goto("/settings");
  await choose(page.getByText("Sunday", { exact: true }));
  await page.reload();
  await expect(page.getByRole("radio", { name: "Sunday" })).toBeChecked();
  await choose(page.getByText("Monday", { exact: true }));

  // Back to how it was, for the tests that follow.
  await page.goto("/settings/appearance");
  await choose(page.getByText("Full", { exact: true }));
  for (const name of [/^Graphite$/, "Match device", "Synapse"]) await choose(page.getByRole("radio", { name }).first());
});

test("a day that was missed can be ticked afterwards", async ({ page }) => {
  await signIn(page);
  await page.goto("/habits");
  await openNewHabit(page);
  await page.getByLabel("Name").fill("Fix a day");
  await page.getByRole("button", { name: "Add habit" }).click();
  await page.getByRole("link", { name: /^Fix a day/ }).click();
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Change a past day" }).click();
  const dialog = page.getByRole("dialog", { name: "Change a day" });
  await dialog.getByLabel("Day").fill(addDays(appToday(), -1));
  await dialog.getByText("Yes", { exact: true }).click();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("term").filter({ hasText: "Times done" }).locator("xpath=following-sibling::dd")).toHaveText("1");
});

test("Enter in search adds a task when nothing matches", async ({ page }) => {
  await signIn(page);
  await page.getByRole("button", { name: /Search or add/ }).click();
  await page.getByRole("combobox", { name: /^Search/ }).fill("Nothing called this");
  await expect(page.getByRole("listbox", { name: "Results" }).getByRole("option")).toHaveCount(1);
  await page.waitForTimeout(400); // until the search has come back empty
  await page.keyboard.press("Enter");
  await expect(page.getByText("Added to the Inbox")).toBeVisible();
  await page.goto("/tasks/inbox");
  await expect(page.getByRole("button", { name: /^Nothing called this/ })).toBeVisible();
});

test("when notifications come and how many can be set", async ({ page }) => {
  await signIn(page);
  await page.goto("/settings/notifications");
  const days = page.getByLabel("Days before a birthday");
  await days.fill("10");
  await days.press("Enter");
  const renewal = page.getByLabel("Days before a subscription renews");
  await renewal.fill("30");
  await renewal.blur();
  // A week at most: a weekly one is never further away.
  await expect(renewal).toHaveValue("7");
  await page.getByLabel("Without a time").fill("10:30");
  await page.getByLabel("Quiet hours until").fill("09:15");
  await page.getByRole("switch", { name: "Most in a day" }).click();
  await expect(page.getByLabel("Most notifications in a day")).toBeDisabled();
  await expect(async () => {
    await page.reload();
    await expect(days).toHaveValue("10", { timeout: 1000 });
    await expect(renewal).toHaveValue("7", { timeout: 1000 });
    await expect(page.getByLabel("Without a time")).toHaveValue("10:30", { timeout: 1000 });
    await expect(page.getByLabel("Quiet hours until")).toHaveValue("09:15", { timeout: 1000 });
    await expect(page.getByRole("switch", { name: "Most in a day" })).not.toBeChecked({ timeout: 1000 });
  }).toPass();
  await page.getByRole("switch", { name: "Quiet hours" }).click();
  await expect(page.getByLabel("Quiet hours until")).toBeHidden();
});

test("every section in the settings nav opens", async ({ page }) => {
  await signIn(page);
  await page.goto("/settings");
  const links = page.getByRole("navigation", { name: "Settings sections" }).getByRole("link");
  await expect(links).toHaveCount(11);
  const paths = await links.evaluateAll((all) => all.map((link) => link.getAttribute("href")!));
  for (const path of paths) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
  }
  await expect(page.getByRole("link", { name: "Export everything" })).toBeVisible();
});
