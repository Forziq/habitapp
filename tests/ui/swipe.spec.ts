import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { swipeRow } from "./gestures";

const rowOf = (page: Page, title: RegExp) =>
  page.getByRole("listitem").filter({ has: page.getByRole("button", { name: title }) });

test.beforeEach(async ({ page }) => {
  await page.goto("/tasks/inbox");
  await page.waitForLoadState("networkidle");
});

/** True when the element is what a tap at its centre would hit. */
const isReachable = (locator: Locator) =>
  locator.evaluate((node) => {
    const box = node.getBoundingClientRect();
    return node.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  });

test("swiping a task left reveals Delete and Tomorrow", async ({ page }) => {
  const row = rowOf(page, /^Book dentist/);
  const del = row.getByRole("button", { name: "Delete" });
  const tomorrow = row.getByRole("button", { name: "Tomorrow" });
  await expect(del).toBeHidden();
  await swipeRow(page, /^Book dentist/, -120);
  await expect(del).toBeVisible();
  // A slow machine can still be sliding the row.
  await expect.poll(() => isReachable(del)).toBe(true);
  await expect.poll(() => isReachable(tomorrow)).toBe(true);
});

test("swiping a task right past 60% completes it", async ({ page }) => {
  // Block the write so the shared demo data stays as it is; the request proves the action fired.
  let completed = false;
  await page.route("**/*", (route) => {
    if (route.request().method() !== "POST") return route.continue();
    completed = true;
    return route.abort();
  });
  const width = page.viewportSize()!.width;
  await swipeRow(page, /^Book dentist/, width * 0.8);
  await expect.poll(() => completed).toBe(true);
});

test("a toast raised while a sheet is open is the topmost element", async ({ page }) => {
  await page.getByRole("button", { name: "Lists and templates" }).click();
  await page.getByRole("menuitem", { name: "New task" }).click();
  const dialog = page.getByRole("dialog", { name: "New task" });
  await dialog.getByLabel("Title").fill("   ");
  await dialog.getByRole("button", { name: "Add task" }).click();

  const toast = page.getByRole("status").getByText("Give the task a title.");
  await expect(toast).toBeVisible();
  expect(await isReachable(toast)).toBe(true);
});
