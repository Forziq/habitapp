import { expect, test } from "@playwright/test";
import { dublinParts } from "../../src/lib/day";
import { copy, copyAndClose, createToken, pickInstrument, png, pressPaste, revokeInUi } from "./helpers";

const phone = { width: 390, height: 844 };

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
});

test("plan the session, log a trade, add a screenshot and a comment", async ({ page }) => {
  await page.goto("/track/trading");
  await page.getByRole("button", { name: "Plan the session" }).click();
  const session = page.getByRole("dialog", { name: "Trading session" });
  await expect(session.getByRole("heading", { name: "How are you, right now?" })).toBeVisible();
  await session.getByRole("radio", { name: "4" }).check({ force: true });
  await session.getByLabel("Plan for the session").fill("One setup only.");
  await session.getByLabel("Choose screenshots").setInputFiles({ name: "before.png", mimeType: "image/png", buffer: await png() });
  await expect(session.getByRole("img", { name: "Screenshot 1 to add" })).toBeVisible();
  await session.getByRole("button", { name: "Start the session" }).click();
  await expect(session).toBeHidden();
  const today = page.getByRole("region", { name: "Today’s session" });
  await expect(today).toContainText("mood 4 of 5");
  // Its picture is on the card, and opens larger.
  await today.getByRole("button", { name: "Open the chart" }).click();
  await expect(page.getByRole("dialog", { name: "Screenshot" }).getByRole("img", { name: "Screenshot, larger" })).toBeVisible();
  await page.getByRole("dialog", { name: "Screenshot" }).getByRole("button", { name: "Close" }).click();

  await page.getByRole("region", { name: "Today’s session" }).getByRole("button", { name: "Log a trade" }).click();
  const form = page.getByRole("dialog", { name: "Log a trade" });
  // It starts in paper, so that's what a trade is.
  await expect(form.getByRole("radio", { name: "Paper" })).toBeChecked();
  await pickInstrument(form, "MES");
  await form.getByRole("radio", { name: "Long" }).check({ force: true });
  await form.getByLabel("Contracts").fill("1");
  await form.getByLabel("Entry time").fill("2026-01-05T14:35");
  await form.getByLabel(/^Exit time/).fill("2026-01-05T14:50");
  await form.getByLabel("Entry price").fill("6000");
  await form.getByLabel("Exit price").fill("6010");
  await form.getByLabel("Stop").fill("5995");
  await form.getByLabel(/^P&L before fees/).fill("50");
  await form.getByLabel(/^Fees/).fill("1.24");
  await form.getByRole("button", { name: "Followed plan" }).click();
  await form.getByRole("button", { name: "Save" }).click();

  await expect(page).toHaveURL(/\/track\/trading\/\d+$/);
  // In R until the money is asked for.
  await expect(page.getByText("+$48.76")).toHaveCount(0);
  await page.getByRole("button", { name: "Show money" }).click();
  await expect(page.getByText("+$48.76")).toBeVisible();
  await expect(page.getByText("+2.00R")).toBeVisible();
  await expect(page.getByRole("region", { name: "Review coach" })).toContainText("Queued for Claude");

  await page.getByLabel("Choose screenshots").setInputFiles({ name: "chart.png", mimeType: "image/png", buffer: await png() });
  const shot = page.getByRole("button", { name: "Screenshot 1" });
  await expect(shot).toBeVisible();
  await expect.poll(() => shot.getByRole("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1600);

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
  await form.getByRole("radio", { name: "Long" }).check({ force: true });
  await pickInstrument(form, "EURUSD");
  await form.getByLabel("Lots").fill("0.50");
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
  await page.getByRole("button", { name: "Show money" }).click();
  await expect(page.getByText("+$125.00")).toBeVisible();
  await expect(page.getByText(/^Worked out from the prices/)).toBeVisible();
  await expect(page.getByLabel("Comments").getByText("Retest of the range low.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Screenshot 2" })).toHaveCount(0);
  await page.getByRole("button", { name: "Screenshot 1" }).click();
  const sheet = page.getByRole("dialog", { name: "Screenshot" });
  await sheet.getByLabel("Comment on this screenshot").fill("Entry on the third touch.");
  await sheet.getByRole("button", { name: "Save comment" }).click();
  await sheet.getByRole("button", { name: "Close" }).first().click();
  await expect(page.getByRole("region", { name: "Screenshots" }).getByRole("listitem").getByText("Entry on the third touch.")).toBeVisible();

  await page.getByRole("link", { name: "Back to Backtests" }).filter({ visible: true }).click();
  await expect(page.getByRole("region", { name: "Backtests" })).toContainText("+25.0 pips in forex");
  await expect(page.getByRole("list", { name: "5 Mar 2024" })).toContainText("10:00");
});

test("a planned trade that never fills, on a day without trades", async ({ page }) => {
  await page.goto("/track/trading");
  const session = page.getByRole("region", { name: "Today’s session" });
  await session.getByRole("button", { name: "Add plan" }).click();
  const form = page.getByRole("dialog", { name: "Plan a trade" });
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("alert")).toContainText("Fill in at least one thing");
  await pickInstrument(form, "NQ");
  await form.getByLabel("Entry price").fill("21400");
  await form.getByLabel("Why I believe in this trade").fill("It held twice.");
  await form.getByLabel("Status").selectOption("order_placed");
  const yesterday = new Date(Date.now() - 86_400_000 * 2).toISOString().slice(0, 10);
  await form.getByLabel("Day").fill(yesterday);
  await form.getByLabel("Choose screenshots").setInputFiles({ name: "chart.png", mimeType: "image/png", buffer: await png() });
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form).toBeHidden();

  // Its day is over, so it asks. Still waiting brings it to today, and Today's card shows it.
  const asked = page.getByRole("region", { name: "What happened?" });
  await expect(asked.getByRole("link", { name: /NQ/ })).toBeVisible();
  await asked.getByRole("button", { name: "Still waiting" }).click();
  await expect(asked).toBeHidden();
  await page.goto("/");
  const card = page.getByRole("region", { name: "Trading" });
  await card.getByRole("button", { name: /^NQ/ }).click();
  await page.getByRole("dialog", { name: "NQ" }).getByRole("button", { name: "Not filled" }).click();
  const outcome = page.getByRole("dialog", { name: "Not filled" });
  await outcome.getByRole("button", { name: "I cancelled it" }).click();
  await outcome.getByRole("button", { name: "Would have hit target" }).click();
  await outcome.getByRole("button", { name: "Save" }).click();
  await expect(card.getByRole("button", { name: /^NQ/ })).toHaveCount(0);

  await page.goto("/track/trading");
  await page.getByRole("button", { name: "Show as a list" }).click();
  await page.getByRole("region", { name: "Your days" }).getByRole("link", { name: /I cancelled it.*Not filled/ }).click();
  await expect(page).toHaveURL(/\/track\/trading\/plan\/\d+$/);
  await expect(page.getByText("Would have hit target", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Screenshot 1" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Review coach" })).toContainText("Queued for Claude");
  await page.getByLabel("Choose “after” screenshots").setInputFiles({ name: "after.png", mimeType: "image/png", buffer: await png() });
  await expect(page.getByRole("button", { name: "Screenshot 2, after" })).toBeVisible();
});

test("a past day with no trades gets a reason and a wrap-up", async ({ page }) => {
  await page.goto("/track/trading");
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Open another day" }).click();
  const another = page.getByRole("dialog", { name: "Open another day" });
  await another.getByLabel("Day").fill("2026-01-09");
  await another.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Friday 9" })).toBeVisible();
  await page.getByRole("button", { name: "No trades this day" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Stayed out on purpose" }).click();
  await expect(page.getByText("No trades: stayed out on purpose")).toBeVisible();
  await page.getByRole("button", { name: "Wrap up the day" }).click();
  const form = page.getByRole("dialog", { name: "Wrap up the day" });
  await form.getByLabel("In a few lines").fill("News all day.");
  await form.getByLabel("Choose screenshots").setInputFiles({ name: "day.png", mimeType: "image/png", buffer: await png() });
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("News all day.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Screenshot 1" })).toBeVisible();
  // On the calendar the day has its cup, and opens under it.
  await page.goto("/track/trading?month=2026-01");
  await page.getByRole("button", { name: /^9 Jan 2026.*No trades: stayed out on purpose/ }).click();
  await expect(page.getByRole("region", { name: "Fri 9 Jan" })).toContainText("Stayed out on purpose");
  await page.getByRole("button", { name: /^8 Jan 2026/ }).click();
  await expect(page.getByRole("region", { name: "Thu 8 Jan" })).toContainText("No trades");
});

test("a trade saved as a screenshot needs details, and a plan fills the trade form", async ({ page }) => {
  await page.goto("/track/trading");
  await page.getByRole("button", { name: "Log a trade" }).click();
  const form = page.getByRole("dialog", { name: "Log a trade" });
  await form.getByLabel("Choose screenshots").setInputFiles({ name: "chart.png", mimeType: "image/png", buffer: await png() });
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/track\/trading\/\d+$/);
  for (const detail of ["Instrument", "Direction", "Entry time", "Entry price", "Size"]) {
    await expect(page.getByRole("region", { name: "Needs details" }).getByRole("button", { name: detail, exact: true })).toBeVisible();
  }

  await page.goto("/track/trading");
  await page.getByRole("button", { name: "Add plan" }).click();
  const plan = page.getByRole("dialog", { name: "Plan a trade" });
  await pickInstrument(plan, "ES");
  await plan.getByRole("radio", { name: "Short" }).check({ force: true });
  await plan.getByLabel("Entry price").fill("6040");
  await plan.getByLabel("Contracts").fill("1");
  await plan.getByLabel("Why I believe in this trade").fill("It failed at the high twice.");
  await plan.getByLabel("Choose screenshots").setInputFiles({ name: "plan.png", mimeType: "image/png", buffer: await png() });
  await plan.getByLabel("Status").selectOption("filled");
  await plan.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/track\/trading\/plan\/\d+$/);
  await page.getByLabel("Add a comment").fill("Waiting for the retest.");
  await page.getByRole("button", { name: "Save comment" }).click();
  await expect(page.getByRole("region", { name: "Comments" })).toContainText("Waiting for the retest.");
  await page.getByRole("button", { name: "Log the trade" }).click();
  await expect(form.getByLabel("Entry price")).toHaveValue("6040");
  await expect(form.getByRole("radio", { name: "Short" })).toBeChecked();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/track\/trading\/\d+$/);
  await expect(page.getByRole("region", { name: "The plan" })).toContainText("ES short");
  // What was on the plan is on the trade.
  await expect(page.getByRole("region", { name: "The plan" })).toContainText("It failed at the high twice.");
  await expect(page.getByRole("region", { name: "Screenshots" }).getByRole("listitem")).toContainText("Plan");
  await expect(page.getByRole("region", { name: "Comments" })).toContainText(/Waiting for the retest\..*Plan/);
  await page.getByRole("region", { name: "The plan" }).getByRole("link").click();
  await expect(page.getByRole("link", { name: "Open the trade" })).toBeVisible();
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
  await expect(preview.getByRole("region", { name: "New" })).toContainText("1");
  await expect(preview).toContainText("Row 3: No size.");
  await page.getByRole("button", { name: "Save as a template" }).click();
  await expect(page.getByText("Template saved")).toBeVisible();
  await preview.getByRole("button", { name: "Import 1 trade" }).click();
  await expect(page.getByRole("heading", { name: /1\s*trade\s*imported/ })).toBeVisible();

  await page.getByLabel("Choose a CSV file").setInputFiles(file);
  await expect(preview).toContainText("1 row matches a trade already in the journal");
  await expect(preview.getByRole("button", { name: "Import 0 trades" })).toBeDisabled();
  await page.reload();
  await expect(page.getByRole("list", { name: "Templates" })).toContainText("Tradovate");

  await page.goto("/track/trading?days=all&month=2026-01");
  await expect(page.getByRole("button", { name: /^6 Jan 2026.*1 trade, 1 not checked yet/ })).toBeVisible();
  // Where it comes from, one question at a time.
  const from = page.getByRole("region", { name: "Where it comes from" });
  await expect(from.getByRole("img", { name: /^Every trade in R/ }).filter({ visible: true })).toBeVisible();
  await from.getByText("When", { exact: true }).filter({ visible: true }).click();
  await expect(from.getByRole("img", { name: /^By weekday: .*Tuesday/ }).filter({ visible: true })).toBeVisible();
  await expect(from).toContainText("too few to judge");
  await from.getByRole("button", { name: /^What broken rules cost/ }).click();
  await expect(page.getByRole("dialog", { name: "What broken rules cost" })).toContainText(/Too few to compare yet|No rules marked yet/);
  await page.getByRole("dialog", { name: "What broken rules cost" }).getByRole("button", { name: "Close" }).click();
});
/** HH:MM in Dublin, some minutes ago, on the date a form takes. */
function minutesAgo(minutes: number): string {
  const { date, hour, minute } = dublinParts(new Date(Date.now() - minutes * 60_000));
  return `${date}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

test("log a trade and see it on the clock, then ask for the day's review and take it back", async ({ page }) => {
  await page.goto("/track/trading");
  await page.getByRole("button", { name: "Log a trade" }).click();
  const form = page.getByRole("dialog", { name: "Log a trade" });
  await pickInstrument(form, "MGC");
  await form.getByRole("radio", { name: "Long" }).check({ force: true });
  await form.getByLabel("Contracts").fill("1");
  await form.getByLabel("Entry time").fill(minutesAgo(12));
  await form.getByLabel(/^Exit time/).fill(minutesAgo(3));
  await form.getByLabel("Entry price").fill("4000");
  await form.getByLabel("Exit price").fill("4015");
  await form.getByLabel("Stop").fill("3990");
  await form.getByLabel(/^P&L before fees/).fill("150");
  await form.getByRole("button", { name: "Save" }).click();

  // He stays where he is, and its bar is on the clock.
  await expect(form).toBeHidden();
  await expect(page).toHaveURL(/\/track\/trading$/);
  const clock = page.getByRole("img", { name: /^Today by the clock/ }).filter({ visible: true });
  await expect(clock).toHaveAccessibleName(/MGC \d\d:\d\d to \d\d:\d\d, \+1\.5R/);
  await expect(clock.getByText("MGC", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: /^Review coach/ }).click();
  const coach = page.getByRole("dialog", { name: "Review coach" });
  await expect(coach).toContainText("Queued for Claude");
  await coach.getByText("Today", { exact: true }).click();
  await expect(coach).toContainText("Not queued yet");
  await coach.getByRole("button", { name: "Ask Claude to review" }).click();
  await expect(coach).toContainText("Queued for Claude");
  await coach.getByRole("button", { name: "Cancel" }).click();
  await expect(coach).toContainText("You cancelled this one.");
  await expect(coach.getByText("Cancelled", { exact: true })).toBeVisible();
  // Asked for or not, the day isn't wrapped up.
  await coach.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("button", { name: /^Wrap up the day/ })).toBeVisible();

  await page.getByRole("button", { name: /^Review coach/ }).click();
  await coach.getByText("Today", { exact: true }).click();
  await coach.getByRole("button", { name: "Queue it again" }).click();
  await expect(coach).toContainText("Queued for Claude");
});

test("paper and live are the same page over different trades", async ({ page }) => {
  await page.goto("/track/trading?days=all&month=2026-01");
  const traded = page.getByRole("button", { name: /^6 Jan 2026.*1 trade/ });
  await expect(traded).toBeVisible();
  await page.getByText("Live", { exact: true }).filter({ visible: true }).click();
  await expect(page.getByText("Paper money")).toBeHidden();
  await expect(traded).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Totals" })).toHaveCount(0);

  // It stays that way, and new trades follow.
  await page.reload();
  await expect(page.getByRole("radio", { name: "Live" })).toBeChecked();
  await page.getByRole("button", { name: "Log a trade" }).click();
  const form = page.getByRole("dialog", { name: "Log a trade" });
  await expect(form.getByRole("radio", { name: "Live" })).toBeChecked();
  await form.getByRole("button", { name: "Close" }).first().click();
  await expect(form).toBeHidden();
  await page.getByText("Paper", { exact: true }).filter({ visible: true }).click();
  await expect(page.getByText("Paper money")).toBeVisible();
});

test("the news goes by a filter that stays, and opens on the view he picked", async ({ page }) => {
  const card = page.getByRole("region", { name: "News" });
  const news = page.getByRole("dialog", { name: "News", exact: true });
  const openAll = () => card.getByRole("button", { name: "All news" }).click();
  // It comes in by itself a few seconds after the server starts.
  await expect(async () => {
    await page.goto("/track/trading");
    await openAll();
    await expect(news).toContainText("Core PCE Price Index", { timeout: 1000 });
  }).toPass({ timeout: 20_000 });
  await expect(news).toContainText("forecast 0.2%");
  // Canada and small events aren't in the filter he starts with.
  await expect(news).not.toContainText("GDP m/m");
  await expect(news).not.toContainText("New Home Sales");
  await news.getByText("Tomorrow", { exact: true }).click();
  await expect(news.getByRole("listitem").filter({ hasText: "Bank Holiday" })).toContainText("All day");
  await expect(news.getByRole("listitem").filter({ hasText: "BOJ Summary" })).toContainText("Tentative");

  await news.getByRole("button", { name: "Filter" }).click();
  const sheet = page.getByRole("dialog", { name: "Filter the news" });
  const currencies = sheet.getByRole("group", { name: "Currencies" });
  await expect(currencies.getByRole("button", { name: "JPY" })).toHaveAttribute("aria-pressed", "true");
  await currencies.getByRole("button", { name: "None: currencies" }).click();
  await currencies.getByRole("button", { name: "CAD" }).click();
  await sheet.getByRole("group", { name: "Event types" }).getByRole("button", { name: "Bonds" }).click();
  await sheet.getByText("This week", { exact: true }).click();
  await sheet.getByRole("button", { name: "Apply filter" }).click();
  await expect(news).toContainText("GDP m/m");
  await expect(news).not.toContainText("Bank Holiday");
  await page.reload();
  await openAll();
  await expect(news).toContainText("GDP m/m");
  await expect(news).not.toContainText("Core PCE");
});

test("copied pictures can be pasted wherever one can be picked", async ({ page }) => {
  await page.goto("/track/trading?kind=backtest");
  await copy(page);

  // The open sheet takes it, not the page behind it.
  await page.getByRole("button", { name: "Log a trade" }).click();
  const form = page.getByRole("dialog", { name: "Log a trade" });
  await form.getByLabel("Comment").focus();
  await pressPaste(page);
  await expect(form.getByRole("img", { name: "Screenshot 1 to add" })).toBeVisible();
  await form.getByRole("button", { name: "Paste screenshots" }).click();
  await expect(form.getByRole("img", { name: "Screenshot 2 to add" })).toBeVisible();
  await form.getByRole("button", { name: "Save" }).click();

  // On a saved trade it's uploaded at once.
  await expect(page).toHaveURL(/\/track\/trading\/\d+$/);
  await expect(page.getByRole("button", { name: "Screenshot 2" })).toBeVisible();
  await pressPaste(page);
  await expect(page.getByRole("button", { name: "Screenshot 3" })).toBeVisible();

  // Capture, opened over that page, keeps it for itself. Words still go in the field.
  await page.getByRole("button", { name: "Capture" }).click();
  const capture = page.getByRole("dialog", { name: "Capture" });
  await pressPaste(page);
  await expect(capture.getByRole("img", { name: "Photo to save" })).toBeVisible();
  await copy(page, "Pasted words");
  await capture.getByLabel("What’s on your mind?").focus();
  await pressPaste(page);
  await expect(capture.getByLabel("What’s on your mind?")).toHaveValue("Pasted words");
  await capture.getByRole("button", { name: "Save" }).click();
  await expect(capture).toBeHidden();
  await expect(page.getByRole("button", { name: "Screenshot 4" })).toHaveCount(0);
});

test("a photo can be captured and shows in To sort", async ({ page }) => {
  await page.getByRole("button", { name: "Capture" }).click();
  const sheet = page.getByRole("dialog", { name: "Capture" });
  await sheet.getByLabel("Choose a photo").setInputFiles({ name: "note.png", mimeType: "image/png", buffer: await png() });
  await expect(sheet.getByRole("img", { name: "Photo to save" })).toBeVisible();
  await sheet.getByLabel("What’s on your mind?").fill("Whiteboard from class");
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
  await expect(page.getByRole("heading", { level: 1, name: "Futures & forex" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Track" })).toHaveAttribute("aria-current", "page");
});

test("size a planned trade, and find the balance remembered", async ({ page }) => {
  await page.goto("/track/trading");
  await page.getByRole("button", { name: "Add plan" }).click();
  const plan = page.getByRole("dialog", { name: "Plan a trade" });
  await plan.getByRole("radio", { name: "Forex" }).check({ force: true });
  await plan.getByRole("radio", { name: "Long" }).check({ force: true });
  await pickInstrument(plan, "EURUSD");
  await plan.getByLabel("Entry price").fill("1.0690");
  // The remembered values come in late, as on a slow connection.
  await page.route("**/track/trading", async (route) => {
    await new Promise((done) => setTimeout(done, 1500));
    await route.continue();
  }, { times: 1 });
  await plan.getByRole("button", { name: "Work out the lots" }).click();

  const sheet = page.getByRole("dialog", { name: "Position size" });
  const field = (name: string) => sheet.getByRole("textbox", { name, exact: true });
  await expect(sheet.getByLabel("Instrument")).toHaveValue("EURUSD");
  await expect(sheet.getByText("Add the entry and the stop.")).toBeVisible();
  await field("Stop").fill("1.0710");
  await expect(sheet.getByText("Above the entry of a long")).toBeVisible();
  await field("Stop").fill("1.0670");
  await expect(sheet.getByText("Above the entry of a long")).toBeHidden();
  await expect(sheet.getByText("Add your balance.")).toBeVisible();
  await field("Balance").fill("10,000");
  await expect(sheet.getByText("Risks €99.34 of €100.00 · 20.0 pips")).toBeVisible();
  // Enter in a field must not save the plan underneath.
  await field("Balance").press("Enter");
  await field("Balance").press("ControlOrMeta+Enter");
  await expect(sheet).toBeHidden();
  await expect(plan).toBeVisible();
  await expect(plan.getByLabel("Lots")).toHaveValue("0.53");
  await expect(plan.getByLabel("Stop")).toHaveValue("1.0670");
  await plan.getByRole("button", { name: "Save" }).click();
  await expect(plan).toBeHidden();

  // The page scrolls again once both sheets are gone.
  await expect.poll(() => page.evaluate(() => document.body.style.position)).toBe("");
  await page.reload();
  await page.getByRole("button", { name: "Position size" }).click();
  await expect(field("Balance")).toHaveValue("10000");
  await pickInstrument(sheet, "GBPJPY");
  await sheet.getByText("Pips", { exact: true }).click();
  await field("Pips to the stop").fill("50");
  await expect(sheet.getByText("0.34", { exact: true })).toBeVisible();
  await expect(sheet.getByText(/daily rate of Tue 22 Dec/)).toBeVisible();
  await field("1 JPY in EUR").fill("0.01");
  await expect(sheet.getByText("0.20", { exact: true })).toBeVisible();
});

test("a size from the Trading page becomes a plan, and the next plan starts empty", async ({ page }) => {
  await page.goto("/track/trading");
  await page.getByRole("button", { name: "Position size" }).click();
  const sheet = page.getByRole("dialog", { name: "Position size" });
  const field = (name: string) => sheet.getByRole("textbox", { name, exact: true });
  const start = sheet.getByRole("button", { name: /^Use (these|0\.20) lots$/ });
  await expect(start).toBeDisabled();
  await pickInstrument(sheet, "GBPUSD");
  await field("Entry price").fill("1.2700");
  await field("Stop").fill("1.2750");
  await sheet.getByLabel("Account currency").selectOption("USD");
  await field("Balance").fill("20000");
  await field("Risk").fill("0.5");
  await start.click();

  // $100 over 50 pips. The stop is above the entry, so it's a short.
  const plan = page.getByRole("dialog", { name: "Plan a trade" });
  await expect(sheet).toBeHidden();
  await expect(plan.getByLabel("Lots")).toHaveValue("0.20");
  await expect(plan.getByLabel("Instrument")).toHaveValue("GBPUSD");
  await expect(plan.getByLabel("Entry price")).toHaveValue("1.2700");
  await expect(plan.getByLabel("Stop")).toHaveValue("1.2750");
  await expect(plan.getByRole("radio", { name: "Short" })).toBeChecked();
  await plan.getByRole("button", { name: "Save" }).click();
  await expect(plan).toBeHidden();
  await expect.poll(() => page.evaluate(() => document.body.style.position)).toBe("");
  await expect(page.getByRole("region", { name: "Your days" }).getByText(/GBPUSD/).first()).toBeVisible();

  await page.getByRole("button", { name: "Add plan" }).click();
  await expect(plan.getByLabel("Instrument")).toHaveValue("");
  await expect(plan.getByRole("radio", { name: "Short" })).not.toBeChecked();
});

test("add a prop firm's rules to an account, and a loss takes off what's left", async ({ page }) => {
  await page.goto("/track/trading/lists");
  await page.getByRole("button", { name: "Add an account" }).filter({ visible: true }).first().click();
  const adding = page.getByRole("dialog", { name: "Add an account" });
  await adding.getByLabel("Name").fill("Eval 50K");
  await adding.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("link", { name: /^Eval 50K/ }).click();

  await page.getByRole("button", { name: "Add the firm’s rules" }).click();
  const rules = page.getByRole("dialog", { name: "Firm’s rules" });
  await rules.getByLabel("Firm", { exact: true }).fill("Example Funding");
  await rules.getByLabel(/^Account size/).fill("50,000");
  await rules.getByLabel("Profit target").fill("3000");
  await rules.getByLabel("Daily loss limit").fill("1000");
  await rules.getByLabel("Maximum drawdown").fill("60000");
  await rules.getByRole("button", { name: "Save" }).click();
  await expect(rules.getByRole("alert")).toContainText("smaller than the account");
  await rules.getByLabel("Maximum drawdown").fill("2000");
  await rules.getByRole("button", { name: "Save" }).click();
  const left = page.getByRole("region", { name: "Left to lose today" });
  await expect(left).toContainText("$1,000");

  await left.getByRole("button", { name: "Log a trade" }).click();
  const form = page.getByRole("dialog", { name: "Log a trade" });
  const now = minutesAgo(0);
  // A real account only counts live trades, so that's what a new one is.
  await expect(form.getByRole("radio", { name: "Live" })).toBeChecked();
  await pickInstrument(form, "MES");
  await form.getByLabel("Entry time").fill(now);
  await form.getByLabel(/^Exit time/).fill(now);
  await form.getByLabel(/^P&L before fees/).fill("-350");
  await form.getByLabel(/^Fees/).fill("10");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/track\/trading\/\d+$/);

  // The journal is in Paper mode, where real accounts don't show.
  await page.goto("/track/trading/lists");
  await page.getByRole("link", { name: /^Eval 50K/ }).click();
  await expect(left).toContainText("$640");
  await expect(left).toContainText("−$360");

  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Remove the rules" }).click();
  await expect(page.getByRole("button", { name: "Add the firm’s rules" })).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(left).toContainText("$640");
});

test("a practice account: lose it, see why, start again, pass, get funded and take a payout", async ({ page, playwright }) => {
  const token = await createToken(page, "E2E practice", "Read and write");
  const api = await playwright.request.newContext({ baseURL: "http://localhost:3100", extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
  const rules = {
    name: "Practice eval",
    firm: "Example Funding",
    source: { link: null, date: "2026-12-01" },
    market: "futures",
    currency: "USD",
    size: 50_000,
    day: { startsAt: "18:00", timeZone: "America/New_York" },
    fees: { evaluation: 150, reset: 90 },
    stages: [
      { kind: "evaluation", target: { money: 3000 }, maxLoss: { limit: { money: 2000 }, floor: "end_of_day", measures: "closed", stopsAtProfit: 100 } },
      { kind: "funded", maxLoss: { limit: { money: 2000 }, floor: "end_of_day", measures: "closed", stopsAtProfit: 100, afterPayoutProfit: 100, onBreak: "end" }, payout: { share: 50, split: 90 } },
    ],
  };
  const setUp = async (data: object) => (await api.post("/api/v1/trading/practice-accounts", { data })).json();
  // What the page doesn't say is asked for, and nothing is saved.
  expect(await setUp({ rules })).toMatchObject({ saved: false, account: null, review: { missing: [expect.stringContaining("maximum loss is reached")] } });
  Object.assign(rules.stages[0].maxLoss, { onBreak: "end" });
  const { account } = await setUp({ rules, commit: true });
  /** A paper trade that closes now. It goes to the account by itself. */
  const trade = async (pnl: number) => {
    const now = new Date().toISOString();
    const response = await api.post("/api/v1/trades", { data: { kind: "paper", instrument: "MES", direction: "long", entryAt: now, exitAt: now, entryPrice: 6000, exitPrice: 6000 + pnl / 5, size: 1, pnl } });
    expect((await response.json()).trade.account.name).toBe("Practice eval");
  };

  const open = () => page.goto(`/track/trading/account/${account.accountId}`);
  const hero = page.getByRole("region", { name: "Left to lose today" });
  await page.goto("/track/trading");
  await page.getByRole("region", { name: "Room and news" }).getByRole("link", { name: /^Practice eval/ }).click();
  await expect(hero).toContainText("$2,000");

  // The form says beforehand what the stop would do.
  await hero.getByRole("button", { name: "Log a trade" }).click();
  const form = page.getByRole("dialog", { name: "Log a trade" });
  await pickInstrument(form, "MES");
  await form.getByRole("radio", { name: "Long" }).check({ force: true });
  await form.getByLabel("Contracts").fill("10");
  await form.getByLabel("Entry price").fill("6000");
  await form.getByLabel("Stop").fill("5990");
  await expect(form.getByText("A full stop loses $500 and leaves $1,500 today")).toBeVisible();
  await form.getByLabel("Stop").fill("5950");
  await expect(form.getByText("A full stop loses $2,500 and ends the account")).toBeVisible();
  await form.getByRole("button", { name: "Close" }).click();

  await trade(-2150);
  await open();
  await expect(hero).toContainText("Failed");
  const why = hero.locator("dl");
  await expect(why).toContainText("Drawdown floor");
  await expect(why).toContainText("$150.00");
  await expect(why).toContainText(/Would have cost\s*\$150/);
  await expect(why.getByRole("link", { name: "MES long" })).toBeVisible();

  await hero.getByRole("button", { name: /^Start again · \$90/ }).click();
  await expect(hero).toContainText("On track");
  await trade(3100);
  await open();
  await expect(hero).toContainText("Passed");
  await hero.getByRole("button", { name: "Start funded" }).click();
  await expect(hero).toContainText("On track");
  await trade(1000);
  await open();
  await page.getByRole("button", { name: "Take a practice payout" }).click();
  const payout = page.getByRole("dialog", { name: "Practice payout" });
  await expect(payout.getByLabel(/^Amount/)).toHaveValue("500");
  await expect(payout).toContainText("$450.00, 90%");
  await payout.getByRole("button", { name: "Take it" }).click();
  await expect(payout).toBeHidden();
  const attempts = page.getByRole("region", { name: "Attempts" });
  await expect(attempts).toContainText("$450");
  await expect(attempts.getByRole("listitem")).toHaveCount(2);
  await expect(hero).toContainText("$50,500");

  // Out of the way of what comes after: its trades would go here.
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Stop this attempt" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Stop it" }).click();
  await expect(hero).toContainText("Stopped");
  await revokeInUi(page, "E2E practice");
  await api.dispose();
});

test("a bank holiday is marked closed, with nothing to explain", async ({ page }) => {
  // The tests trade every day, so this is read from the calendar, which always knows.
  await page.goto("/track/trading?month=2026-01");
  await page.getByRole("button", { name: /^1 Jan 2026.*Market closed, New Year’s Day/ }).click();
  await expect(page.getByRole("region", { name: "Thu 1 Jan" })).toContainText("New Year’s Day, no trades");
});

test("the study desk: a playlist, a note and a rule from a video, a trade to look at again and the next day's plan", async ({ page }) => {
  // The tests trade every day; on a closed one Trading opens on this by itself.
  await page.goto("/track/trading?view=desk");
  const learn = page.getByRole("region", { name: "Continue learning" });
  await learn.getByRole("button", { name: "Add a playlist" }).click();
  const choose = page.getByRole("dialog", { name: "Your playlist" });
  await choose.getByLabel("YouTube playlist link").fill("https://example.com");
  await choose.getByRole("button", { name: "Use this playlist" }).click();
  await expect(choose.getByRole("alert")).toContainText("isn't a YouTube playlist");
  await choose.getByLabel("YouTube playlist link").fill("https://www.youtube.com/playlist?list=PLexample-playlist");
  await choose.getByRole("button", { name: "Use this playlist" }).click();
  await expect(choose).toBeHidden();
  await expect(learn.getByRole("heading", { name: "Lesson 1", exact: true })).toBeVisible();

  // It plays on its own page. The player is a stand-in that says where it is, as YouTube's does.
  await page.route("https://www.youtube-nocookie.com/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<script>
        const say = (seconds) => parent.postMessage(JSON.stringify({ event: "infoDelivery", info: { currentTime: seconds } }), "*");
        addEventListener("message", ({ data }) => {
          const { event, func, args } = JSON.parse(data);
          if (event === "listening") say(247.6);
          if (func === "seekTo") say(args[0]);
        });
      </script>`,
    }),
  );
  await learn.getByRole("link", { name: "Watch “Lesson 1”" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Lesson 1" })).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(0);
  await page.getByRole("button", { name: "Play “Lesson 1”" }).click();
  const time = page.getByLabel("Time in the video");
  await expect(time).toHaveValue("4:07");
  await page.getByLabel("Note at this moment").fill("The sweep comes first");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const moments = page.getByRole("region", { name: "Your notes" });
  await expect(moments).toContainText("The sweep comes first");
  await time.fill("9:99");
  await page.getByLabel("Note at this moment").fill("Not a time");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("region", { name: "Video" }).getByRole("alert")).toContainText("Write the time as 4:07");
  await time.fill("1:30");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await moments.getByRole("button", { name: "Go to 1:30" }).click();
  await expect(time).toHaveValue("1:30");
  await moments.getByRole("button", { name: "Remove the note at 1:30" }).click();
  await expect(moments).not.toContainText("Not a time");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(moments).toContainText("Not a time");
  await expect(page.getByRole("link", { name: /Open it on YouTube/ })).toHaveAttribute("href", /v=example-001&list=PLexample-playlist/);
  await page.goto("/track/trading?view=desk");

  // He's further along already.
  await learn.getByRole("button", { name: "All videos" }).click();
  const all = page.getByRole("dialog", { name: "All videos" });
  await all.getByRole("button", { name: "I’m here: Lesson 7" }).click();
  await expect(all.getByRole("checkbox", { name: "Watched: Lesson 6", exact: true })).toBeChecked();
  await all.getByRole("button", { name: "Close" }).click();
  // The page behind a sheet takes nothing until it has gone.
  await expect(all).toBeHidden();
  await expect(learn.getByRole("heading", { name: "Lesson 7" })).toBeVisible();

  await learn.getByLabel("What did you take from it?").fill("Sweeps need a close back inside");
  await learn.getByLabel("A rule to try (optional)").fill("Wait for the 5m close");
  await learn.getByRole("button", { name: "Watched, go to the next" }).click();
  await expect(learn.getByRole("heading", { name: "Lesson 8" })).toBeVisible();
  await expect(learn.getByLabel("What did you take from it?")).toHaveValue("");
  const notes = page.getByRole("region", { name: "Your notes" });
  await expect(notes).toContainText("Sweeps need a close back inside");
  await expect(notes).toContainText("Wait for the 5m close");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(learn.getByRole("heading", { name: "Lesson 7" })).toBeVisible();
  await expect(notes).not.toContainText("Sweeps need a close back inside");

  await page.getByRole("button", { name: /^Plan \w+day$/ }).click();
  const plan = page.getByRole("dialog", { name: /^Plan \w+day$/ });
  await plan.getByLabel("Plan for the session").fill("One setup, after the open");
  await plan.getByRole("button", { name: "2", exact: true }).click();
  await plan.getByRole("button", { name: "Save the plan" }).click();
  await expect(plan).toBeHidden();
  await expect(page.getByText("2 trades at most")).toBeVisible();

  // The result waits for his answer, which the trade's page then shows.
  const look = page.getByRole("region", { name: "Look again" });
  if (await look.getByText("Result hidden").isVisible()) {
    await look.getByRole("button", { name: "No, leave it" }).click();
    await expect(look.getByText("Result hidden")).toBeHidden();
    await look.getByRole("link", { name: "Open the trade" }).click();
    await expect(page.getByText("You’d leave it")).toBeVisible();
  }
  await page.goto("/track/trading?view=journal");
  await expect(page.getByRole("region", { name: "Today’s session" })).toBeVisible();
});

test("the playbook: conditions on a setup, ticked on a trade, and a drawing on its screenshot", async ({ page }) => {
  await page.goto("/track/trading/lists?show=setups");
  await page.getByRole("button", { name: "Add a setup" }).first().click();
  const adding = page.getByRole("dialog", { name: "Add a setup" });
  await adding.getByLabel("Name").fill("E2E sweep");
  await adding.getByRole("button", { name: "Add", exact: true }).click();
  await expect(adding).toBeHidden();
  await page.getByRole("link", { name: /^E2E sweep/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E sweep" })).toBeVisible();
  await expect(page.getByText("No trades yet")).toBeVisible();
  await page.getByRole("button", { name: "Add conditions" }).click();
  const edit = page.getByRole("dialog", { name: "Edit setup" });
  await edit.getByLabel("What it is, and why it works").fill("Stops go first.");
  await edit.getByLabel("Add a condition").fill("Low swept");
  await edit.getByRole("button", { name: "Add condition" }).click();
  // The last one doesn't need the plus.
  await edit.getByLabel("Add a condition").fill("Gap inverted");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toBeHidden();
  const before = page.getByRole("region", { name: "Before you take it" });
  await expect(before.getByRole("listitem")).toHaveText([/Low swept/, /Gap inverted/]);
  const setupUrl = page.url();

  await page.goto("/track/trading");
  await page.getByRole("button", { name: "Log a trade" }).first().click();
  const form = page.getByRole("dialog", { name: "Log a trade" });
  await form.getByLabel("Choose screenshots").setInputFiles({ name: "chart.png", mimeType: "image/png", buffer: await png() });
  await pickInstrument(form, "MES");
  await form.getByRole("radio", { name: "Long" }).check({ force: true });
  await form.getByLabel("Contracts").fill("1");
  await form.getByLabel("Entry time").fill("2026-01-06T14:35");
  await form.getByLabel(/^Exit time/).fill("2026-01-06T14:50");
  await form.getByLabel("Entry price").fill("6000");
  await form.getByLabel("Exit price").fill("6010");
  await form.getByLabel(/^P&L before fees/).fill("50");
  await form.getByLabel("Setup").fill("E2E sweep");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/track\/trading\/\d+$/);

  const conditions = page.getByRole("region", { name: "Conditions" });
  await expect(conditions).toContainText("Not checked");
  await conditions.getByRole("checkbox", { name: "Low swept" }).click();
  await expect(conditions).toContainText("1 of 2 there");
  await expect(conditions.getByRole("checkbox", { name: /Gap inverted/ })).toContainText("Missing");
  // The rule about the strategy marks itself.
  const strategy = page.getByRole("region", { name: "Rules" }).locator("div").filter({ hasText: /^Followed my strategy/ }).last();
  await expect(strategy).toContainText("1 condition was missing");
  await expect(strategy).toContainText("Broken");
  await conditions.getByRole("checkbox", { name: /Gap inverted/ }).click();
  await expect(strategy).toContainText("Every condition was there");
  await conditions.getByRole("checkbox", { name: /Gap inverted/ }).click();
  await expect(strategy).toContainText("Broken");

  await page.getByRole("button", { name: "Screenshot 1" }).click();
  const viewer = page.getByRole("dialog", { name: "Screenshot", exact: true });
  await viewer.getByRole("button", { name: "Draw on it" }).click();
  const draw = page.getByRole("dialog", { name: "Draw on the screenshot" });
  await expect(draw.getByRole("button", { name: "Save" })).toBeDisabled();
  await draw.getByRole("radio", { name: "Box" }).check({ force: true });
  const canvas = (await draw.getByTestId("canvas").boundingBox())!;
  const drag = async (from: number, to: number) => {
    await page.mouse.move(canvas.x + canvas.width * from, canvas.y + canvas.height * from);
    await page.mouse.down();
    await page.mouse.move(canvas.x + canvas.width * to, canvas.y + canvas.height * to, { steps: 4 });
    await page.mouse.up();
  };
  await drag(0.2, 0.6);
  await drag(0.3, 0.8);
  await expect(draw.getByTestId("canvas").locator("svg g")).toHaveCount(2);
  await draw.getByRole("button", { name: "Undo" }).click();
  await draw.getByRole("button", { name: "Save" }).click();
  await expect(draw).toBeHidden();
  await expect(viewer.getByRole("img", { name: "Screenshot, larger, with your drawing" })).toBeVisible();
  await expect(viewer.locator("svg g path").first()).toHaveAttribute("d", /^M.*Z$/);
  await viewer.getByRole("button", { name: "Close" }).click();

  await page.goto(setupUrl);
  await expect(before.getByRole("listitem").first()).toContainText("there 1 of 1");
  await expect(page.getByRole("region", { name: "Its latest trades" }).getByRole("link", { name: /MES/ })).toBeVisible();
});

test("MetaTrader 5 connects with a token of its own, and a demo account's trades are left out", async ({ page, playwright }) => {
  await page.goto("/settings/trading");
  const section = page.getByRole("region", { name: "MetaTrader 5" });
  expect((await page.request.get((await section.getByRole("link", { name: "Download" }).getAttribute("href"))!)).ok()).toBe(true);
  await section.getByRole("button", { name: "Make a token" }).click();
  const sheet = page.getByRole("dialog", { name: "Connect MetaTrader 5" });
  await sheet.getByRole("button", { name: "Show" }).click();
  const token = (await sheet.getByTestId("new-token").textContent())!;
  await copyAndClose(sheet);
  // As MetaTrader asks: without his cookie.
  const outside = await playwright.request.newContext({ baseURL: "http://localhost:3100" });
  const send = (bearer: string) => outside.post("/api/mt5/trades", { headers: { authorization: `Bearer ${bearer}` }, data: { account: { login: "51234567", server: "E2E-Demo", currency: "USD", mode: "demo" }, offsetMinutes: 120, trades: [] } });
  expect((await send("mt5_wrong")).status()).toBe(401);
  expect(await (await send(token)).json()).toMatchObject({ ok: true, skipped: "demo" });
  await outside.dispose();
  await page.reload();
  await expect(section).toContainText("E2E-Demo ··4567");
  await expect(section).toContainText("Its trades are left out");
  await section.getByRole("button", { name: "Revoke" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Revoke token" }).click();
  await expect(section.getByRole("button", { name: "Revoke" })).toHaveCount(0);
});
