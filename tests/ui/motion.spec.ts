import { expect, test } from "./fixtures";

test("a sheet animates out before it closes, keeping its content", async ({ page }) => {
  await page.goto("/tasks/inbox");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: /^Book dentist/ }).click();
  const dialog = page.getByRole("dialog", { name: "Edit task" });
  await expect(dialog.getByLabel("Title")).toHaveValue("Book dentist");

  await dialog.getByRole("button", { name: "Close" }).click();
  // Mid-exit: still open, marked closing, and still showing the task it was editing.
  await expect(dialog).toHaveAttribute("data-closing", "");
  await expect(dialog.getByLabel("Title")).toHaveValue("Book dentist");
  await expect(dialog).toBeHidden();
});

test("Solana's beads pop one by one when the page opens, and another range shows at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/track/trading/solana?days=all");
  const thread = page.locator("svg:has([data-bead]):visible");
  await expect(thread).toHaveAttribute("data-opening", "");
  const delays = await thread.locator(".bead").evaluateAll((beads) => beads.map((bead) => parseFloat(getComputedStyle(bead).animationDelay)));
  expect(delays.length).toBeGreaterThan(5);
  expect(delays.every((delay, i) => i === 0 || delay > delays[i - 1])).toBe(true);

  await page.locator('label:has(input[name="stats-range"])').first().click();
  await page.waitForURL((url) => !url.searchParams.has("days"));
  await expect(thread).not.toHaveAttribute("data-opening");
});
