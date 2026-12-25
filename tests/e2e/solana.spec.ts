import { expect, test, type Page } from "@playwright/test";
import { fakeBackup, fakeList } from "../fake-journal";
import { WALLET } from "../fixtures/solana/wallet";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
});

/** Through the door to the other side, from the page that's open or from `path`. */
async function openSide(page: Page, side: string, path?: string) {
  if (path) await page.goto(path);
  await page.getByRole("link", { name: `Go to ${side}` }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: side })).toBeVisible();
}

test("a wallet from its address to a trade with notes that outlive a rebuild", async ({ page }) => {
  await page.goto("/settings/solana");
  const main = page.getByRole("main");
  const address = main.getByLabel("Public address");

  // A secret key pasted by mistake is cleared, and never sent.
  const sent: string[] = [];
  page.on("request", (request) => sent.push(request.postData() ?? ""));
  const secret = "4".repeat(87);
  await address.fill(secret);
  await main.getByRole("button", { name: "Save wallet" }).click();
  await expect(main.getByRole("alert")).toContainText("it wasn't sent");
  await expect(address).toHaveValue("");
  expect(sent.some((body) => body.includes(secret))).toBe(false);

  await address.fill(WALLET);
  await main.getByRole("button", { name: "Save wallet" }).click();
  // The import starts by hand, or by itself if the day's sync is due: either way it ends here.
  const sync = main.getByRole("button", { name: /^Sync now$|^Syncing…$/ });
  await expect(sync).toBeVisible();
  if ((await sync.textContent()) === "Sync now") await sync.click();
  await expect(main.getByRole("status").filter({ hasText: "Synced just now" })).toBeVisible({ timeout: 20_000 });
  await expect(main.getByRole("region", { name: "In the journal" })).toContainText("2 trades from 7 transactions");

  // They have a side of the journal to themselves. The other one is in paper and shows none of them.
  await page.goto("/track/trading?days=all&month=2026-01");
  await expect(page.getByText("Paper money")).toBeVisible();
  await expect(page.getByRole("region", { name: "Your days" }).getByRole("link", { name: /^T/ })).toHaveCount(0);
  await openSide(page, "Solana");
  await expect(page).toHaveURL(/\/track\/trading\/solana$/);
  await expect(page.getByText("Paper money")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Still open" }).getByRole("listitem")).toHaveCount(1);
  // Trading opens on the side that was open last.
  await page.goto("/track");
  await page.getByRole("main").getByRole("link", { name: /^Trading/ }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/track\/trading\/solana$/);

  // Trades from January.
  await page.goto("/track/trading/solana?days=all&month=2026-01");
  const days = page.getByRole("region", { name: "Your days" });
  await page.getByRole("button", { name: "Show as a list" }).click();
  await expect(days.getByRole("link", { name: /^T/ })).toHaveCount(2);
  await days.getByRole("link", { name: /Won/ }).click();
  await page.getByRole("button", { name: "Show money" }).click();
  await expect(page.getByRole("region", { name: "Result" })).toContainText("+€1.19");
  await expect(page.getByRole("region", { name: "Buys and sells" }).getByRole("listitem")).toHaveCount(2);

  await page.getByRole("button", { name: "Edit trade" }).click();
  const sheet = page.getByRole("dialog", { name: "Edit trade" });
  await sheet.getByLabel("Lesson").fill("Sold into strength");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  const trade = page.url();

  await page.goto("/settings/solana");
  await page.getByRole("button", { name: "Rebuild trades" }).click();
  await expect(page.getByText("2 trades rebuilt")).toBeVisible();
  await page.goto(trade);
  await expect(page.getByText("Sold into strength")).toBeVisible();

  // Removed, it can be put back.
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Remove trade" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  await page.waitForURL(/\/track\/trading\/solana$/);
  await page.goto("/settings/solana");
  await page.getByRole("button", { name: "Put back" }).click();
  await expect(page.getByText("1 put back")).toBeVisible();
  await page.goto(trade);
  await expect(page.getByText("Sold into strength")).toBeVisible();

  await page.goto("/track/trading/solana?days=all");
  const totals = page.getByRole("region", { name: "Totals" });
  await expect(totals).toContainText("Rules not checked yet");
  await totals.getByRole("button", { name: "Show money" }).click();
  await expect(totals).toContainText("+0.008 SOL");
});

test("Solana has its own plan, wrap-up and rules", async ({ page }) => {
  await page.goto("/track/trading/solana");
  await page.getByRole("button", { name: "Plan the session" }).click();
  const session = page.getByRole("dialog", { name: "Trading session" });
  await expect(session.getByText("Bias")).toHaveCount(0);
  await session.getByLabel("Plan for the session").fill("Two tokens at most");
  await session.getByRole("button", { name: "Start the session" }).click();
  await expect(page.getByRole("region", { name: "Today’s session" })).toContainText("Two tokens at most");
  await page.getByRole("button", { name: /^No trades today/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "No setup" }).click();
  await expect(page.getByRole("button", { name: /^No trades today/ })).toContainText("No setup");

  await page.goto("/track/trading/lists?side=solana");
  await page.getByRole("button", { name: "Add a rule" }).filter({ visible: true }).first().click();
  const adding = page.getByRole("dialog", { name: "Add a rule" });
  await adding.getByLabel("Name").fill("Never average down");
  await adding.getByRole("button", { name: "Add", exact: true }).click();
  const rule = page.getByRole("button", { name: /^Never average down/ });
  await expect(rule).toContainText("Solana only");

  await openSide(page, "Futures & forex", "/track/trading/solana");
  await expect(page.getByText("Two tokens at most")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^No trades today.*No setup/ })).toHaveCount(0);
  await page.goto("/track/trading/lists");
  await page.getByRole("button", { name: "Rules", exact: true }).click();
  await expect(rule).toHaveCount(0);

  // For both, it shows on this side too.
  await page.goto("/track/trading/lists?side=solana");
  await rule.click();
  await page.getByRole("dialog").getByText("Both", { exact: true }).click();
  await expect(page.getByText("“Never average down” is for both")).toBeVisible();
  await page.goto("/track/trading/lists");
  await page.getByRole("button", { name: "Rules", exact: true }).click();
  await expect(rule).toBeVisible();
});

test("the old journal comes in, every trade is compared, and the extension gets its token", async ({ page, request }) => {
  await page.goto("/settings/solana");
  const old = page.getByRole("region", { name: "Old journal" });
  const file = (name: string, text: string) => ({ name, mimeType: "text/plain", buffer: Buffer.from(text) });
  await old.getByLabel("Choose the backup").setInputFiles(file("wrong.json", "{}"));
  await expect(page.getByText("That isn't a backup of the old journal")).toBeVisible();
  await old.getByLabel("Choose the backup").setInputFiles(file("backup.json", JSON.stringify(fakeBackup())));
  // The wallet's trades are here from the test above, so the notes find them at once.
  await expect(old.getByRole("listitem").filter({ hasText: "Trades with notes" })).toContainText("2");
  await expect(old.getByRole("listitem").filter({ hasText: "Screenshots" })).toContainText("0 of 2");

  await old.getByLabel("Choose the list of trades").setInputFiles(file("trades.csv", fakeList()));
  await expect(page.getByRole("region", { name: "Side by side" })).toContainText("Every trade matches");

  await page.getByRole("button", { name: "Make a token" }).click();
  const sheet = page.getByRole("dialog", { name: "Connect the extension" });
  await sheet.getByRole("button", { name: "Show" }).click();
  const token = await sheet.getByTestId("new-token").textContent();
  const answer = await request.get("/api/ext/config", { headers: { Authorization: `Bearer ${token}` } });
  expect(answer.status()).toBe(200);
  expect(await answer.json()).toMatchObject({ config: { session: { sessionGapMinutes: 90 } } });
  expect((await request.get("/api/ext/config")).status()).toBe(401);
  // Where the extension's own links to the journal lead.
  await page.goto("/extension");
  await expect(page).toHaveURL(/\/settings\/solana$/);
  await expect(page.getByRole("region", { name: "Chrome extension" })).toContainText("Last contact");
});
