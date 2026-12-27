import { expect, test, type Page } from "@playwright/test";
import { dayFor } from "../../src/lib/day";
import { openNewTask } from "./helpers";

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
  await openNewTask(page);
  const sheet = page.getByRole("dialog", { name: "New task" });
  await sheet.getByLabel("Title").fill(title);
  await sheet.getByLabel("Due date").fill(dayFor(new Date(), 4));
  if (energy) await sheet.getByRole("group", { name: "Energy" }).getByText(energy, { exact: true }).click();
  await sheet.getByRole("button", { name: "Add task" }).click();
  await expect(sheet).toBeHidden();
}

const top3 = (page: Page) => page.getByRole("region", { name: "Top 3 today" });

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

test("changing the energy re-sorts the Top 3", async ({ page }) => {
  await addTask(page, "Hard one", "High");
  await addTask(page, "Easy one", "Low");
  await chooseTop(page, ["Hard one", "Easy one"]);
  const first = top3(page).getByRole("listitem").first();
  await expect(first).toContainText("Hard one");
  const energy = page.getByRole("group", { name: "Energy right now" });

  // The choice shows at once, so a reload has to wait until it's saved.
  const saved = () => page.waitForResponse((response) => response.request().method() === "POST");
  const lowSaved = saved();
  await energy.getByText("Low", { exact: true }).click();
  await expect(first).toContainText("Easy one");
  await expect(first).toContainText("Best now");
  await lowSaved;
  const highSaved = saved();
  await energy.getByText("High", { exact: true }).click();
  await expect(first).toContainText("Hard one");
  await expect(energy.getByRole("radio", { name: "High" })).toBeChecked();
  await highSaved;
  await page.reload();
  await expect(energy.getByRole("radio", { name: "High" })).toBeChecked();
  await expect(first).toContainText("Hard one");

  // A tick sinks the task and brings up the next one.
  await first.getByRole("button", { name: "Complete Hard one" }).click();
  await expect(first).toContainText("Easy one");
  await expect(top3(page).getByRole("img", { name: "Top 3: 1 of 2 done" })).toBeVisible();
  await expect(top3(page)).toContainText("1 to go");
});

test("I'm stuck → Unclear offers a split from Claude", async ({ page }) => {
  await addTask(page, "Write the dissertation intro", "High");
  await page.getByRole("button", { name: /^Write the dissertation intro/ }).click();
  const edit = page.getByRole("dialog", { name: "Edit task" });
  // Closing the reason sheet leaves the task open.
  await edit.getByRole("button", { name: "I’m stuck" }).click();
  const stuck = page.getByRole("dialog", { name: "What’s in the way?" });
  await stuck.getByRole("button", { name: "Close" }).click();
  await expect(stuck).toBeHidden();
  await expect(edit).toBeVisible();

  await edit.getByRole("button", { name: "I’m stuck" }).click();
  await stuck.getByRole("button", { name: "Unclear" }).click();
  await stuck.getByRole("button", { name: "Ask Claude to split" }).click();
  await expect(page.getByText("Queued for Claude to split")).toBeVisible();
  await expect(stuck).toBeHidden();
  await expect(edit.getByText("Queued for Claude")).toBeVisible();
  await edit.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("button", { name: /^Write the dissertation intro/ })).toContainText("Queued for Claude");
});
