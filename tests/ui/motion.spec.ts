import type { Locator, Page } from "@playwright/test";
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
  // The day isn't wrapped up, so the totals and their thread are folded.
  await page.getByRole("button", { name: "Show totals" }).click();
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

test.describe("the reward for ticking a habit", () => {
  /** Writes never get an answer, so the demo data stays as it is. */
  const holdWrites = (page: Page) =>
    page.evaluate(() => {
      const send = window.fetch;
      window.fetch = (input, init) => (init?.method === "POST" ? new Promise(() => {}) : send(input, init));
    });
  /** The names of what is animating inside, transitions by their property. */
  const moving = (part: Locator) =>
    part.evaluate((element) => element.getAnimations({ subtree: true }).map((one) => (one instanceof CSSTransition ? one.transitionProperty : (one as CSSAnimation).animationName)));
  const REWARDS = ["tick-pop", "count-up", "count-lift"];

  async function open(page: Page, path: string, reducedMotion: "reduce" | "no-preference" = "no-preference") {
    await page.emulateMedia({ reducedMotion });
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    // Rings draw themselves on the first visit. After that nothing in the lists moves by itself.
    await expect(page.locator("[data-first]")).toHaveCount(0);
    await expect(page.locator(".tick-pop, .count-up")).toHaveCount(0);
    await holdWrites(page);
  }

  test("on Today the tick pops, the streak counts up and the ring fills", async ({ page }) => {
    await open(page, "/");
    const panel = page.getByRole("region", { name: "Habits" });
    const row = panel.getByRole("listitem").filter({ hasText: "Drink water" });
    await expect(row).toContainText("13-day streak");
    await row.getByRole("button", { name: "Mark Drink water done" }).click();
    expect(await moving(row)).toEqual(expect.arrayContaining(REWARDS));
    expect(await moving(panel.locator("[data-spine=habits]"))).toContain("stroke-dashoffset");
    await expect(row).toContainText("14-day streak");
    await expect(row.locator("[data-from]")).toHaveAttribute("data-from", "3"); // 13 to 14: the 1 stays put
    // Over soon, so a row that is drawn again doesn't play it a second time.
    await expect(page.locator(".tick-pop, .count-up")).toHaveCount(0);

    await row.getByRole("button", { name: "Mark Drink water not done" }).click();
    await expect(row).toContainText("13-day streak");
    expect((await moving(row)).filter((name) => REWARDS.includes(name))).toEqual([]);
  });

  test("on Habits the tick pops before it makes room for Done", async ({ page }) => {
    await open(page, "/habits");
    const row = page.getByRole("list", { name: "Habits", exact: true }).getByRole("listitem").filter({ hasText: "Meditate" });
    await row.getByRole("button", { name: "Mark Meditate done" }).click();
    expect(await moving(row)).toEqual(expect.arrayContaining([...REWARDS, "stroke-dashoffset"]));
    await expect(row).toContainText("1 day");
    await expect(row.locator("[data-from]")).toHaveAttribute("data-from", "0");
    await expect(row.getByText("Done", { exact: true })).toBeVisible();
    await expect(row.getByRole("button")).toHaveCount(0);
  });

  test("with Reduce Motion the figures change and nothing moves", async ({ page }) => {
    await open(page, "/", "reduce");
    const row = page.getByRole("region", { name: "Habits" }).getByRole("listitem").filter({ hasText: "Drink water" });
    await row.getByRole("button", { name: "Mark Drink water done" }).click();
    await expect(row).toContainText("14-day streak");
    expect((await moving(row)).filter((name) => REWARDS.includes(name))).toEqual([]);
  });
});
