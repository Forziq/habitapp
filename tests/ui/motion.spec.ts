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

test("Solana's beads pop one by one when the page opens, and again for another range", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/track/trading/solana");
  const thread = page.locator("svg:has([data-bead]):visible");
  const popsInTurn = async () => {
    await expect(thread).toHaveAttribute("data-opening", "");
    const beads = await thread.locator(".bead").evaluateAll((all) => all.map((bead) => ({ delay: parseFloat(getComputedStyle(bead).animationDelay), animations: bead.getAnimations().map((one) => (one as CSSAnimation).animationName) })));
    expect(beads.length).toBeGreaterThan(5);
    expect(beads.every(({ delay }, i) => i === 0 || delay > beads[i - 1].delay)).toBe(true);
    // Nothing but the pop: a longer range has more trades, but they aren't new ones sliding in after a sync.
    expect(new Set(beads.flatMap(({ animations }) => animations))).toEqual(new Set(["bead-pop"]));
  };
  await popsInTurn();
  await thread.evaluate((svg) => svg.setAttribute("data-seen", ""));

  for (const range of ["90 days", "All"]) {
    await page.locator('label:has(input[name="stats-range"])').filter({ hasText: range }).click();
    // A thread of its own, not the one that was there.
    await expect(thread).not.toHaveAttribute("data-seen");
    await popsInTurn();
    await thread.evaluate((svg) => svg.setAttribute("data-seen", ""));
  }
});
