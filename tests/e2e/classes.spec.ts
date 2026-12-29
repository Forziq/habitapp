import { expect, test, type Page } from "@playwright/test";
import { addDays, dayFor, startOfWeek } from "../../src/lib/day";

/** The Monday so many weeks from now. */
const monday = (weeks: number) => addDays(startOfWeek(dayFor(new Date(), 4)), weeks * 7);
const timetable = JSON.stringify({
  validFrom: monday(-3),
  validUntil: addDays(monday(20), 4),
  classes: [{ moduleCode: "MATH1001", title: "Algebra", kind: "lecture", room: "A-1", weekday: "Tue", start: "9:00", end: "10:00" }],
});

test.beforeEach(async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
});

const inGrid = (page: Page) => page.getByRole("button", { name: /Algebra/ });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Edit class" });
const answer = (page: Page, name: string) => page.getByRole("alertdialog", { name: "Change which ones?" }).getByRole("button", { name }).click();

async function expectWeek(page: Page, week: number, text: RegExp) {
  await page.goto(`/classes?week=${monday(week)}`);
  await expect(inGrid(page)).toHaveAccessibleName(text);
}

test("import a timetable, change one week, then every week from a date on", async ({ page }) => {
  await page.goto("/classes");
  await page.getByRole("main").getByRole("link", { name: "Import a timetable" }).click();
  await page.getByText("Paste or file", { exact: true }).click();
  await page.getByLabel(/as CSV or JSON$/).fill("title,day\nAlgebra,Tue");
  await page.getByRole("button", { name: "Check it" }).click();
  await expect(page.getByText("There's no start column.")).toBeVisible();
  await page.getByLabel(/as CSV or JSON$/).fill(timetable);
  await page.getByRole("button", { name: "Check it" }).click();
  await expect(page.getByRole("region", { name: "Preview" })).toContainText(/MATH1001.*Lecture.*A-1/);
  await page.getByRole("button", { name: "Add 1 class" }).click();
  await expect(page).toHaveURL(/\/classes$/);
  await expect(inGrid(page)).toHaveAccessibleName(/09:00 to 10:00.*A-1/);

  await page.getByRole("link", { name: "Week after" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Week 5" })).toBeVisible();
  await inGrid(page).click();
  await dialog(page).getByLabel("Room").fill("B-9");
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await answer(page, "This week only");
  await expect(inGrid(page)).toHaveAccessibleName(/Changed/);

  await expectWeek(page, 2, /09:00 to 10:00.*A-1/);
  await inGrid(page).click();
  await dialog(page).getByLabel("Starts").fill("11:00");
  await dialog(page).getByLabel("Ends").fill("13:00");
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await answer(page, "From now on");
  await expect(page.getByText(/^Algebra changed from .* on$/)).toBeVisible();

  await expectWeek(page, 3, /11:00 to 13:00.*A-1/);
  await expectWeek(page, 1, /09:00 to 10:00.*Changed/);
  await expectWeek(page, 0, /09:00 to 10:00.*A-1/);
});

test("cancel a class for one week, undo it, and remove it from a date on", async ({ page }) => {
  await page.goto(`/classes?week=${monday(4)}`);
  await inGrid(page).click();
  await dialog(page).getByRole("button", { name: "Cancel this week" }).click();
  await expect(inGrid(page)).toHaveAccessibleName(/Cancelled/);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(inGrid(page)).not.toHaveAccessibleName(/Cancelled/);

  await inGrid(page).click();
  await dialog(page).getByRole("button", { name: "Remove class" }).click();
  await page.getByRole("alertdialog", { name: "Remove Algebra?" }).getByRole("button", { name: "Remove class" }).click();
  await expect(page.getByText("No classes in this week")).toBeVisible();
  await expectWeek(page, 3, /11:00 to 13:00/);
});

test("a calendar link that can't be used is explained, and nothing is added", async ({ page }) => {
  await page.goto("/settings/calendar");
  await page.getByRole("button", { name: "Add a calendar" }).click();
  const add = page.getByRole("dialog", { name: "Add a calendar" });
  await add.getByLabel("Name").fill("Family");
  for (const [link, message] of [["http://example.com/a.ics", "Use a link that starts with https://"], ["https://localhost/a.ics", "That address can't be used"]]) {
    await add.getByLabel("Private iCal link").fill(link);
    await add.getByRole("button", { name: "Add calendar" }).click();
    await expect(add.getByRole("alert")).toContainText(message);
  }
  await add.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("button", { name: /^Family/ })).toBeHidden();
});

test("add marks to a module and see what the exam needs", async ({ page }) => {
  await page.goto("/track/grades");
  await page.getByRole("link", { name: /Algebra/ }).click();
  // Both pages have an "Add a mark", so the next one has to be there first.
  await page.waitForURL(/\/grades\/module/);
  const add = page.getByRole("dialog", { name: "Add a mark" });
  const give = async (name: string, weight: string, mark?: string) => {
    await page.getByRole("button", { name: "Add a mark" }).click();
    await add.getByLabel("Name").fill(name);
    await add.getByLabel(/^Worth/).fill(weight);
    if (mark) await add.getByLabel(/^Mark/).fill(mark);
    await add.getByRole("button", { name: "Save" }).click();
  };
  await give("Class test", "40", "34/50");
  await expect(add).toBeHidden();
  await give("Exam", "70");
  await expect(add.getByRole("alert")).toContainText("There's 60% left");
  await add.getByLabel(/^Worth/).fill("60");
  await add.getByRole("button", { name: "Save" }).click();
  await expect(add).toBeHidden();

  await expect(page.getByRole("list", { name: "Still to come" })).toContainText("60% of the module");
  await expect(page.getByRole("list", { name: "Marked" })).toContainText("68%");

  // 60 − 27.2 = 32.8 points, from 60% of the module.
  await page.getByRole("button", { name: "2.1", exact: true }).click();
  await expect(page.getByRole("region", { name: "Needed in Exam" })).toContainText("54.7%");

  // From the overview, the exam that's waiting is one tap away.
  await page.getByRole("link", { name: "Back to Grades" }).filter({ visible: true }).click();
  await page.waitForURL("**/track/grades");
  await page.getByRole("button", { name: "Add a mark" }).click();
  await add.getByRole("button", { name: "Exam" }).click();
  await add.getByLabel(/^Mark/).fill("70");
  await add.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("region", { name: "Average so far" })).toContainText("69.2%");
  await expect(page.getByRole("link", { name: /Algebra/ })).toContainText("Finished, enough for a 2.1");

  await page.getByRole("link", { name: /Algebra/ }).click();
  await page.getByRole("button", { name: /^Exam/ }).click();
  await page.getByRole("dialog", { name: "Edit assessment" }).getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("region", { name: "Needed in the rest" })).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByRole("region", { name: "Final grade" })).toBeVisible();
});
