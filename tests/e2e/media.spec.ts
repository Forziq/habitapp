import { expect, test } from "@playwright/test";
import { addToMedia } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
});

test("a film is found, watched and rated in one tap, and its shelf is kept in the address", async ({ page }) => {
  await page.goto("/brain/media?kind=film");
  await addToMedia(page, "Add a film");
  const add = page.getByRole("dialog", { name: "Add a film" });
  await add.getByLabel("Find it").fill("arrival");
  await add.getByRole("button", { name: /^Arrival 2016/ }).click();
  await expect(add.getByLabel("Title")).toHaveValue("Arrival");
  await add.getByRole("button", { name: "Add film" }).click();
  await page.waitForURL(/\/brain\/media\/\d+$/);
  await expect(page.getByRole("heading", { level: 1, name: "Arrival" })).toBeVisible();
  await expect.poll(() => page.locator("main img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await expect(page.getByRole("link", { name: /^Details from TMDB/ })).toHaveAttribute("href", /movie\/329865$/);
  // The rest comes a moment later, by itself.
  await expect(page.getByText("Film · Denis Villeneuve")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("2016 · 1 h 56 min")).toBeVisible();

  // From the shelf: start it, then say it's watched.
  await page.getByRole("link", { name: "Back to Media" }).filter({ visible: true }).click();
  await page.waitForURL("**/brain/media?kind=film");
  await page.getByRole("button", { name: "Start watching" }).click();
  await page.getByRole("button", { name: "Mark as watched" }).click();
  const finish = page.getByRole("dialog", { name: "How was it?" });
  await finish.getByRole("button", { name: "Not now" }).click();
  await expect(finish).toBeHidden();
  const shelf = page.getByRole("group", { name: "Shelf" });
  await shelf.getByText("To watch").click();
  await expect(page.getByText("Nothing here.")).toBeVisible();
  await shelf.getByText("Watched").click();
  await page.waitForURL("**/brain/media?kind=film&status=done");
  await page.getByRole("list", { name: "Watched" }).getByRole("link", { name: /Arrival/ }).click();
  await page.waitForURL(/\/brain\/media\/\d+$/);

  // One tap saves the stars.
  await page.getByRole("button", { name: "5 of 5" }).click();
  await expect(page.getByRole("button", { name: "5 of 5" })).toHaveAttribute("aria-pressed", "true");
  await page.goBack();
  await expect(page.getByRole("list", { name: "Watched" }).getByRole("link", { name: /Arrival/ })).toContainText("5 of 5 stars");
});

test("another kind can be picked while adding, and a title can be deleted and brought back", async ({ page }) => {
  await page.goto("/brain/media?kind=game");
  await addToMedia(page, "Add a game");
  const add = page.getByRole("dialog", { name: /^Add a/ });
  await add.getByText("Show", { exact: true }).click();
  await expect(add.getByLabel("Channel or service")).toBeVisible();
  await add.getByLabel("Title").fill("Severance");
  await add.getByRole("button", { name: "Add show" }).click();
  await page.waitForURL(/\/brain\/media\/\d+$/);
  await page.getByRole("button", { name: "More actions" }).filter({ visible: true }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.waitForURL("**/brain/media?kind=show");
  await expect(page.getByRole("link", { name: /Severance/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByRole("link", { name: /Severance/ }).first()).toBeVisible();
});
