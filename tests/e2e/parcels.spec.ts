import { expect, test, type Page } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
});

/** A day from today, by the app's day. */
const day = (from: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Dublin" }).format(new Date(Date.now() - 4 * 3_600_000 + from * 86_400_000));

async function add(page: Page, name: string, { number, date }: { number?: string; date?: string }) {
  await page.goto("/track/parcels");
  await page.getByRole("button", { name: "Add a parcel" }).filter({ visible: true }).first().click();
  const sheet = page.getByRole("dialog", { name: "Add a parcel" });
  await sheet.getByLabel("What is it?").fill(name);
  if (number) await sheet.getByLabel("Tracking number (optional)").fill(number);
  if (date) await sheet.getByLabel("Expected (optional)").fill(date);
  await sheet.getByRole("button", { name: "Save" }).click();
  return sheet;
}

async function open(page: Page, name: string) {
  await page.getByRole("main").getByRole("link", { name: new RegExp(name) }).first().click();
  await page.waitForURL(/\/track\/parcels\/\d+$/);
  await page.getByRole("heading", { level: 1, name }).waitFor();
}

test("a parcel with a number gets its news by itself, and shows on Today when it's out", async ({ page }) => {
  await expect(await add(page, "Running shoes", { number: " out 1234 5678 " })).toBeHidden();
  await open(page, "Running shoes");
  await expect(page.getByText("OUT12345678")).toBeVisible();
  // The page looks again some seconds after the number was handed over.
  await expect(page.getByRole("heading", { level: 2, name: "Out for delivery" })).toBeVisible({ timeout: 40_000 });
  const journey = page.getByRole("list", { name: "Journey, the latest first" });
  await expect(journey.getByRole("listitem")).toHaveCount(3);
  await expect(journey.getByRole("listitem").first()).toContainText("Dublin, IE");
  await expect(page.getByRole("link", { name: "Go to DPD Ireland" })).toHaveAttribute("href", "https://dpd.ie/");

  await page.goto("/");
  await expect(page.getByRole("region", { name: "Parcels" })).toContainText("Running shoes");
  const again = await add(page, "The same", { number: "OUT12345678" });
  await expect(again.getByRole("alert")).toContainText("That number is here already: Running shoes.");
});

test("one without a number is by hand: here, not here after all, and removed", async ({ page }) => {
  await expect(await add(page, "Coffee beans", { date: day(1) })).toBeHidden();
  await open(page, "Coffee beans");
  await expect(page.getByRole("region", { name: "Where it is" })).toContainText("Tomorrow");
  await page.getByRole("button", { name: "It’s here" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Delivered" })).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: "On its way" })).toBeVisible();
  await page.getByRole("button", { name: "More about this parcel" }).filter({ visible: true }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.waitForURL(/\/track\/parcels$/);
  await expect(page.getByRole("main")).not.toContainText("Coffee beans");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByRole("main")).toContainText("Coffee beans");
});

test("asks whose a parcel is when that can't be told", async ({ page }) => {
  await expect(await add(page, "Phone case", { number: "WHOSE12345" })).toBeHidden();
  await open(page, "Phone case");
  await page.getByRole("button", { name: "Choose the courier" }).click();
  const sheet = page.getByRole("dialog", { name: "Edit parcel" });
  await sheet.getByLabel("Courier").selectOption({ label: "An Post" });
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("region", { name: "Not updating" })).toBeHidden();
  await expect(page.getByRole("main")).toContainText("An Post");
});
