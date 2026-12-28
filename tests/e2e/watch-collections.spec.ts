import { expect, test, type Page } from "@playwright/test";
import { addToMedia } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
});

/** Adds films by hand, one after the other. */
async function saga(page: Page, titles: string[]) {
  for (const title of titles) {
    await page.goto("/brain/media?kind=film");
    await addToMedia(page, "Add a film");
    const add = page.getByRole("dialog", { name: "Add a film" });
    await add.getByLabel("Title").fill(title);
    await add.getByRole("button", { name: "Add film" }).click();
    await page.waitForURL(/\/brain\/media\/\d+$/);
  }
}
const posters = (page: Page) => page.getByRole("list", { name: "Titles" }).getByRole("link");
const next = (page: Page) => page.getByRole("region", { name: "Watch next" });
const edit = (page: Page) => page.getByRole("button", { name: "Edit the titles" }).filter({ visible: true });

test("a collection offers what he has, moves on with one tap and can be put in another order", async ({ page }) => {
  await saga(page, ["Quaymen", "Quaymen Return", "Quaymen Forever"]);
  await page.goto("/brain/media");
  await addToMedia(page, "New collection");
  const sheet = page.getByRole("dialog", { name: "New collection" });
  await sheet.getByLabel("Name").fill("Quaymen");
  const offered = sheet.getByRole("list", { name: "You have these already" });
  await expect(offered.getByRole("listitem")).toHaveCount(3);
  for (const title of ["Quaymen", "Quaymen Return", "Quaymen Forever"]) await offered.getByRole("button", { name: new RegExp(`^${title}\\s*Film`) }).click();
  await sheet.getByRole("button", { name: "Make the collection" }).click();
  await page.waitForURL(/\/brain\/collections\/\d+$/);
  await expect(posters(page)).toHaveCount(3);
  await expect(next(page)).toContainText("Quaymen");
  await expect(page.getByRole("region", { name: "How far you are" })).toContainText("0 of 3");

  // One tap from the backlog. The stars can be skipped.
  await next(page).getByRole("button", { name: "Watched" }).click();
  await page.getByRole("dialog", { name: "How was it?" }).getByRole("button", { name: "Not now" }).click();
  await expect(next(page)).toContainText("Quaymen Return");
  await expect(page.getByRole("region", { name: "How far you are" })).toContainText("1 of 3");
  await expect(page.getByRole("button", { name: "Quaymen: watched", exact: true })).toHaveAttribute("aria-pressed", "true");

  // Forever goes before Return, with a reason, and becomes the next one.
  await edit(page).click();
  await page.getByRole("button", { name: /^Quaymen Forever/ }).click();
  const place = page.getByRole("dialog", { name: "Quaymen Forever" });
  await place.getByLabel("Why watch this").fill("It explains the rest.");
  await place.getByLabel("Move to").fill("2");
  await place.getByRole("button", { name: "Save" }).click();
  await expect(place).toBeHidden();
  await page.getByRole("button", { name: "Done editing" }).filter({ visible: true }).click();
  await expect(next(page)).toContainText("It explains the rest.");
  await page.reload();
  await expect(posters(page).nth(1)).toContainText("Quaymen Forever");

  // Dragged by its handle, here with the keys: Forever goes back to the end.
  await edit(page).click();
  await page.getByRole("button", { name: "Reorder Quaymen Forever" }).focus();
  for (const key of ["Space", "ArrowDown", "Space"]) {
    await page.keyboard.press(key);
    await page.waitForTimeout(300);
  }
  const rows = page.getByRole("list", { name: "Titles" }).getByRole("listitem");
  await expect(rows.nth(2)).toContainText("Quaymen Forever");
  await page.reload();
  await expect(posters(page).nth(2)).toContainText("Quaymen Forever");
  await edit(page).click();
  await page.getByRole("button", { name: /^Quaymen Forever/ }).click();
  await place.getByLabel("Move to").fill("2");
  await place.getByRole("button", { name: "Save" }).click();
  await expect(rows.nth(1)).toContainText("Quaymen Forever");

  // On Media it's one card, and its films don't stand beside it.
  await page.goto("/brain/media?kind=film&status=in_progress");
  await expect(page.getByRole("link", { name: /^Quaymen 1 of 3/ })).toBeVisible();
  await page.goto("/brain/media?kind=film&status=backlog");
  await expect(page.getByRole("list", { name: "To watch" }).getByRole("link", { name: /^Quaymen/ })).toHaveCount(0);

  // Opened from the collection, a film says why it's in it and leads back there.
  await page.getByRole("link", { name: "Quaymen Forever" }).filter({ visible: true }).first().click();
  await expect(page.getByText("It explains the rest.")).toBeVisible();
  await page.getByRole("link", { name: "Back to Quaymen" }).filter({ visible: true }).click();
  await page.waitForURL(/\/brain\/collections\/\d+$/);

  // Deleted, it leaves its films, and Undo brings it back.
  await page.getByRole("button", { name: "More actions" }).filter({ visible: true }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete the collection" }).click();
  await page.waitForURL("**/brain/media");
  await expect(page.getByRole("link", { name: /^Quaymen 1 of 3/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByRole("link", { name: /^Quaymen 1 of 3/ })).toBeVisible();
});

test("a theme is a filter, and what's taken out of it stays out", async ({ page }) => {
  await saga(page, ["Lanterns", "Snowed In"]);
  await page.goto("/brain/media?kind=film");
  await addToMedia(page, "New theme");
  const sheet = page.getByRole("dialog", { name: "New theme" });
  await sheet.getByLabel("Name").fill("Horror nights");
  await expect(sheet.getByLabel("Fills itself with")).toHaveValue("Horror");
  await sheet.getByLabel("Name").fill("Cosy");
  await expect(sheet.getByLabel("Fills itself with")).toHaveValue("");
  await sheet.getByRole("button", { name: "Make the theme" }).click();
  await page.waitForURL(/\/brain\/collections\/\d+$/);
  await page.getByRole("button", { name: "Add titles" }).click();
  const add = page.getByRole("dialog", { name: "Add titles" });
  for (const title of ["Lanterns", "Snowed In"]) {
    await add.getByLabel("Find a title").fill(title);
    await add.getByRole("button", { name: new RegExp(`^${title}\\s*Film`) }).click();
  }
  await add.getByRole("button", { name: "Add 2" }).click();
  await expect(posters(page)).toHaveCount(2);
  await edit(page).click();
  await page.getByRole("button", { name: "Take out Lanterns" }).click();
  await expect(page.getByRole("button", { name: "Take out Lanterns" })).toHaveCount(0);

  await page.goto("/brain/media?kind=film&status=backlog");
  await page.getByRole("button", { name: "Cosy", exact: true }).click();
  const shelf = page.getByRole("list", { name: "To watch" });
  await expect(shelf.getByRole("link")).toHaveCount(1);
  await expect(shelf).toContainText("Snowed In");
});
