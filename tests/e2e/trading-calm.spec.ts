import { expect, test, type Page } from "@playwright/test";
import { pickInstrument } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
});

const DAY = "2026-02-03";

/** Does it in Settings → Trading and waits until it's saved. */
async function change(page: Page, act: (page: Page) => Promise<unknown>) {
  await page.goto("/settings/trading");
  const saved = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/settings/trading"));
  await act(page);
  expect((await saved).ok()).toBe(true);
}
const pick = (group: string, name: string) => (page: Page) => page.getByRole("group", { name: group }).getByRole("radio", { name }).check({ force: true });
const all = (state: "on" | "off") => (page: Page) => page.getByRole("button", { name: `Turn everything ${state}` }).click();

/** "Turn everything on" also hides results until the wrap-up, which has a spec of its own. */
async function backToStart(page: Page) {
  await page.goto("/settings/trading");
  if (await page.getByRole("button", { name: "Turn everything on" }).isEnabled()) await change(page, all("on"));
  await change(page, (at) => at.getByRole("switch", { name: "Hide results until the wrap-up" }).click());
}

test("each setting is kept apart, and all can go off and on", async ({ page }) => {
  await change(page, (at) => at.getByRole("switch", { name: "Planned losses" }).click());
  await change(page, pick("Bigger than usual", "+100%"));
  await page.reload();
  await expect(page.getByRole("switch", { name: "Planned losses" })).not.toBeChecked();
  await expect(page.getByRole("group", { name: "Bigger than usual" }).getByRole("radio", { name: "+100%" })).toBeChecked();
  // The others are as they were.
  await expect(page.getByRole("switch", { name: "Neutral colours" })).toBeChecked();
  await expect(page.getByRole("group", { name: "Show first" }).getByRole("radio", { name: "Rules" })).toBeChecked();
  await expect(page.locator("html")).toHaveAttribute("data-results", "neutral");

  await change(page, all("off"));
  await expect(page.locator("html")).toHaveAttribute("data-results", "colour");
  await expect(page.getByRole("switch", { checked: true })).toHaveCount(0);
  await page.goto("/settings");
  await expect(page.getByRole("link", { name: /^Trading/ }).filter({ visible: true })).toContainText("Money first");
  await change(page, all("on"));
  await expect(page.getByRole("switch", { checked: false })).toHaveCount(0);
  await backToStart(page);
});

test("a losing day is written about before its result, and can be shown either way", async ({ page }) => {
  await page.goto(`/track/trading/day/${DAY}`);
  await page.getByRole("button", { name: "Log a trade" }).first().click();
  const form = page.getByRole("dialog", { name: "Log a trade" });
  await form.getByRole("radio", { name: "Paper" }).check({ force: true });
  await pickInstrument(form, "MES");
  await form.getByRole("radio", { name: "Long" }).check({ force: true });
  await form.getByLabel("Contracts").fill("1");
  await form.getByLabel("Entry time").fill(`${DAY}T14:35`);
  await form.getByLabel(/^Exit time/).fill(`${DAY}T14:50`);
  await form.getByLabel("Entry price").fill("6000");
  await form.getByLabel("Exit price").fill("5995");
  await form.getByLabel("Stop").fill("5995");
  await form.getByLabel(/^P&L before fees/).fill("-25");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form).toBeHidden();

  await page.goto(`/track/trading/day/${DAY}`);
  const result = page.getByRole("region", { name: "Result" });
  await expect(result).toContainText("−1.0R");
  await expect(result).not.toContainText("$25");

  await page.getByRole("button", { name: "Wrap up the day" }).click();
  const sheet = page.getByRole("dialog", { name: "Wrap up the day" });
  await expect(sheet).toContainText("The result shows once you’ve saved");
  await expect(sheet).not.toContainText("−1.0R");
  await sheet.getByLabel("In a few lines").fill("Took the setup and it failed.");
  await sheet.getByRole("button", { name: "Save" }).click();
  const after = page.getByRole("dialog", { name: "What the day came to" });
  await expect(after).toContainText("−1.0R");
  await after.getByRole("button", { name: "Show money" }).click();
  await expect(after).toContainText("−$25.00");
  await after.getByRole("button", { name: "Done" }).click();
  // Money that was asked for goes away again outside Trading.
  await expect(result).toContainText("−$25.00");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Today" }).click();
  await page.waitForURL(/\/$/);
  await page.goBack();
  await expect(result).toContainText("−1.0R");
  await expect(result).not.toContainText("$25");

  await change(page, pick("Show first", "Money"));
  await page.goto(`/track/trading/day/${DAY}`);
  await expect(result).toContainText("−$25.00");
  await expect(page.getByRole("button", { name: "Show money" })).toHaveCount(0);
  await change(page, pick("Calendar shows", "Result"));
  await page.goto("/track/trading?month=2026-02");
  await expect(page.getByRole("button", { name: /^3 Feb 2026.*−\$25\.00, 1 trade/ })).toBeVisible();
  await backToStart(page);
  await page.goto("/track/trading?month=2026-02");
  await expect(page.getByRole("button", { name: /^3 Feb 2026.*1 trade, 1 not checked yet/ })).toBeVisible();
});

test("the totals fold while a day is open, and the choice is his", async ({ page }) => {
  const totals = page.getByRole("region", { name: "Totals" });
  const folded = totals.getByRole("button", { name: "Show totals" });
  await change(page, pick("Fold the totals", "Always"));
  await page.goto("/track/trading?days=all&month=2026-02");
  await expect(totals.getByRole("img", { name: /^R over/ }).filter({ visible: true })).toHaveCount(0);
  await folded.click();
  await expect(totals.getByRole("img", { name: /^R over/ }).filter({ visible: true })).toBeVisible();
  await change(page, pick("Fold the totals", "Never"));
  await page.goto("/track/trading?days=all&month=2026-02");
  await expect(folded).toHaveCount(0);
  await backToStart(page);
});
