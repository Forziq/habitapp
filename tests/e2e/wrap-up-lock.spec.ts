import { expect, test, type Page } from "@playwright/test";
import { yearToWrap } from "../../src/lib/wrapped";
import { createToken, revokeInUi } from "./helpers";

// Runs after trading.spec by its name: it wraps up today, which can't be taken back.

test.beforeEach(async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
});

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Dublin" }).format(new Date(Date.now() - 4 * 3_600_000));
const LINE = "Shows after your wrap-up";

async function setLock(page: Page, on: boolean) {
  await page.goto("/settings/trading");
  const box = page.getByRole("switch", { name: "Hide results until the wrap-up" });
  if ((await box.isChecked()) === on) return;
  const saved = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/settings/trading"));
  await box.click();
  expect((await saved).ok()).toBe(true);
}

// Or a failure here would hide the results from every spec after it.
test.afterEach(async ({ page }) => setLock(page, false));

/** Every dollar amount, R, pips, win rate and word for a result that can be seen or heard on the page. The trades here are in dollars and his own money in euro, which is never hidden. */
async function mentions(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const said = [document.title];
    const main = document.querySelector("main")!;
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_ELEMENT);
    for (let node = walker.nextNode() as Element | null; node; node = walker.nextNode() as Element | null) {
      for (const name of ["aria-label", "title", "alt", "placeholder"]) said.push(node.getAttribute(name) ?? "");
      if (node instanceof HTMLInputElement) said.push(node.value);
      // Only what has no block inside, so an amount split over two spans is read as one.
      if (["P", "SPAN", "TEXT", "DD", "DT", "LI", "H1", "H2", "H3", "A", "BUTTON", "TITLE"].includes(node.tagName.toUpperCase())) said.push(node.textContent ?? "");
    }
    return [...new Set(said.filter((text) => /\$\s?\d|\d\s?\$|\d(?:\.\d+)?R\b|\d\s?pips\b|\b\d+ won\b|% won\b|won %|of the target|^(Won|Lost|Up|Down|Passed|Target reached)$/.test(text)))];
  });
}

test("until the wrap-up no page says what futures and forex came to, and then they all do", async ({ page, playwright }) => {
  const token = await createToken(page, "E2E lock", "Read and write");
  const api = await playwright.request.newContext({ baseURL: "http://localhost:3100", extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
  const post = async (path: string, data: object) => {
    const response = await api.post(`/api/v1${path}`, { data });
    expect(response.ok(), `${path}: ${await response.text()}`).toBe(true);
    return response.json();
  };
  const { account } = await post("/trading/practice-accounts", {
    commit: true,
    rules: {
      name: "Lock eval", firm: "Example Funding", source: { link: null, date: "2026-12-01" }, market: "futures", currency: "USD", size: 50_000,
      day: { startsAt: "18:00", timeZone: "America/New_York" }, fees: { evaluation: 150, reset: 90 },
      stages: [{ kind: "evaluation", target: { money: 3000 }, dailyLoss: { limit: { money: 1000 }, measures: "closed", onBreak: "pause" }, maxLoss: { limit: { money: 2000 }, floor: "end_of_day", measures: "closed", stopsAtProfit: 100, onBreak: "end" }, bestDay: { percent: 50, blocks: ["pass"] }, risk: { most: { money: 500 }, onBreak: "warn" } }],
    },
  });
  const now = new Date().toISOString();
  const trade = async (pnl: number, entryAt = now) => (await post("/trades", { kind: "paper", instrument: "MES", direction: "long", entryAt, exitAt: entryAt, entryPrice: 6000, stopPrice: 5990, exitPrice: 6000 + pnl / 5, size: 1, pnl, fees: 2 })).trade.id;
  const won = await trade(100);
  await trade(-50);
  const earlier = await trade(75, "2026-11-04T15:00:00Z");
  // A setup's page has the figures of its trades, and a trade's page its conditions.
  const setup = (await (await api.patch(`/api/v1/trades/${won}`, { data: { setup: "Lock setup" } })).json()).trade.setup.id;
  expect((await api.patch(`/api/v1/trading/setups/${setup}`, { data: { conditions: [{ text: "Level held" }] } })).ok()).toBe(true);
  expect((await api.patch(`/api/v1/trades/${won}`, { data: { conditions: ["Level held"] } })).ok()).toBe(true);
  const goal = (await post("/goals", { period: today().slice(0, 7), name: "Five on paper", source: { type: "pnl", currency: "USD", kind: "paper" }, target: "5000" })).goal.id;
  await post("/goals", { period: today().slice(0, 4), name: "The year on paper", source: { type: "pnl", currency: "USD", kind: "paper" }, target: "9000" });

  const pages = ["/", "/track/trading", "/track/trading?view=journal&days=all", "/track/trading?view=desk", `/track/trading/${won}`, `/track/trading/${earlier}`, `/track/trading/setup/${setup}`, `/track/trading/day/${today()}`, "/track/trading/day/2026-11-04", "/track/trading?month=2026-11&view=journal", `/track/trading/account/${account.accountId}`, "/track/trading/lists", "/track/trading/import", "/grow", `/grow/goals/${goal}`, `/grow/reviews/month/${today().slice(0, 7)}`, `/grow/reviews/month/${today().slice(0, 7)}/go`, "/grow/reviews/month/2026-11", `/grow/wrapped/${today().slice(0, 7)}`, `/grow/wrapped/${yearToWrap(today())}`];

  await setLock(page, true);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of pages) {
      await page.goto(path);
      await page.getByRole("heading", { level: 1 }).first().waitFor();
      expect.soft(await mentions(page), `${path} at ${width}`).toEqual([]);
    }
  }

  // What stays: the count, and what can still be lost.
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Trading", exact: true })).toContainText(/\d+ trades/);
  await page.goto("/track/trading");
  await expect(page.getByRole("region", { name: "Room and news" }).getByRole("link", { name: /^Lock eval/ })).toContainText(/\d+\s*full loss(es)? left/);
  await page.goto(`/track/trading/account/${account.accountId}`);
  await expect(page.getByRole("region", { name: "Left to lose today" })).toContainText(/\d+\s*full loss(es)? left/);
  await expect(page.getByRole("button", { name: "Show money" })).toHaveCount(0);

  // A saved P&L isn't shown in the form, and saving something else keeps it.
  await page.goto(`/track/trading/${won}`);
  await page.getByRole("button", { name: "Edit trade" }).click();
  const form = page.getByRole("dialog", { name: "Edit trade" });
  await expect(form).toContainText("Saved, shows after your wrap-up");
  await form.getByLabel("Lesson").fill("Wait for the close");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form).toBeHidden();

  // The line leads to the wrap-up, and saving it shows the result there first.
  await page.getByRole("link", { name: LINE }).first().click();
  await page.waitForURL(`**/track/trading/day/${today()}#wrap-up`);
  await page.getByRole("button", { name: "Wrap up the day" }).click();
  const sheet = page.getByRole("dialog", { name: "Wrap up the day" });
  await expect(sheet).toContainText("The result shows once you’ve saved");
  await sheet.getByLabel("In a few lines").fill("One good, one not.");
  await sheet.getByRole("button", { name: "Save" }).click();
  const after = page.getByRole("dialog", { name: "What the day came to" });
  await expect(after).toContainText(/\d+ won/);
  await after.getByRole("button", { name: "Show money" }).click();
  await expect(after).toContainText(/[+−]\$\d+\.\d\d/);
  await after.getByRole("button", { name: "Done" }).click();

  for (const path of [`/track/trading/${won}`, `/track/trading/account/${account.accountId}`, "/grow", `/grow/goals/${goal}`, "/track/trading?view=journal"]) {
    await page.goto(path);
    await page.getByRole("heading", { level: 1 }).first().waitFor();
    expect((await mentions(page)).length, path).toBeGreaterThan(0);
    await expect(page.getByText(LINE)).toHaveCount(0);
  }

  await api.delete(`/api/v1/goals/${goal}`);
  await revokeInUi(page, "E2E lock");
});
