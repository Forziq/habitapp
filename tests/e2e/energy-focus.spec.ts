import { expect, test, type Page } from "@playwright/test";

const phone = { width: 390, height: 844 };

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
});

/** Adds a task due today from Today's + button. */
async function addTask(page: Page, title: string, energy?: "Low" | "Okay" | "High") {
  await page.getByRole("button", { name: "Add task" }).click();
  const sheet = page.getByRole("dialog", { name: "New task" });
  await sheet.getByLabel("Title").fill(title);
  if (energy) await sheet.getByRole("group", { name: "Energy" }).getByText(energy, { exact: true }).click();
  await sheet.getByRole("button", { name: "Add", exact: true }).click();
  await expect(sheet).toBeHidden();
}

const dueToday = (page: Page) => page.getByRole("region", { name: "Due today" }).getByRole("button", { name: /^(Easy one|Hard one)/ });

test("the energy selector puts matching tasks first", async ({ page }) => {
  await addTask(page, "Hard one", "High");
  await addTask(page, "Easy one", "Low");
  const energy = page.getByRole("group", { name: "Energy right now" });

  await energy.getByText("Low", { exact: true }).click();
  await expect(dueToday(page).first()).toContainText("Easy one");
  await energy.getByText("High", { exact: true }).click();
  await expect(dueToday(page).first()).toContainText("Hard one");
  await expect(energy.getByRole("radio", { name: "High" })).toBeChecked();
  await page.reload();
  await expect(page.getByRole("group", { name: "Energy right now" }).getByRole("radio", { name: "High" })).toBeChecked();
});

test("a focus session starts at 5 minutes and stops", async ({ page }) => {
  const focus = page.getByRole("region", { name: "Focus" });
  await focus.getByRole("button", { name: "Just 5 minutes" }).click();
  await expect(focus.getByRole("timer")).toBeVisible();
  await expect(focus).toContainText("No task · 5 min");
  await focus.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByText("Under a minute, so nothing was counted")).toBeVisible();
  await expect(focus.getByRole("button", { name: "Just 5 minutes" })).toBeVisible();
});

test("I'm stuck → Unclear offers a split from Claude", async ({ page }) => {
  await addTask(page, "Write the dissertation intro", "High");
  await page.getByRole("button", { name: /^Write the dissertation intro/ }).click();
  const edit = page.getByRole("dialog", { name: "Edit task" });
  // Closing the reason sheet leaves the task open.
  await edit.getByRole("button", { name: "I’m stuck" }).click();
  const stuck = page.getByRole("dialog", { name: "What’s in the way?" });
  await stuck.getByRole("button", { name: "Cancel" }).click();
  await expect(stuck).toBeHidden();
  await expect(edit).toBeVisible();

  await edit.getByRole("button", { name: "I’m stuck" }).click();
  await stuck.getByRole("button", { name: "Unclear" }).click();
  const offers = page.getByRole("dialog", { name: "This might help" });
  await offers.getByRole("button", { name: "Ask Claude to split" }).click();
  await expect(page.getByText("Queued for Claude to split")).toBeVisible();
  await expect(offers).toBeHidden();
  await expect(edit.getByText("Queued for Claude")).toBeVisible();
  await edit.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Write the dissertation intro/ })).toContainText("Queued for Claude");
});
