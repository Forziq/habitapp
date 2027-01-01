import { expect, test, type Page } from "@playwright/test";
import { dayMonth, shortDate } from "../../src/lib/dates";
import { addDays, dayFor } from "../../src/lib/day";
import { copy, openNewTask, png, pressPaste } from "./helpers";

const today = () => dayFor(new Date(), 4);

test.beforeEach(async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
});

const quickAdd = (page: Page) => page.getByRole("textbox", { name: "Add a task" });
const panel = (page: Page) => page.getByRole("complementary", { name: "Edit task" });

test("quick add shows what it understood, adds it, and Undo takes it back", async ({ page }) => {
  await page.goto("/tasks/inbox");
  await quickAdd(page).fill("Order flour tomorrow 9am !high");
  for (const part of ["Tomorrow", "09:00", "Order flour"]) await expect(page.locator("form", { has: quickAdd(page) }).getByText(part, { exact: true })).toBeVisible();
  await quickAdd(page).press("Enter");
  await expect(quickAdd(page)).toHaveValue("");
  await expect(page.getByText("Added to the Inbox · Tomorrow 09:00")).toBeVisible();
  const row = page.getByRole("button", { name: /^Order flour/ });
  await expect(row).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(row).toBeHidden();
});

test("a title typed with a date fills the form, and Keep as typed puts it back", async ({ page }) => {
  await page.goto("/tasks/inbox");
  await openNewTask(page);
  const dialog = page.getByRole("dialog", { name: "New task" });
  const title = dialog.getByLabel("Title");
  await title.fill("Watch Friday Night Dinner tomorrow");
  await title.blur();
  await expect(dialog.getByText(/^Understood from/)).toBeVisible();
  await dialog.getByRole("button", { name: "Keep as typed" }).click();
  await expect(title).toHaveValue("Watch Friday Night Dinner tomorrow");
  await expect(dialog.getByLabel("Due date")).toHaveValue("");

  await dialog.getByRole("button", { name: "Add task" }).click();
  await expect(page.getByRole("button", { name: /^Watch Friday Night Dinner tomorrow/ })).toBeVisible();
});

test("a reminder can be any time before, and stays as it was set", async ({ page }) => {
  await page.goto("/tasks/inbox");
  await quickAdd(page).fill("Pack for Galway tomorrow 9am remind 45m");
  await expect(page.locator("form", { has: quickAdd(page) }).getByText("45 min before", { exact: true })).toBeVisible();
  await quickAdd(page).press("Enter");
  const row = page.getByRole("button", { name: /^Pack for Galway/ });
  await row.click();
  await expect(panel(page).getByLabel("Reminder")).toHaveValue("custom");
  await expect(panel(page).getByLabel("Remind me")).toHaveValue("45");
  await panel(page).getByLabel("Before it’s due").selectOption("hours");
  await panel(page).getByLabel("Remind me").fill("3");
  await expect(panel(page).getByText("Saved")).toBeVisible();
  await page.reload();
  await row.click();
  await expect(panel(page).getByLabel("Remind me")).toHaveValue("3");
  await expect(panel(page).getByLabel("Before it’s due")).toHaveValue("hours");
  await panel(page).getByLabel("Reminder").selectOption("60");
  await expect(panel(page).getByLabel("Remind me")).toBeHidden();
});

test("a repeating task adds the next one, and edits ask which ones to change", async ({ page }) => {
  await page.goto("/tasks/inbox");
  await quickAdd(page).fill("Stretch every day");
  await quickAdd(page).press("Enter");
  const row = page.getByRole("button", { name: /^Stretch/ });
  await row.click();
  await panel(page).getByLabel("Title").fill("Stretch twice");
  await expect(panel(page).getByRole("group", { name: /^This task repeats/ })).toBeVisible();
  await panel(page).getByRole("button", { name: "Just this one" }).click();
  await expect(panel(page).getByText("Saved")).toBeVisible();
  // Asked once while the panel is open.
  await panel(page).getByLabel("Notes").fill("On the mat");
  await expect(panel(page).getByRole("group", { name: /^This task repeats/ })).toBeHidden();
  await page.keyboard.press("Escape");

  await page.getByRole("checkbox", { name: "Complete Stretch twice" }).click();
  await expect(page.getByText(`Task done · next ${shortDate(addDays(today(), 1))}`)).toBeVisible();
  const next = page.getByRole("checkbox", { name: "Complete Stretch", exact: true });
  await expect(next).toBeVisible();

  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(next).toBeHidden();
  await expect(page.getByRole("checkbox", { name: "Complete Stretch twice" })).toBeVisible();

  // This and future: the next one has the new title too.
  await page.getByRole("button", { name: /^Stretch twice/ }).click();
  await panel(page).getByLabel("Title").fill("Stretch well");
  await panel(page).getByRole("button", { name: "This and future" }).click();
  await expect(panel(page).getByText("Saved")).toBeVisible();
  await panel(page).getByRole("button", { name: "Complete", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Stretch well.*Tomorrow/ })).toBeVisible();
});

test("a checklist is ticked, added to and kept", async ({ page }) => {
  await page.goto("/tasks/inbox");
  await openNewTask(page);
  const dialog = page.getByRole("dialog", { name: "New task" });
  await dialog.getByLabel("Title").fill("Pack for Cork");
  const step = dialog.getByLabel("Add a step");
  await step.fill("Charger");
  await step.press("Enter");
  await step.fill("Passport");
  await dialog.getByRole("button", { name: "Add task" }).click();

  const row = page.getByRole("button", { name: /^Pack for Cork/ });
  await expect(row).toContainText("0/2 steps");
  await row.click();
  await panel(page).getByRole("checkbox", { name: "Complete Charger" }).click();
  await expect(row).toContainText("1/2 steps");
  await panel(page).getByRole("button", { name: "Remove Passport" }).click();
  await expect(row).toContainText("1/1 steps");
  await page.reload();
  await expect(row).toContainText("1/1 steps");
});

test("a template is made, used and deleted", async ({ page }) => {
  await page.goto("/tasks/inbox");
  await page.getByRole("link", { name: "Templates" }).click();
  await page.getByRole("link", { name: "New template" }).first().click();
  await page.getByLabel("Name").fill("Trip");
  const form = page.getByRole("dialog", { name: "New task" });
  const addTask = async (fields: Record<string, string>) => {
    await page.getByRole("button", { name: "Add a task" }).click();
    for (const [label, value] of Object.entries(fields)) await form.getByLabel(label).fill(value);
    await form.getByRole("button", { name: "Add task" }).click();
    await expect(form).toBeHidden();
  };
  await addTask({ Title: "Book the train" });
  await addTask({ Title: "Pack the bag", "Days after the start": "3", Time: "18:00" });
  await page.getByRole("button", { name: "Save", exact: true }).click();

  await page.getByRole("button", { name: "Use Trip" }).click();
  const use = page.getByRole("dialog", { name: "Trip" });
  await use.getByLabel("Start date").fill(addDays(today(), 1));
  await expect(use.getByText(`${dayMonth(addDays(today(), 4))} 18:00`)).toBeVisible();
  await use.getByRole("button", { name: "Add 2 tasks" }).click();
  await expect(page.getByText("2 tasks added from Trip")).toBeVisible();
  await page.goto("/tasks/inbox");
  await expect(page.getByRole("button", { name: /^Pack the bag/ })).toBeVisible();

  await page.getByRole("link", { name: "Templates" }).click();
  await page.getByRole("link", { name: "Edit Trip" }).click();
  await page.getByRole("button", { name: "Delete template" }).click();
  await expect(page.getByText("Trip deleted")).toBeVisible();
  await expect(page.getByText("No templates yet")).toBeVisible();
});

test("search adds with a date when nothing matches", async ({ page }) => {
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("combobox", { name: /^Search/ }).fill("Ring the plumber tomorrow");
  await expect(page.getByRole("option", { name: /^Ring the plumber.*Tomorrow/ })).toBeVisible();
  await page.waitForTimeout(400); // until the search has come back empty
  await page.getByRole("combobox", { name: /^Search/ }).press("Enter");
  await expect(page.getByText("Added to the Inbox · Tomorrow")).toBeVisible();
});

test("pictures go with a task's notes, chosen or pasted", async ({ page }) => {
  await page.goto("/tasks/inbox");
  await openNewTask(page);
  const dialog = page.getByRole("dialog", { name: "New task" });
  await dialog.getByLabel("Title").fill("Hang the shelf");
  await dialog.getByLabel("Choose pictures").setInputFiles({ name: "wall.png", mimeType: "image/png", buffer: await png() });
  await expect(dialog.getByRole("img", { name: "Picture 1 to add" })).toBeVisible();
  await copy(page);
  await dialog.getByLabel("Notes").focus();
  await pressPaste(page);
  await expect(dialog.getByRole("img", { name: "Picture 2 to add" })).toBeVisible();
  await dialog.getByRole("button", { name: "Add task" }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole("button", { name: /^Hang the shelf/ }).click();
  const pictures = panel(page).getByRole("group", { name: "Pictures" }).getByRole("img");
  await expect(pictures).toHaveCount(2);
  await panel(page).getByLabel("Notes").focus();
  await pressPaste(page);
  await expect(pictures).toHaveCount(3);
  await pictures.first().click();
  const viewer = page.getByRole("dialog", { name: "Picture" });
  await expect(viewer.getByRole("img", { name: "Picture, larger" })).toBeVisible();
  await viewer.getByRole("button", { name: "Delete picture" }).click();
  await expect(viewer).toBeHidden();
  await expect(pictures).toHaveCount(2);
  await page.reload();
  await page.getByRole("button", { name: /^Hang the shelf/ }).click();
  await expect(pictures).toHaveCount(2);
});
