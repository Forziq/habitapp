import { expect, test, type Page } from "@playwright/test";
import { dayFor } from "../../src/lib/day";

const phone = { width: 390, height: 844 };

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
});

/** Adds a task due today on its Tasks page. */
async function addTask(page: Page, title: string, energy?: "Low" | "Okay" | "High") {
  await page.goto("/tasks/today");
  await page.getByRole("button", { name: "Add task" }).click();
  const sheet = page.getByRole("dialog", { name: "New task" });
  await sheet.getByLabel("Title").fill(title);
  await sheet.getByLabel("Due date").fill(dayFor(new Date(), 4));
  if (energy) await sheet.getByRole("group", { name: "Energy" }).getByText(energy, { exact: true }).click();
  await sheet.getByRole("button", { name: "Add", exact: true }).click();
  await expect(sheet).toBeHidden();
}

const top3 = (page: Page) => page.getByRole("region", { name: "Top 3 today" });
const now = (page: Page) => page.getByRole("region", { name: "Now", exact: true });

/** Picks exactly these for today, in this order. */
async function chooseTop(page: Page, titles: string[]) {
  await page.goto("/");
  await top3(page).getByRole("button", { name: /^(Edit|Choose)$/ }).click();
  const sheet = page.getByRole("dialog", { name: "Today’s Top 3" });
  const picked = sheet.getByRole("checkbox", { checked: true });
  while ((await picked.count()) > 0) await picked.first().click();
  for (const title of titles) await sheet.getByRole("checkbox", { name: new RegExp(title) }).click();
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
}

test("changing the energy re-sorts the Top 3 and the Now card follows", async ({ page }) => {
  await addTask(page, "Hard one", "High");
  await addTask(page, "Easy one", "Low");
  await chooseTop(page, ["Hard one", "Easy one"]);
  const first = top3(page).getByRole("listitem").first();
  await expect(first).toContainText("Hard one");
  const energy = page.getByRole("group", { name: "Energy right now" });

  await energy.getByText("Low", { exact: true }).click();
  await expect(first).toContainText("Easy one");
  await expect(first).toContainText("Best now");
  await expect(now(page).getByRole("heading", { name: "Easy one" })).toBeVisible();
  await energy.getByText("High", { exact: true }).click();
  await expect(first).toContainText("Hard one");
  await expect(energy.getByRole("radio", { name: "High" })).toBeChecked();
  await page.reload();
  await expect(energy.getByRole("radio", { name: "High" })).toBeChecked();
  await expect(first).toContainText("Hard one");

  // A tick sinks the task and brings up the next one.
  await first.getByRole("button", { name: "Complete Hard one" }).click();
  await expect(first).toContainText("Easy one");
  await expect(now(page).getByRole("heading", { name: "Easy one" })).toBeVisible();
  await expect(top3(page)).toContainText("1 of 2 done");
});

test("a focus session starts at 5 minutes, pauses, resumes and ends", async ({ page }) => {
  await addTask(page, "Focus on me", "Okay");
  await page.goto("/");
  await now(page).getByRole("button", { name: "Switch task" }).click();
  await page.getByRole("dialog", { name: "What now?" }).getByRole("button", { name: /^Focus on me/ }).click();
  await expect(now(page).getByRole("heading", { name: "Focus on me" })).toBeVisible();

  await now(page).getByRole("button", { name: "Start" }).click();
  await expect(now(page)).toContainText("left of 5 min");
  await now(page).getByRole("button", { name: "Pause" }).click();
  await expect(now(page)).toContainText("Paused");
  const stopped = await now(page).getByRole("timer").textContent();
  await page.waitForTimeout(1500);
  await page.reload();
  expect(await now(page).getByRole("timer").textContent()).toBe(stopped);
  await now(page).getByRole("button", { name: "Resume" }).click();
  await expect(now(page)).toContainText("Running");
  await now(page).getByRole("button", { name: "Pause" }).click();
  await now(page).getByRole("button", { name: "End session" }).click();
  await expect(page.getByText("Under a minute, so nothing was counted")).toBeVisible();
  await expect(now(page).getByRole("button", { name: "Start" })).toBeVisible();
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
