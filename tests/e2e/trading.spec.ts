import { expect, test } from "@playwright/test";
import sharp from "sharp";

const phone = { width: 390, height: 844 };

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
});

const png = () => sharp({ create: { width: 1800, height: 900, channels: 3, background: "#224466" } }).png().toBuffer();

test("plan the session, log a trade, add a screenshot and a comment", async ({ page }) => {
  await page.goto("/track/trading");
  await page.getByRole("button", { name: "Plan the session" }).click();
  const session = page.getByRole("dialog", { name: "Trading session" });
  await expect(session.getByText("Asked only before trading")).toBeVisible();
  await session.getByRole("radio", { name: "4" }).check({ force: true });
  await session.getByLabel("Plan").fill("One setup only.");
  await session.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Mood: 4 (good)")).toBeVisible();

  await page.getByRole("region", { name: "Today's session" }).getByRole("button", { name: "Log a trade" }).click();
  const form = page.getByRole("dialog", { name: "Log a trade" });
  await form.getByLabel("Instrument").fill("MES");
  await form.getByLabel("Entry time").fill("2026-01-05T14:35");
  await form.getByLabel(/^Exit time/).fill("2026-01-05T14:50");
  await form.getByLabel("Entry price").fill("6000");
  await form.getByLabel("Exit price").fill("6010");
  await form.getByLabel("Stop").fill("5995");
  await form.getByLabel(/^P&L/).fill("50");
  await form.getByLabel(/^Fees/).fill("1.24");
  await form.getByRole("button", { name: "Followed plan" }).click();
  await form.getByRole("button", { name: "Save" }).click();

  await expect(page).toHaveURL(/\/track\/trading\/\d+$/);
  await expect(page.getByText("+$48.76")).toBeVisible();
  await expect(page.getByText("+2.00R")).toBeVisible();
  await expect(page.getByText(/^Queued for Claude/)).toBeVisible();

  await page.getByLabel("Choose screenshots").setInputFiles({ name: "chart.png", mimeType: "image/png", buffer: await png() });
  const shot = page.getByRole("button", { name: "Screenshot 1" });
  await expect(shot).toBeVisible();
  await expect.poll(() => shot.getByRole("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(480);

  await page.getByLabel("Add a comment").fill("Clean break.");
  await page.getByRole("button", { name: "Save comment" }).click();
  await expect(page.getByLabel("Comments").getByText("Clean break.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Followed plan" })).toHaveAttribute("aria-pressed", "true");

  // Today shows the strip once the journal is in use.
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Trading" })).toContainText("Plan done · mood good");
});

test("log a forex backtest with a screenshot, comment on it, and find it under Backtests", async ({ page }) => {
  await page.goto("/track/trading?kind=backtest");
  await page.getByRole("button", { name: "Log a trade" }).click();
  const form = page.getByRole("dialog", { name: "Log a trade" });
  await expect(form.getByRole("radio", { name: "Backtest" })).toBeChecked();
  await form.getByRole("radio", { name: "Forex" }).check({ force: true });
  await form.getByLabel("Instrument").fill("EURUSD");
  await form.getByLabel("Size (lots)").fill("0.50");
  await form.getByLabel("Entry time on the chart").fill("2024-03-05T10:00");
  await form.getByLabel(/^Exit time/).fill("2024-03-05T11:00");
  await form.getByLabel("Entry price").fill("1.0845");
  await form.getByLabel("Exit price").fill("1.0870");
  await form.getByLabel("Stop").fill("1.0835");
  await expect(form.getByText("Result +25.0 pips · risk 10.0")).toBeVisible();
  await expect(form.getByText("P&L left empty: worked out as +$125.00.")).toBeVisible();
  await form.getByLabel("Comment").fill("Retest of the range low.");
  const files = await Promise.all(["before", "after"].map(async (name) => ({ name: `${name}.png`, mimeType: "image/png", buffer: await png() })));
  await form.getByLabel("Choose screenshots").setInputFiles(files);
  await expect(form.getByRole("img", { name: "Screenshot 2 to add" })).toBeVisible();
  await form.getByRole("button", { name: "Remove screenshot 2" }).click();
  await form.getByRole("button", { name: "Save" }).click();

  await expect(page).toHaveURL(/\/track\/trading\/\d+$/);
  await expect(page.getByText("+$125.00")).toBeVisible();
  await expect(page.getByText(/^P&L worked out from the prices/)).toBeVisible();
  await expect(page.getByLabel("Comments").getByText("Retest of the range low.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Screenshot 2" })).toHaveCount(0);
  await page.getByRole("button", { name: "Screenshot 1" }).click();
  const sheet = page.getByRole("dialog", { name: "Screenshot" });
  await sheet.getByLabel("Comment on this screenshot").fill("Entry on the third touch.");
  await sheet.getByRole("button", { name: "Save comment" }).click();
  await sheet.getByRole("button", { name: "Close" }).first().click();
  await expect(page.getByRole("region", { name: "Screenshots" }).getByRole("listitem").getByText("Entry on the third touch.")).toBeVisible();

  await page.getByRole("link", { name: "Trading" }).first().click();
  await expect(page.getByRole("list", { name: "Trades" })).toContainText("Backtest · 5 Mar 2024 10:00");
  await page.goto("/track/trading/stats?kind=backtest");
  await expect(page.getByText("Forex result: +25.0 pips.")).toBeVisible();
});

test("import a CSV through a preview, save the template, and skip it the second time", async ({ page }) => {
  const csv = [
    "symbol,qty,buyPrice,sellPrice,pnl,boughtTimestamp,soldTimestamp",
    "MNQH6,1,21480.25,21502.75,$45.00,01/06/2026 14:31:05,01/06/2026 14:40:10",
    "MNQH6,,21480.25,21502.75,$45.00,01/06/2026 15:31:05,01/06/2026 15:40:10",
  ].join("\n");
  const file = { name: "Performance.csv", mimeType: "text/csv", buffer: Buffer.from(csv) };
  await page.goto("/track/trading/import");
  await page.getByLabel("Choose a CSV file").setInputFiles(file);
  const preview = page.getByRole("region", { name: "Preview" });
  await expect(preview).toContainText("1 new, 0 already in the journal, 1 with problems.");
  await expect(preview).toContainText("Row 3: No size.");
  await page.getByRole("button", { name: "Save as a template" }).click();
  await expect(page.getByRole("list", { name: "Templates" })).toContainText("Tradovate");
  await preview.getByRole("button", { name: "Import 1 trade" }).click();
  await expect(page.getByRole("heading", { name: "Imported 1 trade" })).toBeVisible();

  await page.getByLabel("Choose a CSV file").setInputFiles(file);
  await expect(preview).toContainText("0 new, 1 already in the journal");
  await expect(preview.getByRole("button", { name: "Import 0 trades" })).toBeDisabled();

  await page.goto("/track/trading/stats?days=all");
  await expect(page.getByRole("heading", { name: "Trading stats" })).toBeVisible();
  await expect(page.getByRole("list", { name: "By setup" })).toBeVisible();
});

test("a photo can be captured and shows in To sort", async ({ page }) => {
  await page.getByRole("button", { name: "Capture" }).click();
  const sheet = page.getByRole("dialog", { name: "Capture" });
  await sheet.getByLabel("Choose a photo").setInputFiles({ name: "note.png", mimeType: "image/png", buffer: await png() });
  await expect(sheet.getByRole("img", { name: "Photo to save" })).toBeVisible();
  await sheet.getByLabel("What's on your mind?").fill("Whiteboard from class");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  await page.goto("/inbox");
  const item = page.getByRole("listitem").filter({ hasText: "Whiteboard from class" });
  await expect(item.getByRole("img", { name: /^Photo/ })).toBeVisible();
});

test("the journal is reachable from the desktop sidebar", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("link", { name: "Track" }).click();
  await page.getByRole("main").getByRole("link", { name: /^Trading/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Trading" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Track" })).toHaveAttribute("aria-current", "page");
});
