import { expect, test, type Page } from "@playwright/test";
import { addToMedia, openNewHabit, openNewTask } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
});

const asks = (page: Page) => page.getByRole("dialog", { name: "What did you read?" });

test("a habit about a book asks what was read, and keeps it with the book", async ({ page }) => {
  // The book is found by its name, and its cover comes along.
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Brain" }).click();
  await page.getByRole("region", { name: "Media" }).getByRole("link", { name: "All of it" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Media" })).toBeVisible();
  await page.goto("/brain/media?kind=book");
  await addToMedia(page, "Add a book");
  const add = page.getByRole("dialog", { name: "Add a book" });
  await add.getByLabel("Find it").fill("atomic hab");
  await add.getByRole("button", { name: /^Atomic Habits James Clear · 2018/ }).click();
  await expect(add.getByLabel("Author")).toHaveValue("James Clear");
  await add.getByRole("button", { name: "Add book" }).click();
  await page.waitForURL(/\/brain\/books\/\d+$/);
  const bookUrl = page.url();
  await expect(page.locator("main img")).toHaveJSProperty("complete", true);
  expect(await page.locator("main img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

  await page.goto("/habits");
  await openNewHabit(page);
  const form = page.getByRole("dialog", { name: "New habit" });
  await form.getByLabel("Name").fill("1 chapter a day");
  await form.getByLabel("Book").selectOption("Atomic Habits");
  await form.getByRole("button", { name: "Add habit" }).click();
  await expect(form).toBeHidden();

  // Ticked on Today: the tick counts, whatever comes of the question.
  await page.goto("/");
  await page.getByRole("button", { name: /1 chapter a day/ }).first().click();
  await expect(asks(page)).toContainText("Atomic Habits · Today");
  await asks(page).getByRole("button", { name: "Save" }).click();
  await expect(asks(page).getByRole("alert")).toHaveText("Write what you read first.");
  await asks(page).getByLabel("In your own words").fill("Cue, craving, response, reward.");
  await asks(page).getByRole("button", { name: "Not now" }).click();
  await expect(asks(page)).toBeHidden();

  // It waits on the book's page, with what was typed.
  await page.goto("/brain/media");
  await page.getByRole("list", { name: "Still to write" }).getByRole("button", { name: /^Today/ }).click();
  await asks(page).getByLabel("In your own words").fill("Cue, craving, response, reward.");
  await asks(page).getByLabel("Where you got to").fill("Chapter 3");
  await asks(page).getByRole("button", { name: "Save" }).click();
  await expect(asks(page)).toBeHidden();
  await expect(page.getByRole("list", { name: "Still to write" })).toBeHidden();
  await page.goto(bookUrl);
  const log = page.getByRole("list", { name: "What you wrote" });
  await expect(log).toContainText("Cue, craving, response, reward.");
  await expect(log).toContainText("Today · Chapter 3");
  await expect(page.getByRole("link", { name: /1 chapter a day/ })).toBeVisible();

  // Search finds the words, and an entry can be changed, deleted and brought back.
  await log.getByRole("button", { name: "Entry of Today" }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await asks(page).getByLabel("In your own words").fill("The four steps of a habit.");
  await asks(page).getByRole("button", { name: "Save" }).click();
  await expect(log).toContainText("The four steps of a habit.");
  await log.getByRole("button", { name: "Entry of Today" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(log).toBeHidden();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(log).toContainText("The four steps of a habit.");
  await page.goto("/track");
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByRole("combobox").fill("four steps");
  await page.getByRole("option", { name: /The four steps of a habit/ }).click();
  await page.waitForURL(bookUrl);

  // Read: it's rated, and the habit asks for the next book instead.
  await page.getByText("Read", { exact: true }).click();
  const finish = page.getByRole("dialog", { name: "How was it?" });
  await finish.getByRole("button", { name: "4 of 5" }).click();
  await finish.getByLabel("One line about it").fill("Small steps add up");
  await finish.getByRole("button", { name: "Save" }).click();
  await expect(finish).toBeHidden();
  const next = page.getByRole("dialog", { name: "What’s the next book?" });
  await expect(next).toContainText("For 1 chapter a day");
  await expect(next.getByRole("button", { name: "Pause 1 chapter a day" })).toBeVisible();
  await next.getByRole("button", { name: "Not now" }).click();
  await expect(next).toBeHidden();
  await expect(page.getByRole("button", { name: "Next book for 1 chapter a day" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Small steps add up" })).toBeVisible();
  await expect(page.getByRole("button", { name: "4 of 5" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("link", { name: /1 chapter a day/ }).click();
  await expect(page.getByRole("button", { name: "Pick the next one" })).toBeVisible();
});

test("a task about a book asks once it's done, and links can be made from the book", async ({ page }) => {
  await page.goto("/brain/media?kind=book");
  await addToMedia(page, "Add a book");
  const add = page.getByRole("dialog", { name: "Add a book" });
  await add.getByLabel("Title").fill("Deep Work");
  await add.getByRole("button", { name: "Add book" }).click();
  await page.waitForURL(/\/brain\/books\/\d+$/);
  const bookUrl = page.url();

  await page.goto("/tasks/inbox");
  await openNewTask(page);
  const form = page.getByRole("dialog", { name: "New task" });
  await form.getByLabel("Title").fill("Finish the introduction");
  await form.getByLabel("Book").selectOption("Deep Work");
  await form.getByRole("button", { name: "Add task" }).click();
  await expect(form).toBeHidden();
  await page.getByRole("checkbox", { name: "Complete Finish the introduction" }).click();
  await expect(asks(page)).toContainText("Deep Work");
  await asks(page).getByLabel("In your own words").fill("Focus is rare, so it's worth a lot.");
  await asks(page).getByRole("button", { name: "Save" }).click();
  await expect(asks(page)).toBeHidden();

  await page.goto(bookUrl);
  await expect(page.getByRole("list", { name: "What you wrote" })).toContainText("Focus is rare");
  await page.getByRole("button", { name: /^Link a habit or task/ }).click();
  const link = page.getByRole("dialog", { name: "Link a habit or task" });
  await link.getByRole("button", { name: /^1 chapter a day/ }).click();
  await expect(link.getByRole("listitem").filter({ hasText: "1 chapter a day" })).toContainText("Linked");
  await link.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("list", { name: "Asks what you read" }).getByRole("link", { name: /1 chapter a day/ })).toBeVisible();

  // The other specs count the habits, so this one goes. What was written stays with the book it was about.
  await page.getByRole("link", { name: /1 chapter a day/ }).click();
  await page.waitForURL(/\/habits\/\d+$/);
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: /^Delete/ }).click();
  await page.waitForURL("**/habits");
  await page.goto("/brain/media?kind=book&status=done");
  await page.getByRole("link", { name: /Atomic Habits/ }).first().click();
  await expect(page.getByRole("list", { name: "What you wrote" })).toContainText("The four steps of a habit.");
});
