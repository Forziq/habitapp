import { expect, test, type Page } from "@playwright/test";
import { addDays, dayFor } from "../../src/lib/day";
import { quarterOf, weekToReview } from "../../src/lib/reviews";
import { openNewTask } from "./helpers";

const today = dayFor(new Date(), 4);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
});

async function addTask(page: Page, title: string) {
  await page.goto("/tasks/inbox");
  await openNewTask(page);
  const sheet = page.getByRole("dialog", { name: "New task" });
  await sheet.getByLabel("Title").fill(title);
  await sheet.getByRole("button", { name: "Add task" }).click();
  await expect(sheet).toBeHidden();
}

/** Presses Next until there is only Finish. */
async function toLastStep(page: Page) {
  const heading = page.getByRole("heading", { level: 1 });
  const next = page.getByRole("button", { name: "Next", exact: true });
  await heading.waitFor();
  while (await next.isVisible()) {
    const before = (await heading.textContent()) ?? "";
    await next.click();
    await expect(heading).not.toHaveText(before);
  }
}

test("goes through the week, gives a task a day and keeps the review", async ({ page }) => {
  const week = weekToReview(today, "monday", 6);
  const title = "Order the printer ink";
  await addTask(page, title);

  await page.goto("/grow");
  await page.getByRole("link", { name: /^Week, month and quarter/ }).click();
  await page.waitForURL("**/grow/reviews");
  await page.goto(`/grow/reviews/week/${week}/go`);
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
  await toLastStep(page);

  const toPlace = page.getByRole("list", { name: "To place" });
  const all = page.getByRole("button", { name: /^Show all/ });
  if (await all.isVisible()) await all.click();
  const task = toPlace.getByRole("button", { name: new RegExp(`^${title}`) });
  if ((await task.getAttribute("aria-expanded")) === "false") await task.click();
  // The last day of the week to plan is never over.
  await toPlace.getByRole("group", { name: `A day for ${title}` }).getByRole("button", { name: /^Sun\b/ }).click();
  await expect(task).toContainText("Sun");
  await page.getByRole("button", { name: "Finish" }).click();
  await page.waitForURL(`**/grow/reviews/week/${week}`);
  await expect(page.getByRole("link", { name: "Go through it again" })).toBeVisible();

  await page.goto("/grow/reviews");
  await expect(page.getByRole("list", { name: "Done" }).getByRole("link").first()).toContainText("1 task planned");
  expect((await page.goto("/grow/reviews/week/2999-01-01"))?.status()).toBe(404);
});

test("on a wide screen a task is dragged onto its day", async ({ page }) => {
  const week = weekToReview(today, "monday", 6);
  const title = "Frame the print";
  await addTask(page, title);
  await page.setViewportSize({ width: 1440, height: 1200 });
  await page.goto(`/grow/reviews/week/${week}/go`);
  await toLastStep(page);
  const all = page.getByRole("button", { name: /^Show all/ });
  if (await all.isVisible()) await all.click();
  const task = page.getByRole("list", { name: "To place" }).getByRole("button", { name: new RegExp(`^${title}`) });
  const sunday = page.getByRole("region", { name: /^(This|Next) week$/ }).getByRole("listitem").last();
  await task.scrollIntoViewIfNeeded();
  const from = (await task.boundingBox())!;
  const to = (await sunday.boundingBox())!;
  await page.mouse.move(from.x + 40, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(to.x + 60, to.y + to.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(sunday).toContainText(title);
  await expect(task).toContainText("Sun");
});

test("keeps the one thing to change and shows it in the month after", async ({ page }) => {
  const month = addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7);
  await page.goto(`/grow/reviews/month/${month}/go`);
  await toLastStep(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("One thing to change");
  await page.getByRole("textbox").fill("Lights out by eleven");
  await page.getByRole("button", { name: "Finish" }).click();
  await page.waitForURL(`**/grow/reviews/month/${month}`);
  await expect(page.getByText("Lights out by eleven")).toBeVisible();
  await page.goto("/grow");
  await expect(page.getByRole("region", { name: "Reviews" })).toContainText("Lights out by eleven");
});

test("a quarter's questions are his to change, and it says what to tell Claude", async ({ page }) => {
  await page.goto(`/grow/reviews/quarter/${quarterOf(today)}`);
  await expect(page.getByRole("region", { name: "Quarter to review" })).toContainText("Do my quarterly review");
  const openQuestions = async () => {
    await page.getByRole("button", { name: "More" }).filter({ visible: true }).click();
    await page.getByRole("menuitem", { name: "Edit questions" }).click();
  };
  await openQuestions();
  const sheet = page.getByRole("dialog", { name: "Questions" });
  await sheet.getByRole("button", { name: "Add a question" }).click();
  await sheet.getByRole("textbox", { name: "Question 6" }).fill("Who helped you?");
  await sheet.getByRole("button", { name: "Move question 6 up" }).click();
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("region", { name: "Who helped you?" })).toContainText("Not answered yet");
  await openQuestions();
  await expect(sheet.getByRole("textbox", { name: "Question 5" })).toHaveValue("Who helped you?");
  await sheet.getByRole("button", { name: "Remove question 5" }).click();
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("region", { name: "Who helped you?" })).toBeHidden();
  expect((await page.goto(`/grow/reviews/quarter/${quarterOf(today)}/go`))?.status()).toBe(404);
});
