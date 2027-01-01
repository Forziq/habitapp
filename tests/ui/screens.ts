import { expect, type Locator, type Page } from "@playwright/test";
import { longDate } from "../../src/lib/dates";
import { addDays, dayFor, dublinInstant } from "../../src/lib/day";
import { addQuarters, monthToReview, quarterOf, reviewHref, weekToReview } from "../../src/lib/reviews";
import { swipeRow } from "./gestures";

export type ScreenEntry = {
  id: string;
  path: string;
  signedIn: boolean;
  /** Runs after the page loads: navigates within the screen or opens a dialog. */
  open?: (page: Page) => Promise<void>;
};

async function openDialog(page: Page, name: string | RegExp, trigger: () => Promise<void>) {
  await trigger();
  // Confirmations are alert dialogs, sheets are plain dialogs.
  await page.getByRole("dialog", { name }).or(page.getByRole("alertdialog", { name })).waitFor({ state: "visible" });
}

async function goToHabitDetail(page: Page, name = /^Drink water/) {
  await page.getByRole("link", { name }).filter({ visible: true }).first().click();
  await page.waitForURL(/\/habits\/\d+$/);
  await page.getByRole("heading", { level: 1 }).waitFor();
}

/** Keeps a tab pressed until its menu is there. `recent`: pages he has gone back to. */
async function holdTab(page: Page, name: string, recent: string[] = []) {
  await page.evaluate((hrefs) => localStorage.setItem("recent-pages", JSON.stringify(Object.fromEntries(hrefs.map((href, i) => [href, { score: 9 - i, at: Date.now() }])))), recent);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name, exact: true }).click({ delay: 600 });
  await page.getByRole("menu").waitFor();
}

/** A trade's row in the journal, not a plan's. */
const tradeRow = (page: Page, name: RegExp) => page.getByRole("region", { name: /^(Your days|Days)$/ }).locator('a[href^="/track/trading/"]:not([href*="/plan/"])').filter({ hasText: name }).first();

/** Lists the month's days, and goes back a month or two if the row is in an earlier one. */
async function listUntil(page: Page, row: Locator) {
  const days = page.getByRole("region", { name: "Your days" });
  await days.getByRole("button", { name: "Show as a list" }).click();
  await days.getByRole("button", { name: "Show the calendar" }).waitFor();
  for (let back = 0; back < 2 && (await row.count()) === 0; back++) {
    const heading = await days.getByRole("heading", { level: 3 }).textContent();
    await days.getByRole("button").nth(1).click();
    await expect(days.getByRole("heading", { level: 3 })).not.toHaveText(heading ?? "");
  }
}

/** The latest futures trade: it has a screenshot and a review. */
async function goToTrade(page: Page) {
  await listUntil(page, tradeRow(page, /^MES/));
  await tradeRow(page, /^MES/).click();
  await page.waitForURL(/\/track\/trading\/\d+$/);
  await page.getByRole("heading", { level: 1, name: /^MES/ }).waitFor();
}

/** The wallet's trade that closed: amounts in SOL and euro, fees and every buy and sell. */
async function goToSolana(page: Page) {
  await listUntil(page, tradeRow(page, /^GIGACAT.*Won/));
  await tradeRow(page, /^GIGACAT.*Won/).click();
  await page.waitForURL(/\/track\/trading\/\d+$/);
  await page.getByRole("region", { name: "Buys and sells" }).waitFor();
}

/** A trade with a screenshot and little else. */
async function goToGaps(page: Page) {
  await listUntil(page, tradeRow(page, /^MGC/));
  await tradeRow(page, /^MGC/).click();
  await page.waitForURL(/\/track\/trading\/\d+$/);
  await page.getByRole("heading", { name: "Needs details" }).waitFor();
}

/** The setup with conditions, an example and trades. */
async function goToSetup(page: Page) {
  await page.getByRole("link", { name: /^Opening range break/ }).click();
  await page.waitForURL(/\/track\/trading\/setup\/\d+/);
  await page.getByRole("heading", { level: 1, name: "Opening range break" }).waitFor();
}

/** The next video of his playlist, with notes at three moments. */
async function goToVideo(page: Page) {
  await page.getByRole("link", { name: /^Watch / }).click();
  await page.waitForURL(/\/track\/trading\/video\/\d+$/);
  await page.getByRole("button", { name: "Go to 7:45" }).waitFor();
}

/** The picture he drew on, in the sheet he draws in. */
async function drawOnIt(page: Page) {
  await goToBacktest(page);
  await openDialog(page, "Screenshot", () => page.getByRole("button", { name: /^Screenshot 1/ }).click());
  await openDialog(page, "Draw on the screenshot", click(page, "button", "Change the drawing"));
}

/** The study desk, which a closed day opens on by itself. */
const DESK = "/track/trading?view=desk";

const openNews = (page: Page) => openDialog(page, "News", click(page, "button", "All news"));

async function showNewsWeek(page: Page) {
  await openNews(page);
  await page.getByRole("dialog", { name: "News", exact: true }).getByText("This week", { exact: true }).click();
}

/** As the demo has it: weeks from Monday, reviewed on Sunday. */
const reviewedDay = dayFor(new Date(), 4);
const WEEK_REVIEW = reviewHref("week", weekToReview(reviewedDay, "monday", 6));
/** The last one that's finished: this quarter's is under way. */
const QUARTER_REVIEW = reviewHref("quarter", addQuarters(quarterOf(reviewedDay), -1));
const MONTH_REVIEW = reviewHref("month", monthToReview(reviewedDay));

/** On to the review's step with this name, or its last one. */
async function reviewStep(page: Page, heading?: RegExp) {
  const next = page.getByRole("button", { name: "Next", exact: true });
  while (await next.isVisible()) {
    const title = page.getByRole("heading", { level: 1 });
    const before = (await title.textContent()) ?? "";
    if (heading?.test(before)) return;
    await next.click();
    await expect(title).not.toHaveText(before);
  }
}

/** On to a card, once its figure has counted up. */
async function wrappedCard(page: Page, heading?: RegExp) {
  await reviewStep(page, heading);
  await expect(page.locator("[data-counting]")).toHaveCount(0);
}

/** The cards that each look different, and a year without any. In January the demo's year is a thin one: a card that isn't there leaves the last one open. */
const wrappedScreens: ScreenEntry[] = [
  { id: "wrapped", path: "/grow/wrapped", signedIn: true },
  { id: "wrapped-best-month", path: "/grow/wrapped", signedIn: true, open: (page) => wrappedCard(page, /best month/) },
  { id: "wrapped-streak", path: "/grow/wrapped", signedIn: true, open: (page) => wrappedCard(page, /longest streak/) },
  { id: "wrapped-goals", path: "/grow/wrapped", signedIn: true, open: (page) => wrappedCard(page, /aimed for/) },
  { id: "wrapped-trading", path: "/grow/wrapped", signedIn: true, open: (page) => wrappedCard(page, /trading came to/) },
  { id: "wrapped-money", path: "/grow/wrapped", signedIn: true, open: (page) => wrappedCard(page, /came in and went out/) },
  { id: "wrapped-media", path: "/grow/wrapped", signedIn: true, open: (page) => wrappedCard(page, /liked best/) },
  { id: "wrapped-lessons", path: "/grow/wrapped", signedIn: true, open: (page) => wrappedCard(page, /learned/) },
  { id: "wrapped-rings", path: "/grow/wrapped", signedIn: true, open: (page) => wrappedCard(page) },
  { id: "wrapped-month", path: `/grow/wrapped/${monthToReview(reviewedDay)}`, signedIn: true },
  { id: "wrapped-empty", path: "/grow/wrapped/2020", signedIn: true },
];

const openBrokenRules = (page: Page) => openDialog(page, "What broken rules cost", click(page, "button", /^What broken rules cost/));

async function showMoney(page: Page) {
  await click(page, "button", "Show money")();
  await page.getByRole("button", { name: "Hide money" }).waitFor();
}

/** One of the ways to look at where the result comes from. */
const breakdown = (name: string) => async (page: Page) => {
  const region = page.getByRole("region", { name: "Where it comes from" });
  await region.locator("label").filter({ hasText: name, visible: true }).click();
};

async function openAccount(page: Page, name: string) {
  await page.getByRole("link", { name: new RegExp(`^${name}`) }).click();
  await page.waitForURL(/\/track\/trading\/account\/\d+$/);
  await page.getByRole("heading", { level: 1, name }).waitFor();
}

/** From the plus of Media, by what it says in its menu. */
const addToMedia = (page: Page, item: string) => async () => {
  await page.getByRole("button", { name: "Add", exact: true }).filter({ visible: true }).first().click();
  await page.getByRole("menuitem", { name: item }).click();
};

async function findTitle(page: Page, kind: "book" | "film", query: string) {
  await openDialog(page, `Add a ${kind}`, addToMedia(page, `Add a ${kind}`));
  await page.getByLabel("Find it").fill(query);
  await page.getByRole("list", { name: "Found" }).waitFor();
}

/** From Brain, by the title of what's on the open shelf. */
async function openTitle(page: Page, title: string) {
  await page.getByRole("link", { name: new RegExp(title) }).filter({ visible: true }).first().click();
  await page.waitForURL(/\/brain\/(books|media)\/\d+$/);
  await page.getByRole("heading", { level: 1, name: new RegExp(title) }).waitFor();
}

/** A title with something in the air round its poster, once that's drawn. */
async function openScene(page: Page) {
  await openCollection(page, "Tidewatch");
  await page.getByRole("link", { name: /^The Ninth Wave/ }).last().click();
  await page.getByRole("heading", { level: 1, name: "The Ninth Wave" }).waitFor();
  await page.locator(".scene-front[data-drawn]").waitFor({ state: "attached" });
}

/** New backgrounds, once all of them are drawn: one of the six has none. */
async function drawnSmall(page: Page) {
  await expect(page.locator(".scene-front[data-drawn]")).toHaveCount(5);
}

/** A theme's or a collection's own page. */
async function openCollection(page: Page, name: string) {
  await page.getByRole("link", { name: name === "Comfort" ? "Open the theme" : new RegExp(`^${name}`) }).filter({ visible: true }).first().click();
  await page.waitForURL(/\/brain\/collections\/\d+$/);
  await page.getByRole("heading", { level: 1, name }).waitFor();
}

/** A page the way Claude designed it, once the app has looked it over. */
async function openDesigned(page: Page, name: "Redline" | "Rainy days") {
  if (name === "Rainy days") {
    await page.getByRole("button", { name, exact: true }).click();
    await page.waitForURL(/theme=\d+/);
  }
  await page.getByRole("link", { name: name === "Redline" ? /^Redline \d of/ : "Open the theme" }).filter({ visible: true }).first().click();
  await page.waitForURL(/\/brain\/collections\/\d+$/);
  await expect(page.locator("iframe[data-design]")).toHaveCSS("opacity", "1");
  await page.frameLocator("iframe[data-design]").getByRole("heading", { level: 1, name }).waitFor();
}

async function openDesignMenu(page: Page, item: string) {
  await openDesigned(page, "Redline");
  await openDialog(page, item, async () => {
    await page.getByRole("button", { name: "More actions" }).filter({ visible: true }).click();
    await page.getByRole("menuitem", { name: item }).click();
  });
}

async function openTheme(page: Page) {
  await page.getByRole("button", { name: "Comfort", exact: true }).click();
  await page.waitForURL(/theme=\d+/);
}

/** One title's place in the collection, from Edit. */
async function openPlace(page: Page, title: string) {
  await openCollection(page, "Tidewatch");
  await page.getByRole("button", { name: "Edit the titles" }).filter({ visible: true }).click();
  await openDialog(page, title, () => page.getByRole("button", { name: new RegExp(`^${title}`) }).click());
}

/** From the cabinet, by its name. */
async function openPerfume(page: Page, title: string, { inside = false, black = false } = {}) {
  await page.getByRole("link", { name: new RegExp(`^${title}`) }).filter({ visible: true }).first().click();
  await page.waitForURL(/\/brain\/perfumes\/\d+$/);
  await page.getByRole("heading", { level: 1, name: new RegExp(`^${title}`) }).waitFor();
  if (inside) await page.getByRole("slider", { name: "Time on skin" }).fill("50");
  if (black) await page.evaluate(() => (document.documentElement.dataset.dark = "black"));
}

/** Kept in the browser, so the next screen starts without it. */
async function larp(page: Page) {
  const square = page.getByRole("button", { name: "Larp mode" }).filter({ visible: true });
  await square.click();
  await page.waitForFunction(() => !document.querySelector("main")!.textContent!.includes("The Essence Vault"));
}

async function checkPerfume(page: Page, query: string) {
  await openDialog(page, "Check a perfume", () => page.getByRole("button", { name: "Check a perfume" }).filter({ visible: true }).first().click());
  await page.getByLabel("Name, house or both").fill(query);
  await page.getByRole("list", { name: "Found" }).getByRole("button").first().click();
  await page.getByRole("region", { name: "Match" }).waitFor();
}

async function findPerfume(page: Page, query: string) {
  await openDialog(page, "Add a perfume", () => page.getByRole("button", { name: "Add a perfume" }).filter({ visible: true }).first().click());
  await page.getByLabel("Name, house or both").fill(query);
  await page.getByRole("button", { name: "Add it for Claude" }).waitFor();
}

/** From People, by name. */
async function openPerson(page: Page, name: string) {
  await page.getByRole("list", { name: "Everyone" }).getByRole("link", { name: new RegExp(name) }).click();
  await page.waitForURL(/\/brain\/people\/\d+$/);
  await page.getByRole("heading", { level: 1, name: new RegExp(name) }).waitFor();
}

/** From a shelf of Brain, by its words. */
async function openNote(page: Page, words: string) {
  await page.getByRole("link", { name: new RegExp(words) }).filter({ visible: true }).first().click();
  await page.waitForURL(/\/brain\/(ideas|lessons|memories)\/\d+$/);
  await page.getByRole("region", { name: "Linked" }).waitFor();
}

async function askBrain(page: Page, query: string, answer: RegExp) {
  await page.getByRole("searchbox", { name: "Find in Brain" }).fill(query);
  await page.getByText(answer).filter({ visible: true }).first().waitFor();
}

async function askPeople(page: Page, query: string, answer: RegExp) {
  await page.getByRole("searchbox", { name: "Find someone" }).fill(query);
  await page.getByText(answer).filter({ visible: true }).first().waitFor();
}

/** From Grow, by the goal's name. */
async function openGoal(page: Page, name: string) {
  await page.getByRole("link", { name: new RegExp(name) }).filter({ visible: true }).first().click();
  await page.waitForURL(/\/grow\/goals\/\d+$/);
  await page.getByRole("heading", { level: 1, name: new RegExp(name) }).waitFor();
}

/** The forex backtest: pips, a worked-out P&L and a commented screenshot. */
async function goToBacktest(page: Page) {
  await tradeRow(page, /^GBPUSD/).click();
  await page.waitForURL(/\/track\/trading\/\d+$/);
  await page.getByRole("heading", { level: 1, name: /^GBPUSD/ }).waitFor();
}

/** A limit order that never filled, reviewed. */
async function goToPlan(page: Page) {
  const plan = page.getByRole("region", { name: "Your days" }).getByRole("link", { name: /Price never got there.*Not filled/ });
  await listUntil(page, plan);
  await plan.click();
  await page.waitForURL(/\/track\/trading\/plan\/\d+$/);
  await page.getByRole("heading", { name: "Do this next time" }).waitFor();
}

async function chooseCsv(page: Page) {
  const csv = "symbol,qty,buyPrice,sellPrice,pnl,boughtTimestamp,soldTimestamp\nMESH7,2,6012.25,6015.50,$32.50,12/14/2026 14:31:05,12/14/2026 14:40:10";
  await page.locator('input[type="file"]').setInputFiles({ name: "Performance.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("region", { name: "Preview" }).waitFor();
  // It shows while the file is still being read; the button then changes colour.
  await page.getByRole("button", { name: /^Import \d+ trades?$/ }).waitFor();
}

/** Something new, something left out for each reason, and a row that can't be read. */
async function chooseStatement(page: Page) {
  const row = (day: string, type: string, note: string, amount: string, state = "COMPLETED", currency = "EUR") => `${type},Current,2026-11-${day} 12:30:00,,${note},${amount},0.00,${currency},${state},100.00`;
  const csv = [
    "Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance",
    row("02", "CARD_PAYMENT", "Tesco", "-23.45"),
    row("03", "TOPUP", "Payment from Print Shop Ltd", "1640.00"),
    row("04", "CARD_PAYMENT", "The Very Long Name Of A Restaurant In The City Centre Of Dublin", "-1184.60"),
    row("05", "TRANSFER", "To EUR Savings", "-200.00"),
    row("06", "CARD_PAYMENT", "Cinema", "-12.00", "REVERTED"),
    row("07", "CARD_PAYMENT", "Kaufland", "-54.10", "COMPLETED", "RON"),
    "CARD_PAYMENT,Current,soon,,Bakery,-3.20,0.00,EUR,COMPLETED,100.00",
  ].join("\n");
  await page.getByLabel("Choose a bank statement").setInputFiles({ name: "account-statement.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: "Add 3 entries" }).waitFor();
}

/** Own lists open from the menu on phones. */
async function goToTaskList(page: Page, name: string) {
  await page.getByRole("button", { name: "Lists and templates" }).click();
  await page.getByRole("menuitem", { name: new RegExp(`^${name}`) }).click();
  await page.waitForURL(/\/tasks\/\d+$/);
  await page.getByRole("heading", { level: 1, name }).waitFor();
}

const click = (page: Page, role: "button" | "menuitem" | "radio", name: string | RegExp) => () =>
  page.getByRole(role, { name, exact: typeof name === "string" }).click();

const openNewTask = (page: Page) =>
  openDialog(page, "New task", async () => {
    await click(page, "button", "Lists and templates")();
    await click(page, "menuitem", "New task")();
  });

const openLists = (page: Page) =>
  openDialog(page, "Your lists", async () => {
    await click(page, "button", "Lists and templates")();
    await click(page, "menuitem", "Edit lists")();
  });

const QUICK_ADD = "Hand in the report fri 3pm #work !high remind 1h every 2 weeks";

async function typeQuickAdd(page: Page) {
  await page.getByRole("textbox", { name: "Add a task" }).fill(QUICK_ADD);
  await page.getByText("Every 2 weeks").waitFor();
}

/** A new task that repeats on set days and has a checklist. */
async function fillNewTask(page: Page) {
  await openNewTask(page);
  const dialog = page.getByRole("dialog", { name: "New task" });
  await dialog.getByLabel("Title").fill("Water the garden tomorrow 7am every mon,thu");
  await dialog.getByLabel("Notes").focus();
  await dialog.getByRole("button", { name: "Keep as typed" }).waitFor();
  for (const step of ["Fill the can", "Check the greenhouse"]) {
    await dialog.getByLabel("Add a step").fill(step);
    await dialog.getByLabel("Add a step").press("Enter");
  }
  await dialog.getByLabel("Add a step").scrollIntoViewIfNeeded();
}

/** Moves the browser's clock and tells the page. The jump doesn't count as time away, which would refresh the page mid-check. */
async function jumpTo(page: Page, at: Date) {
  await page.clock.setFixedTime(at);
  await page.evaluate(() => {
    sessionStorage.setItem("timetable-last-used", String(Date.now()));
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

/** The cockpit at a time of day, on the browser's clock: before noon it has more to show. */
const atTime = (time: string) => async (page: Page) => {
  await jumpTo(page, dublinInstant(dayFor(new Date(), 4), time));
  await page.getByRole("region", { name: `Your day, now ${time}` }).waitFor();
};

/** The past-midnight screen: 01:30 on the browser's clock, while the server is still on the same app day. */
async function afterMidnight(page: Page) {
  const tomorrow = addDays(dayFor(new Date(), 4), 1);
  await jumpTo(page, dublinInstant(tomorrow, "01:30"));
  await page.getByText(/^Still /).first().waitFor();
}

/** Ticks what's left without saving it, so the demo data stays as it is for the next test. */
async function closeTheDay(page: Page) {
  // Writes never leave the page and never get an answer, which keeps the optimistic state on screen.
  await page.evaluate(() => {
    const send = window.fetch;
    window.fetch = (input, init) => (init?.method === "POST" ? new Promise(() => {}) : send(input, init));
  });
  const open = page.getByRole("button", { name: /^Mark .* done$/, pressed: false });
  while ((await open.count()) > 0) await open.first().click();
  await page.getByText("Day closed").first().waitFor();
}

/** A class as it shows in the layout on screen: the phone's list or the desktop's week. */
const openClass = (page: Page, name: RegExp) => openDialog(page, "Edit class", () => page.getByRole("button", { name }).filter({ visible: true }).first().click());

/** Two classes that are fine and one that isn't. */
async function previewImport(page: Page) {
  await click(page, "button", "Start from this example")();
  const text = page.getByLabel(/as CSV or JSON$/);
  await text.fill(`${await text.inputValue()}\n,Maths,seminar,,Fri,09:00,10:00,,,`);
  await click(page, "button", "Check it")();
  await page.getByText("1 to fix").waitFor();
}

async function askAboutClass(page: Page) {
  await openClass(page, /Study group/);
  const dialog = page.getByRole("dialog", { name: "Edit class" });
  await dialog.getByLabel("Room").fill("Canteen");
  await openDialog(page, "Change which ones?", () => dialog.getByRole("button", { name: "Save" }).click());
}

const openAccentWheel = (page: Page) => openDialog(page, "Your own accent", click(page, "button", "Empty, add your own colour"));

async function openParcel(page: Page, name: string) {
  await page.getByRole("main").getByRole("link", { name: new RegExp(name) }).first().click();
  await page.waitForURL(/\/track\/parcels\/\d+$/);
  await page.getByRole("heading", { level: 1, name }).waitFor();
}

/** Claude, as seeded, asking to connect. */
const CONSENT = `/oauth/authorize?${new URLSearchParams({
  client_id: "demo-claude",
  redirect_uri: "https://claude.ai/api/mcp/auth_callback",
  response_type: "code",
  code_challenge: "a".repeat(43),
  code_challenge_method: "S256",
  scope: "read write",
})}`;

export const screens: ScreenEntry[] = [
  { id: "login", path: "/login", signedIn: false },
  { id: "connect-app", path: CONSENT, signedIn: true },
  { id: "connect-app-refused", path: "/oauth/authorize?client_id=unknown", signedIn: true },
  { id: "today", path: "/", signedIn: true, open: atTime("13:20") },
  { id: "today-morning", path: "/", signedIn: true, open: atTime("09:20") },
  { id: "today-past-midnight", path: "/", signedIn: true, open: afterMidnight },
  { id: "habits", path: "/habits", signedIn: true },
  { id: "habit-detail", path: "/habits", signedIn: true, open: (page) => goToHabitDetail(page) },
  { id: "habit-timed", path: "/habits", signedIn: true, open: (page) => goToHabitDetail(page, /Practise guitar/) },
  { id: "habit-linked", path: "/habits", signedIn: true, open: (page) => goToHabitDetail(page, /Yoga/) },
  { id: "habit-quit", path: "/habits", signedIn: true, open: (page) => goToHabitDetail(page, /No phone in bed/) },
  { id: "track", path: "/track", signedIn: true },
  { id: "to-sort", path: "/inbox", signedIn: true },
  { id: "sleep", path: "/track/sleep", signedIn: true },
  { id: "trading", path: "/track/trading", signedIn: true },
  { id: "trading-money", path: "/track/trading", signedIn: true, open: showMoney },
  { id: "trading-desk", path: DESK, signedIn: true },
  { id: "trading-trade", path: "/track/trading", signedIn: true, open: goToTrade },
  { id: "trading-backtest", path: "/track/trading?kind=backtest", signedIn: true, open: goToBacktest },
  { id: "trading-solana", path: "/track/trading/solana", signedIn: true },
  { id: "trading-solana-trade", path: "/track/trading/solana", signedIn: true, open: goToSolana },
  { id: "trading-solana-day", path: `/track/trading/solana/day/${addDays(dayFor(new Date(), 4), -1)}`, signedIn: true },
  { id: "trading-solana-lists", path: "/track/trading/lists?side=solana", signedIn: true },
  { id: "trading-gaps", path: "/track/trading", signedIn: true, open: goToGaps },
  { id: "trading-plan", path: "/track/trading", signedIn: true, open: goToPlan },
  { id: "trading-day", path: `/track/trading/day/${addDays(dayFor(new Date(), 4), -16)}`, signedIn: true },
  { id: "trading-list", path: "/track/trading", signedIn: true, open: (page) => click(page, "button", "Show as a list")() },
  { id: "trading-news-week", path: "/track/trading", signedIn: true, open: showNewsWeek },
  { id: "trading-setups", path: "/track/trading?days=90", signedIn: true, open: breakdown("Setup") },
  { id: "trading-when", path: "/track/trading?days=90", signedIn: true, open: breakdown("When") },
  { id: "trading-setup", path: "/track/trading/lists?show=setups", signedIn: true, open: goToSetup },
  { id: "trading-video", path: DESK, signedIn: true, open: goToVideo },
  { id: "trading-mistakes", path: "/track/trading?days=90", signedIn: true, open: breakdown("Mistakes") },
  { id: "trading-solana-all", path: "/track/trading/solana?days=all", signedIn: true, open: breakdown("When") },
  { id: "trading-solana-you", path: "/track/trading/solana", signedIn: true, open: breakdown("You") },
  { id: "trading-import", path: "/track/trading/import", signedIn: true, open: chooseCsv },
  { id: "trading-lists", path: "/track/trading/lists", signedIn: true },
  { id: "trading-account", path: "/track/trading/lists", signedIn: true, open: (page) => openAccount(page, "Combine 50K") },
  { id: "trading-practice", path: "/track/trading/lists", signedIn: true, open: (page) => openAccount(page, "Practice 50K") },
  { id: "trading-account-plain", path: "/track/trading/lists", signedIn: true, open: (page) => openAccount(page, "MT5 demo") },
  { id: "body", path: "/track/body", signedIn: true },
  { id: "body-old-week", path: "/track/body?week=2020-01-06", signedIn: true },
  { id: "brain", path: "/brain", signedIn: true },
  { id: "brain-found", path: "/brain", signedIn: true, open: (page) => askBrain(page, "climbing", /Aoife Byrne/) },
  { id: "lessons", path: "/brain/lessons", signedIn: true },
  { id: "ideas", path: "/brain/ideas", signedIn: true },
  { id: "lesson", path: "/brain/lessons", signedIn: true, open: (page) => openNote(page, "Wait for the 5-min") },
  { id: "lesson-draft", path: "/brain/lessons", signedIn: true, open: (page) => openNote(page, "One entry per level") },
  { id: "idea", path: "/brain/ideas", signedIn: true, open: (page) => openNote(page, "when to leave for the bus") },
  { id: "memory", path: "/brain/memories", signedIn: true, open: (page) => openNote(page, "walked home from Howth") },
  { id: "media", path: "/brain/media", signedIn: true },
  { id: "media-theme", path: "/brain/media", signedIn: true, open: openTheme },
  { id: "collection", path: "/brain/media", signedIn: true, open: (page) => openCollection(page, "Tidewatch") },
  { id: "collection-edit", path: "/brain/media", signedIn: true, open: async (page) => { await openCollection(page, "Tidewatch"); await page.getByRole("button", { name: "Edit the titles" }).filter({ visible: true }).click(); } },
  { id: "theme", path: "/brain/media", signedIn: true, open: async (page) => { await openTheme(page); await openCollection(page, "Comfort"); } },
  { id: "designed-collection", path: "/brain/media", signedIn: true, open: (page) => openDesigned(page, "Redline") },
  { id: "designed-theme", path: "/brain/media", signedIn: true, open: (page) => openDesigned(page, "Rainy days") },
  { id: "film-in-collection", path: "/brain/media", signedIn: true, open: async (page) => { await openCollection(page, "Tidewatch"); await page.getByRole("link", { name: /^Tidewatch: Undertow/ }).last().click(); await page.getByRole("heading", { level: 1, name: "Tidewatch: Undertow" }).waitFor(); } },
  { id: "film-grey", path: "/brain/media", signedIn: true, open: async (page) => { await openCollection(page, "Tidewatch"); await page.getByRole("link", { name: /^Saltglass/ }).click(); await page.getByRole("heading", { level: 1, name: "Saltglass" }).waitFor(); } },
  { id: "film-scene", path: "/brain/media", signedIn: true, open: openScene },
  { id: "film-scene-edit", path: "/brain/media", signedIn: true, open: async (page) => { await openScene(page); await openDialog(page, "Edit film", () => page.getByRole("button", { name: "Edit", exact: true }).filter({ visible: true }).click()); } },
  { id: "film-scene-menu", path: "/brain/media", signedIn: true, open: async (page) => { await openScene(page); await page.getByRole("button", { name: "More actions" }).filter({ visible: true }).click(); } },
  { id: "film-scene-background", path: "/brain/media", signedIn: true, open: async (page) => { await openScene(page); await page.getByRole("button", { name: "More actions" }).filter({ visible: true }).click(); await openDialog(page, "Its background", click(page, "menuitem", "Its background")); } },
  { id: "backgrounds", path: "/brain/media/backgrounds", signedIn: true, open: drawnSmall },
  { id: "backgrounds-again", path: "/brain/media/backgrounds", signedIn: true, open: (page) => openDialog(page, "Try again", () => page.getByRole("button", { name: "Try again" }).first().click()) },
  { id: "film-unsure", path: "/brain/media?kind=film&status=backlog", signedIn: true, open: (page) => openTitle(page, "Echo") },
  { id: "books", path: "/brain/media?kind=book", signedIn: true },
  { id: "films", path: "/brain/media?kind=film", signedIn: true },
  { id: "shows", path: "/brain/media?kind=show&status=done", signedIn: true },
  { id: "film", path: "/brain/media?kind=film&status=backlog", signedIn: true, open: (page) => openTitle(page, "Arrival") },
  { id: "film-watched", path: "/brain/media?kind=film&status=done", signedIn: true, open: (page) => openTitle(page, "Spirited Away") },
  { id: "perfumes", path: "/brain/media?kind=perfume", signedIn: true },
  { id: "perfumes-when", path: "/brain/media?kind=perfume&season=Winter&time=Evening", signedIn: true },
  { id: "perfumes-larp", path: "/brain/media?kind=perfume", signedIn: true, open: larp },
  { id: "perfume", path: "/brain/media?kind=perfume", signedIn: true, open: (page) => openPerfume(page, "Harbour", { inside: true }) },
  { id: "perfume-red", path: "/brain/media?kind=perfume", signedIn: true, open: (page) => openPerfume(page, "Crystal Avenue") },
  { id: "perfume-dark", path: "/brain/media?kind=perfume", signedIn: true, open: (page) => openPerfume(page, "Cedar Room") },
  { id: "perfume-pale", path: "/brain/media?kind=perfume", signedIn: true, open: (page) => openPerfume(page, "White Linen Day") },
  { id: "perfume-empty", path: "/brain/media?kind=perfume", signedIn: true, open: (page) => openPerfume(page, "Oud oil") },
  { id: "perfume-vault", path: "/brain/media?kind=perfume", signedIn: true, open: (page) => openPerfume(page, "Harbour Intense") },
  { id: "perfume-black", path: "/brain/media?kind=perfume", signedIn: true, open: (page) => openPerfume(page, "Salt Chapel", { black: true }) },
  { id: "book", path: "/brain/media?kind=book&status=in_progress", signedIn: true, open: (page) => openTitle(page, "Atomic Habits") },
  { id: "book-read", path: "/brain/media?kind=book&status=done", signedIn: true, open: (page) => openTitle(page, "The Psychology of Money") },
  { id: "book-new", path: "/brain/media?kind=book&status=backlog", signedIn: true, open: (page) => openTitle(page, "Zen and the Art") },
  { id: "people", path: "/brain/people", signedIn: true },
  { id: "people-found", path: "/brain/people", signedIn: true, open: (page) => askPeople(page, "trader", /Daniel Murphy/) },
  { id: "people-nobody", path: "/brain/people", signedIn: true, open: (page) => askPeople(page, "zebra", /Nobody matches/) },
  { id: "person", path: "/brain/people", signedIn: true, open: (page) => openPerson(page, "Aoife") },
  { id: "person-long", path: "/brain/people", signedIn: true, open: (page) => openPerson(page, "Maximiliana") },
  { id: "person-empty", path: "/brain/people", signedIn: true, open: (page) => openPerson(page, "Sam") },
  { id: "grow", path: "/grow", signedIn: true },
  { id: "reviews", path: "/grow/reviews", signedIn: true },
  { id: "review-week", path: WEEK_REVIEW, signedIn: true },
  { id: "review-week-old", path: "/grow/reviews/week/2020-01-06", signedIn: true },
  { id: "review-week-go", path: `${WEEK_REVIEW}/go`, signedIn: true },
  { id: "review-week-habits", path: `${WEEK_REVIEW}/go`, signedIn: true, open: (page) => reviewStep(page, /of your habits/) },
  { id: "review-week-plan", path: `${WEEK_REVIEW}/go`, signedIn: true, open: (page) => reviewStep(page) },
  { id: "review-month", path: MONTH_REVIEW, signedIn: true },
  { id: "review-month-go", path: `${MONTH_REVIEW}/go`, signedIn: true },
  { id: "review-month-change", path: `${MONTH_REVIEW}/go`, signedIn: true, open: (page) => reviewStep(page) },
  { id: "review-quarter", path: QUARTER_REVIEW, signedIn: true },
  { id: "review-quarter-correct", path: QUARTER_REVIEW, signedIn: true, open: (page) => openDialog(page, "Correct your answer", () => page.getByRole("button", { name: /^Correct/ }).first().click()) },
  { id: "review-quarter-waiting", path: reviewHref("quarter", quarterOf(reviewedDay)), signedIn: true },
  { id: "review-quarter-questions", path: QUARTER_REVIEW, signedIn: true, open: (page) => openDialog(page, "Questions", async () => { await page.getByRole("button", { name: "More" }).filter({ visible: true }).click(); await page.getByRole("menuitem", { name: "Edit questions" }).click(); }) },
  ...wrappedScreens,
  { id: "goal", path: "/grow", signedIn: true, open: (page) => openGoal(page, "Read on 25 evenings") },
  { id: "goal-year", path: "/grow", signedIn: true, open: (page) => openGoal(page, "Read on 300 evenings") },
  { id: "goal-money", path: "/grow", signedIn: true, open: (page) => openGoal(page, "Put money aside") },
  { id: "goal-tasks", path: "/grow", signedIn: true, open: (page) => openGoal(page, "Get the flat") },
  { id: "goal-rules", path: "/grow", signedIn: true, open: (page) => openGoal(page, "20 trades with every rule kept") },
  { id: "goal-ended", path: "/grow", signedIn: true, open: (page) => openGoal(page, "Meditate on 28 days") },
  { id: "goal-long", path: "/grow", signedIn: true, open: (page) => openGoal(page, "Move abroad") },
  { id: "goal-long-money", path: "/grow", signedIn: true, open: (page) => openGoal(page, "Save for a van") },
  { id: "parcels", path: "/track/parcels", signedIn: true },
  { id: "parcel", path: "/track/parcels", signedIn: true, open: (page) => openParcel(page, "Running shoes") },
  { id: "parcel-unknown", path: "/track/parcels", signedIn: true, open: (page) => openParcel(page, "Phone case") },
  { id: "countdowns", path: "/grow/countdowns", signedIn: true },
  { id: "ideas-category", path: "/brain/ideas?category=1", signedIn: true },
  { id: "grades", path: "/track/grades", signedIn: true },
  { id: "grades-module", path: "/track/grades/module?name=COMP2007", signedIn: true },
  { id: "grades-module-empty", path: "/track/grades/module?name=COMP2012", signedIn: true },
  { id: "classes", path: "/classes", signedIn: true },
  { id: "classes-empty-week", path: "/classes?week=2020-01-06", signedIn: true },
  { id: "classes-import", path: "/classes/import", signedIn: true },
  { id: "tasks-inbox", path: "/tasks/inbox", signedIn: true },
  { id: "tasks-today", path: "/tasks/today", signedIn: true },
  { id: "tasks-upcoming", path: "/tasks/upcoming", signedIn: true },
  { id: "tasks-list", path: "/tasks/inbox", signedIn: true, open: (page) => goToTaskList(page, "Work") },
  { id: "tasks-list-empty", path: "/tasks/inbox", signedIn: true, open: (page) => goToTaskList(page, "Someday") },
  { id: "settings", path: "/settings", signedIn: true },
  { id: "settings-appearance", path: "/settings/appearance", signedIn: true },
  { id: "settings-notifications", path: "/settings/notifications", signedIn: true },
  { id: "settings-calendar", path: "/settings/calendar", signedIn: true },
  { id: "settings-ai", path: "/settings/ai", signedIn: true },
  { id: "settings-trading", path: "/settings/trading", signedIn: true },
  { id: "settings-solana", path: "/settings/solana", signedIn: true },
  { id: "settings-integrations", path: "/settings/integrations", signedIn: true },
  { id: "settings-activity", path: "/settings/activity", signedIn: true },
  { id: "money", path: "/track/money", signedIn: true },
  { id: "money-list", path: "/track/money", signedIn: true, open: (page) => click(page, "button", "Show as a list")() },
  { id: "money-lists", path: "/track/money/lists", signedIn: true },
  { id: "money-subscriptions", path: "/track/money/subscriptions", signedIn: true },
  { id: "money-one-list", path: "/track/money?list=2", signedIn: true },
  { id: "money-empty-month", path: "/track/money?month=2020-01", signedIn: true },
  { id: "money-import", path: "/track/money/import", signedIn: true },
  { id: "money-import-check", path: "/track/money/import", signedIn: true, open: chooseStatement },
  { id: "settings-sign-in", path: "/settings/sign-in", signedIn: true },
  { id: "settings-data", path: "/settings/data", signedIn: true },
];

/** From the menu of the Money page. */
const openExport = (page: Page) =>
  openDialog(page, "Export a list", async () => {
    await click(page, "button", "Lists, splits, subscriptions, import and export")();
    await click(page, "menuitem", "Export")();
    // The figures are there once they're counted.
  }).then(() => page.getByRole("dialog", { name: "Export a list" }).getByText(/^\d+ entr/).waitFor());

/** With an amount too small for the fixed part, which says what is missing. */
const openSplit = async (page: Page) => {
  await openDialog(page, "Split an amount", click(page, "button", "Split"));
  const sheet = page.getByRole("dialog", { name: "Split an amount" });
  await sheet.getByText("Wages").click();
  await sheet.getByLabel("Amount in euro").fill("150");
  await sheet.getByText("short").waitFor();
};

/** A plan's own prices, in the sheet on top of the form. */
/** An answer is kept, so the screens after the first find it answered already. */
async function lookAgain(page: Page) {
  const look = page.getByRole("region", { name: "Look again" });
  const yes = look.getByRole("button", { name: "Yes, take it" });
  if (await yes.isVisible()) await yes.click();
  await look.getByRole("button", { name: "Open the trade" }).or(look.getByRole("link", { name: "Open the trade" })).waitFor();
}

async function sizePosition(page: Page) {
  await openDialog(page, "Plan a trade", click(page, "button", "Add plan"));
  const plan = page.getByRole("dialog", { name: "Plan a trade" });
  await plan.getByText("Forex", { exact: true }).click();
  await plan.getByLabel("Instrument").selectOption("GBPJPY");
  await plan.getByLabel("Entry price").fill("206.40");
  await plan.getByLabel("Stop").fill("205.90");
  await openDialog(page, "Position size", click(page, "button", "Work out the lots"));
  await page.getByRole("button", { name: "Use 0.34 lots" }).waitFor();
}

/** From the page itself, with too little for the smallest size. */
async function sizeGold(page: Page) {
  await openDialog(page, "Position size", click(page, "button", "Position size"));
  const sheet = page.getByRole("dialog", { name: "Position size" });
  await expect(sheet.getByLabel("Balance")).toHaveValue("10000");
  await sheet.getByLabel("Instrument").selectOption("XAUUSD");
  await sheet.getByText("Distance", { exact: true }).click();
  await sheet.getByLabel(/^Distance to the stop/).fill("25");
  await sheet.getByLabel("Risk", { exact: true }).fill("0.1");
  await sheet.getByText(/^Too small for/).waitFor();
}

/** Dialogs and states opened on top of a screen. */
export const openStates: ScreenEntry[] = [
  { id: "today-day-closed", path: "/", signedIn: true, open: closeTheDay },
  { id: "tab-menu-today", path: "/track", signedIn: true, open: (page) => holdTab(page, "Today", ["/brain/media?kind=perfume", "/track/money", "/brain/people"]) },
  { id: "tab-menu-track", path: "/track", signedIn: true, open: (page) => holdTab(page, "Track") },
  { id: "tab-menu-brain", path: "/brain/media?kind=perfume", signedIn: true, open: (page) => holdTab(page, "Brain") },
  { id: "today-capture", path: "/", signedIn: true, open: (page) => openDialog(page, "Capture", click(page, "button", "Capture")) },
  { id: "today-wake-up", path: "/", signedIn: true, open: (page) => openDialog(page, /^Wake-up (today|tomorrow)$/, click(page, "button", /^Wake-up/)) },
  { id: "today-top-3", path: "/", signedIn: true, open: (page) => openDialog(page, "Today’s Top 3", () => page.getByRole("region", { name: "Top 3 today" }).getByRole("button", { name: "Edit" }).click()) },
  { id: "money-add", path: "/track/money", signedIn: true, open: (page) => openDialog(page, "Add an entry", click(page, "button", "Type one in")) },
  { id: "money-edit", path: "/track/money", signedIn: true, open: (page) => openDialog(page, "Edit entry", () => page.getByRole("button", { name: /^Charting/ }).click()) },
  { id: "money-export", path: "/track/money", signedIn: true, open: openExport },
  { id: "money-edit-list", path: "/track/money/lists", signedIn: true, open: (page) => openDialog(page, "Edit list", click(page, "button", /^Trading/)) },
  { id: "money-edit-subscription", path: "/track/money/subscriptions", signedIn: true, open: (page) => openDialog(page, "Edit subscription", click(page, "button", /^Netflix/)) },
  { id: "money-splits", path: "/track/money/splits", signedIn: true },
  { id: "money-split", path: "/track/money", signedIn: true, open: openSplit },
  { id: "money-edit-split-group", path: "/track/money/splits", signedIn: true, open: (page) => openDialog(page, "Edit group", click(page, "button", /^Wages .*Rent/)) },
  { id: "money-reorder", path: "/track/money/lists", signedIn: true, open: (page) => click(page, "button", "Reorder")() },
  { id: "trading-log", path: "/track/trading", signedIn: true, open: (page) => openDialog(page, "Log a trade", click(page, "button", "Log a trade")) },
  { id: "trading-news-filter", path: "/track/trading", signedIn: true, open: async (page) => { await openNews(page); await openDialog(page, "Filter the news", click(page, "button", "Filter")); } },
  { id: "trading-coach", path: "/track/trading", signedIn: true, open: (page) => openDialog(page, "Review coach", click(page, "button", /^Review coach/)) },
  { id: "trading-setup-edit", path: "/track/trading/lists?show=setups", signedIn: true, open: async (page) => { await goToSetup(page); await openDialog(page, "Edit setup", click(page, "button", "Edit setup")); } },
  { id: "trading-draw", path: "/track/trading?kind=backtest", signedIn: true, open: drawOnIt },
  { id: "trading-luck", path: "/track/trading?days=90", signedIn: true, open: (page) => openDialog(page, "Good trade or good luck", click(page, "button", /^Good trade or good luck/)) },
  { id: "trading-broken-rules", path: "/track/trading?days=90", signedIn: true, open: openBrokenRules },
  { id: "trading-add-plan", path: "/track/trading", signedIn: true, open: (page) => openDialog(page, "Plan a trade", click(page, "button", "Add plan")) },
  { id: "trading-position-size", path: "/track/trading", signedIn: true, open: sizePosition },
  { id: "trading-position-size-gold", path: "/track/trading", signedIn: true, open: sizeGold },
  { id: "trading-desk-answered", path: DESK, signedIn: true, open: lookAgain },
  { id: "trading-desk-videos", path: DESK, signedIn: true, open: (page) => openDialog(page, "All videos", click(page, "button", "All videos")) },
  { id: "trading-desk-plan", path: DESK, signedIn: true, open: (page) => openDialog(page, /^Plan \w+day$/, click(page, "button", /^Plan \w+day$/)) },
  { id: "trading-not-filled", path: "/track/trading", signedIn: true, open: (page) => openDialog(page, "Not filled", click(page, "button", "Not filled")) },
  { id: "trading-no-trades", path: "/track/trading/day/2020-01-06", signedIn: true, open: (page) => openDialog(page, "No trades this day", click(page, "button", "No trades this day")) },
  { id: "today-open-plan", path: "/", signedIn: true, open: (page) => openDialog(page, "MES short", click(page, "button", /^MES short/)) },
  {
    id: "trading-practice-rules",
    path: "/track/trading/lists",
    signedIn: true,
    open: async (page) => {
      await openAccount(page, "Practice 50K");
      await click(page, "button", "More")();
      await openDialog(page, "Rules", click(page, "menuitem", "Edit the rules"));
    },
  },
  {
    id: "trading-practice-copy",
    path: "/track/trading/lists",
    signedIn: true,
    open: async (page) => {
      await openAccount(page, "Practice 50K");
      await click(page, "button", "More")();
      await openDialog(page, "Copy to a real account", click(page, "menuitem", "Copy to a real account"));
    },
  },
  {
    id: "trading-firm-rules",
    path: "/track/trading/lists",
    signedIn: true,
    open: async (page) => {
      await openAccount(page, "MT5 demo");
      await openDialog(page, "Firm’s rules", click(page, "button", "Add the firm’s rules"));
      await click(page, "button", "Add a date")();
    },
  },
  { id: "to-sort-person", path: "/inbox", signedIn: true, open: async (page) => { await openDialog(page, "Who is it about?", () => page.getByRole("button", { name: "Person", exact: true }).first().click()); await page.getByRole("button", { name: /Aoife/ }).waitFor(); } },
  { id: "book-add", path: "/brain/media?kind=book", signedIn: true, open: (page) => findTitle(page, "book", "atomic") },
  { id: "brain-add", path: "/brain", signedIn: true, open: (page) => openDialog(page, "Add an idea", () => page.getByRole("button", { name: "Add to Brain" }).filter({ visible: true }).first().click()) },
  { id: "brain-link", path: "/brain/ideas", signedIn: true, open: async (page) => { await openNote(page, "when to leave for the bus"); await openDialog(page, "Link something", click(page, "button", "Link something")); } },
  { id: "to-sort-brain", path: "/inbox", signedIn: true, open: (page) => openDialog(page, "What is it?", () => page.getByRole("button", { name: "Brain", exact: true }).first().click()) },
  { id: "person-add", path: "/brain/people", signedIn: true, open: (page) => openDialog(page, "Add someone", click(page, "button", "Add someone")) },
  { id: "person-edit", path: "/brain/people", signedIn: true, open: async (page) => { await openPerson(page, "Aoife"); await openDialog(page, /^Edit Aoife/, click(page, "button", "Edit")); } },
  { id: "people-groups", path: "/brain/people", signedIn: true, open: async (page) => { await click(page, "button", "More actions")(); await openDialog(page, "Groups", click(page, "menuitem", "Groups")); } },
  { id: "collection-new", path: "/brain/media", signedIn: true, open: async (page) => { await openDialog(page, "New collection", addToMedia(page, "New collection")); await page.getByLabel("Name").fill("Harbour Lights"); await page.getByRole("list", { name: "You have these already" }).waitFor(); } },
  { id: "theme-new", path: "/brain/media", signedIn: true, open: async (page) => { await openDialog(page, "New theme", addToMedia(page, "New theme")); await page.getByLabel("Name").fill("Horror nights"); } },
  { id: "collection-place", path: "/brain/media", signedIn: true, open: (page) => openPlace(page, "The Ninth Wave") },
  { id: "collection-add", path: "/brain/media", signedIn: true, open: async (page) => { await openCollection(page, "Tidewatch"); await page.getByRole("button", { name: "Edit the titles" }).filter({ visible: true }).click(); await openDialog(page, "Add titles", click(page, "button", "Add titles")); } },
  { id: "design-wish", path: "/brain/media", signedIn: true, open: (page) => openDesignMenu(page, "Design this page") },
  { id: "design-earlier", path: "/brain/media", signedIn: true, open: (page) => openDesignMenu(page, "Earlier designs") },
  { id: "film-which", path: "/brain/media?kind=film&status=backlog", signedIn: true, open: async (page) => { await openTitle(page, "Echo"); await openDialog(page, "Which one is it?", () => page.getByRole("button", { name: /^Echo/ }).click()); await page.getByRole("list", { name: "It could be" }).waitFor(); } },
  { id: "film-add", path: "/brain/media?kind=film", signedIn: true, open: (page) => findTitle(page, "film", "arrival") },
  { id: "perfume-check", path: "/brain/media?kind=perfume", signedIn: true, open: (page) => checkPerfume(page, "dior sauvage") },
  { id: "perfume-check-unsure", path: "/brain/media?kind=perfume", signedIn: true, open: (page) => checkPerfume(page, "angel") },
  { id: "perfume-add", path: "/brain/media?kind=perfume", signedIn: true, open: (page) => findPerfume(page, "sauvage") },
  { id: "perfume-add-unknown", path: "/brain/media?kind=perfume", signedIn: true, open: (page) => findPerfume(page, "corner shop oud") },
  { id: "perfume-edit", path: "/brain/media?kind=perfume", signedIn: true, open: async (page) => { await openPerfume(page, "Harbour Intense"); await page.getByRole("button", { name: "More actions" }).filter({ visible: true }).click(); await openDialog(page, "Edit perfume", click(page, "menuitem", "Edit")); } },
  { id: "book-log", path: "/brain/media?kind=book", signedIn: true, open: (page) => openDialog(page, "What did you read?", () => page.getByRole("button", { name: "Add what you read" }).filter({ visible: true }).first().click()) },
  { id: "book-link", path: "/brain/media?kind=book", signedIn: true, open: async (page) => { await openTitle(page, "Atomic Habits"); await openDialog(page, "Link a habit or task", click(page, "button", /^Link a habit or task/)); } },
  { id: "book-finish", path: "/brain/media?kind=book&status=done", signedIn: true, open: async (page) => { await openTitle(page, "The Psychology of Money"); await openDialog(page, "How was it?", click(page, "button", /^Getting rich/)); } },
  { id: "book-next", path: "/brain/media?kind=book&status=done", signedIn: true, open: async (page) => { await openTitle(page, "The Psychology of Money"); await openDialog(page, "What’s the next book?", click(page, "button", /^Next book for/)); } },
  { id: "ideas-done", path: "/brain/ideas", signedIn: true, open: async (page) => { await page.getByRole("button", { name: /^Done \d+$/ }).filter({ visible: true }).click(); await page.getByRole("list", { name: "Done ideas" }).waitFor(); } },
  { id: "money-suggested", path: "/track/money/subscriptions", signedIn: true, open: (page) => openDialog(page, "Add a subscription", click(page, "button", /^Add Claude/)) },
  { id: "parcel-add", path: "/track/parcels", signedIn: true, open: (page) => openDialog(page, "Add a parcel", () => page.getByRole("button", { name: "Add a parcel" }).filter({ visible: true }).first().click()) },
  { id: "countdown-add", path: "/grow/countdowns", signedIn: true, open: (page) => openDialog(page, "Add a countdown", () => page.getByRole("button", { name: "Add a countdown" }).filter({ visible: true }).first().click()) },
  { id: "idea-categories", path: "/brain/ideas", signedIn: true, open: (page) => openDialog(page, "Edit categories", () => page.getByRole("button", { name: "Edit categories" }).filter({ visible: true }).first().click()) },
  {
    id: "goal-add-long",
    path: "/grow",
    signedIn: true,
    open: async (page) => {
      await openDialog(page, "Add a goal", () => page.getByRole("button", { name: "Add a goal" }).filter({ visible: true }).first().click());
      await page.getByRole("dialog", { name: "Add a goal" }).getByLabel("For").selectOption({ label: "A year or more" });
    },
  },
  { id: "goal-add", path: "/grow", signedIn: true, open: (page) => openDialog(page, "Add a goal", () => page.getByRole("button", { name: "Add a goal" }).filter({ visible: true }).first().click()) },
  {
    id: "goal-edit-tasks",
    path: "/grow",
    signedIn: true,
    open: async (page) => {
      await openGoal(page, "Get the flat");
      await openDialog(page, "Edit goal", () => page.getByRole("button", { name: "Edit the goal" }).filter({ visible: true }).click());
    },
  },
  { id: "grades-add", path: "/track/grades", signedIn: true, open: (page) => openDialog(page, "Add a mark", click(page, "button", "Add a mark")) },
  { id: "grades-edit", path: "/track/grades/module?name=COMP2007", signedIn: true, open: (page) => openDialog(page, "Edit assessment", click(page, "button", /^Lab exam/)) },
  { id: "trading-solana-session", path: "/track/trading/solana", signedIn: true, open: (page) => openDialog(page, "Trading session", click(page, "button", "Edit session")) },
  { id: "trading-solana-rule", path: "/track/trading/lists?side=solana", signedIn: true, open: (page) => openDialog(page, "Sell half at double", click(page, "button", /^Sell half at double/)) },
  { id: "trading-session", path: "/track/trading", signedIn: true, open: (page) => openDialog(page, "Trading session", click(page, "button", /^(Edit|Plan the) session$/)) },
  {
    id: "track-search",
    path: "/track",
    signedIn: true,
    open: async (page) => {
      await openDialog(page, "Search or add", click(page, "button", "Search"));
      await page.getByRole("combobox", { name: /^Search/ }).fill("re");
      await page.getByRole("option", { name: /Read 20 pages/ }).waitFor();
    },
  },
  {
    id: "habit-linked-edit",
    path: "/habits",
    signedIn: true,
    open: async (page) => {
      await goToHabitDetail(page, /Yoga/);
      await openDialog(page, "Edit habit", click(page, "button", "Edit"));
      await page.getByRole("dialog", { name: "Edit habit" }).getByLabel("Shares its streak with").scrollIntoViewIfNeeded();
    },
  },
  {
    id: "habits-new-habit",
    path: "/habits",
    signedIn: true,
    open: async (page) => {
      await openDialog(page, "New habit", click(page, "button", "New habit"));
      const dialog = page.getByRole("dialog", { name: "New habit" });
      await dialog.getByLabel("Name").fill("Practise guitar");
      await dialog.getByText("Count", { exact: true }).click();
      await dialog.getByLabel("Target").fill("20");
      await dialog.getByLabel("Unit").fill("minutes");
      await dialog.getByText("Some days").click();
      for (const day of ["Tuesday", "Thursday", "Saturday", "Sunday"]) await click(page, "button", day)();
      await dialog.getByRole("switch", { name: "Reminder on" }).click();
    },
  },
  {
    id: "habits-delete-archived",
    path: "/habits",
    signedIn: true,
    open: async (page) => {
      await page.getByText("Archived", { exact: true }).filter({ visible: true }).click();
      await openDialog(page, "Delete Learn Spanish?", click(page, "button", "Delete Learn Spanish"));
    },
  },
  {
    id: "habit-detail-edit",
    path: "/habits",
    signedIn: true,
    open: async (page) => {
      await goToHabitDetail(page);
      await openDialog(page, "Edit habit", click(page, "button", "Edit"));
    },
  },
  {
    id: "habit-health-edit",
    path: "/habits",
    signedIn: true,
    open: async (page) => {
      await goToHabitDetail(page, /^Walk 8,000 steps/);
      await openDialog(page, "Edit habit", click(page, "button", "Edit"));
    },
  },
  {
    id: "habit-detail-menu",
    path: "/habits",
    signedIn: true,
    open: async (page) => {
      await goToHabitDetail(page);
      await click(page, "button", "More actions")();
      await page.getByRole("menuitem", { name: "Archive" }).waitFor();
    },
  },
  {
    id: "habit-detail-pause",
    path: "/habits",
    signedIn: true,
    open: async (page) => {
      await goToHabitDetail(page);
      await openDialog(page, "Pause Drink water", async () => {
        await click(page, "button", "More actions")();
        await click(page, "menuitem", "Pause until…")();
      });
    },
  },
  {
    id: "habit-detail-paused",
    path: "/habits",
    signedIn: true,
    open: async (page) => {
      await goToHabitDetail(page, /Cycle to college/);
      await page.getByRole("button", { name: "Resume" }).waitFor();
    },
  },
  {
    id: "habit-quit-slip",
    path: "/habits",
    signedIn: true,
    open: async (page) => {
      await goToHabitDetail(page, /No phone in bed/);
      await openDialog(page, "Log a slip", click(page, "button", "Log a slip"));
    },
  },
  {
    id: "habit-detail-past-day",
    path: "/habits",
    signedIn: true,
    open: async (page) => {
      await goToHabitDetail(page);
      const day = addDays(dayFor(new Date(), 4), -1);
      await openDialog(page, "Change a day", () => page.getByRole("button", { name: new RegExp(`^${longDate(day)}`) }).click());
    },
  },
  {
    id: "habit-detail-delete",
    path: "/habits",
    signedIn: true,
    open: async (page) => {
      await goToHabitDetail(page);
      await click(page, "button", "More actions")();
      await openDialog(page, "Delete Drink water?", click(page, "menuitem", "Delete"));
    },
  },
  { id: "classes-new-class", path: "/classes", signedIn: true, open: (page) => openDialog(page, "New class", click(page, "button", "Add class")) },
  { id: "classes-edit-class", path: "/classes", signedIn: true, open: (page) => openClass(page, /Web development/) },
  { id: "classes-question", path: "/classes", signedIn: true, open: askAboutClass },
  { id: "classes-link-changes", path: "/classes", signedIn: true, open: (page) => openDialog(page, "Timetable changes", click(page, "button", /changes to review/)) },
  { id: "classes-link-disconnect", path: "/classes/import", signedIn: true, open: (page) => openDialog(page, "Disconnect the timetable link?", click(page, "button", "Disconnect")) },
  { id: "classes-import-preview", path: "/classes/import", signedIn: true, open: previewImport },
  {
    id: "tasks-new-task",
    path: "/tasks/inbox",
    signedIn: true,
    open: openNewTask,
  },
  {
    id: "tasks-edit-task",
    path: "/tasks/inbox",
    signedIn: true,
    open: async (page) => {
      await openDialog(page, "Edit task", click(page, "button", /^Book dentist/));
      await page.getByRole("button", { name: "Move to tomorrow" }).scrollIntoViewIfNeeded();
    },
  },
  {
    id: "tasks-new-assignment",
    path: "/tasks/inbox",
    signedIn: true,
    open: async (page) => {
      await openNewTask(page);
      const dialog = page.getByRole("dialog", { name: "New task" });
      await dialog.getByRole("switch", { name: "Assignment" }).click();
      await dialog.getByLabel("Module").scrollIntoViewIfNeeded();
    },
  },
  {
    id: "tasks-own-reminder",
    path: "/tasks/inbox",
    signedIn: true,
    open: async (page) => {
      await openNewTask(page);
      const dialog = page.getByRole("dialog", { name: "New task" });
      await dialog.getByLabel("Title").fill("Water the garden tomorrow 7am every mon,thu remind 45m");
      await dialog.getByLabel("Notes").focus();
      await dialog.getByLabel("Remind me").scrollIntoViewIfNeeded();
    },
  },
  { id: "tasks-quick-add", path: "/tasks/upcoming", signedIn: true, open: typeQuickAdd },
  { id: "tasks-new-repeating", path: "/tasks/inbox", signedIn: true, open: fillNewTask },
  {
    id: "tasks-repeat-question",
    path: "/tasks/upcoming",
    signedIn: true,
    open: async (page) => {
      await openDialog(page, "Edit task", click(page, "button", /^Renew car insurance/));
      const dialog = page.getByRole("dialog", { name: "Edit task" });
      await dialog.getByLabel("Notes").fill("Compare quotes first.");
      await openDialog(page, "Change which ones?", () => dialog.getByRole("button", { name: "Save" }).click());
    },
  },
  {
    id: "tasks-menu",
    path: "/tasks/inbox",
    signedIn: true,
    open: async (page) => {
      await click(page, "button", "Lists and templates")();
      await page.getByRole("menuitem", { name: "Templates" }).waitFor();
    },
  },
  { id: "tasks-templates", path: "/tasks/templates", signedIn: true },
  { id: "tasks-use-template", path: "/tasks/templates", signedIn: true, open: (page) => openDialog(page, "Weekend away", click(page, "button", "Use Weekend away")) },
  {
    id: "tasks-edit-template",
    path: "/tasks/templates",
    signedIn: true,
    open: async (page) => {
      await page.getByRole("link", { name: "Edit Weekend away" }).click();
      await page.getByRole("heading", { level: 1, name: "Weekend away" }).waitFor();
    },
  },
  {
    id: "tasks-template-task",
    path: "/tasks/templates/new",
    signedIn: true,
    open: (page) => openDialog(page, "New task", click(page, "button", "Add a task")),
  },
  {
    id: "tasks-swiped-open",
    path: "/tasks/upcoming",
    signedIn: true,
    open: async (page) => {
      await swipeRow(page, /^Pick up prescription/, -120);
    },
  },
  {
    id: "habits-reorder",
    path: "/habits",
    signedIn: true,
    open: async (page) => {
      await click(page, "button", "More")();
      await click(page, "menuitem", "Reorder")();
    },
  },
  { id: "tasks-edit-lists", path: "/tasks/upcoming", signedIn: true, open: openLists },
  {
    id: "tasks-delete-list",
    path: "/tasks/inbox",
    signedIn: true,
    open: async (page) => {
      await openLists(page);
      await openDialog(page, "Delete Someday?", click(page, "button", "Delete Someday"));
    },
  },
  { id: "settings-own-accent", path: "/settings/appearance", signedIn: true, open: openAccentWheel },
  {
    id: "settings-change-password",
    path: "/settings/sign-in",
    signedIn: true,
    open: (page) => openDialog(page, "Change password", click(page, "button", "Change password")),
  },
  {
    id: "settings-add-passkey",
    path: "/settings/sign-in",
    signedIn: true,
    open: (page) => openDialog(page, "Add a passkey", click(page, "button", "Add a passkey")),
  },
  {
    id: "settings-rename-passkey",
    path: "/settings/sign-in",
    signedIn: true,
    open: (page) => openDialog(page, "Rename passkey", click(page, "button", "Rename iPhone")),
  },
  {
    id: "settings-remove-passkey",
    path: "/settings/sign-in",
    signedIn: true,
    open: (page) => openDialog(page, "Remove iPhone?", click(page, "button", "Remove iPhone")),
  },
  {
    id: "settings-remove-device",
    path: "/settings/notifications",
    signedIn: true,
    open: (page) => openDialog(page, "Remove iPhone?", click(page, "button", "Remove iPhone")),
  },
  {
    id: "settings-regenerate-calendar",
    path: "/settings/calendar",
    signedIn: true,
    open: (page) => openDialog(page, "Make a new calendar link?", click(page, "button", "Make a new link")),
  },
  { id: "settings-add-calendar", path: "/settings/calendar", signedIn: true, open: (page) => openDialog(page, "Add a calendar", click(page, "button", "Add a calendar")) },
  { id: "settings-edit-calendar", path: "/settings/calendar", signedIn: true, open: (page) => openDialog(page, "Edit calendar", click(page, "button", /^Film society/)) },
  {
    id: "integrations-create-token",
    path: "/settings/integrations",
    signedIn: true,
    open: (page) => openDialog(page, "Create a token", click(page, "button", "New token")),
  },
  {
    id: "integrations-new-token",
    path: "/settings/integrations",
    signedIn: true,
    open: async (page) => {
      await openDialog(page, "Create a token", click(page, "button", "New token"));
      const dialog = page.getByRole("dialog", { name: "Create a token" });
      await dialog.getByLabel("Name").fill("Shortcuts");
      await openDialog(page, "Your new token", () => dialog.getByRole("button", { name: /^Create/ }).click());
    },
  },
  {
    id: "integrations-app-password",
    path: "/settings/integrations",
    signedIn: true,
    open: (page) => openDialog(page, "Create an app password", click(page, "button", "Create an app password")),
  },
  {
    id: "integrations-add-to-reminders",
    path: "/settings/integrations",
    signedIn: true,
    open: async (page) => {
      await openDialog(page, "Create an app password", click(page, "button", "Create an app password"));
      const dialog = page.getByRole("dialog", { name: "Create an app password" });
      await dialog.getByLabel("Device").fill("iPad");
      await openDialog(page, "Add it to Reminders", () => dialog.getByRole("button", { name: /^Create/ }).click());
    },
  },
  {
    id: "integrations-token",
    path: "/settings/integrations",
    signedIn: true,
    open: (page) =>
      openDialog(page, "Claude Code", () =>
        page.getByRole("list", { name: "Access tokens" }).getByRole("button", { name: /^Claude Code/ }).click(),
      ),
  },
  {
    id: "integrations-revoke-token",
    path: "/settings/integrations",
    signedIn: true,
    open: async (page) => {
      await openDialog(page, "Widget", () =>
        page.getByRole("list", { name: "Access tokens" }).getByRole("button", { name: /^Widget/ }).click(),
      );
      await openDialog(page, "Revoke Widget?", click(page, "button", "Revoke token"));
    },
  },
];

/** The desktop layout: its own screens, the side panel and the dialogs. */
export const desktopInventory: ScreenEntry[] = [
  { id: "login", path: "/login", signedIn: false },
  { id: "connect-app", path: CONSENT, signedIn: true },
  { id: "today", path: "/", signedIn: true, open: atTime("13:20") },
  { id: "today-morning", path: "/", signedIn: true, open: atTime("09:20") },
  { id: "sleep", path: "/track/sleep", signedIn: true },
  { id: "trading", path: "/track/trading", signedIn: true },
  { id: "trading-money", path: "/track/trading", signedIn: true, open: showMoney },
  { id: "trading-desk", path: DESK, signedIn: true },
  { id: "trading-trade", path: "/track/trading", signedIn: true, open: goToTrade },
  { id: "trading-backtest", path: "/track/trading?kind=backtest", signedIn: true, open: goToBacktest },
  { id: "trading-solana", path: "/track/trading/solana", signedIn: true },
  { id: "trading-solana-trade", path: "/track/trading/solana", signedIn: true, open: goToSolana },
  { id: "trading-solana-day", path: `/track/trading/solana/day/${addDays(dayFor(new Date(), 4), -1)}`, signedIn: true },
  { id: "trading-solana-lists", path: "/track/trading/lists?side=solana", signedIn: true },
  { id: "trading-gaps", path: "/track/trading", signedIn: true, open: goToGaps },
  { id: "trading-plan", path: "/track/trading", signedIn: true, open: goToPlan },
  { id: "trading-day", path: `/track/trading/day/${addDays(dayFor(new Date(), 4), -16)}`, signedIn: true },
  { id: "trading-list", path: "/track/trading", signedIn: true, open: (page) => click(page, "button", "Show as a list")() },
  { id: "trading-news-week", path: "/track/trading", signedIn: true, open: showNewsWeek },
  { id: "trading-setups", path: "/track/trading?days=90", signedIn: true, open: breakdown("Setup") },
  { id: "trading-when", path: "/track/trading?days=90", signedIn: true, open: breakdown("When") },
  { id: "trading-setup", path: "/track/trading/lists?show=setups", signedIn: true, open: goToSetup },
  { id: "trading-video", path: DESK, signedIn: true, open: goToVideo },
  { id: "trading-mistakes", path: "/track/trading?days=90", signedIn: true, open: breakdown("Mistakes") },
  { id: "trading-solana-all", path: "/track/trading/solana?days=all", signedIn: true, open: breakdown("When") },
  { id: "trading-solana-you", path: "/track/trading/solana", signedIn: true, open: breakdown("You") },
  { id: "trading-import", path: "/track/trading/import", signedIn: true, open: chooseCsv },
  { id: "trading-position-size", path: "/track/trading", signedIn: true, open: sizePosition },
  { id: "trading-position-size-gold", path: "/track/trading", signedIn: true, open: sizeGold },
  { id: "trading-desk-answered", path: DESK, signedIn: true, open: lookAgain },
  { id: "trading-desk-videos", path: DESK, signedIn: true, open: (page) => openDialog(page, "All videos", click(page, "button", "All videos")) },
  { id: "trading-desk-plan", path: DESK, signedIn: true, open: (page) => openDialog(page, /^Plan \w+day$/, click(page, "button", /^Plan \w+day$/)) },
  { id: "trading-setup-edit", path: "/track/trading/lists?show=setups", signedIn: true, open: async (page) => { await goToSetup(page); await openDialog(page, "Edit setup", click(page, "button", "Edit setup")); } },
  { id: "trading-draw", path: "/track/trading?kind=backtest", signedIn: true, open: drawOnIt },
  { id: "trading-luck", path: "/track/trading?days=90", signedIn: true, open: (page) => openDialog(page, "Good trade or good luck", click(page, "button", /^Good trade or good luck/)) },
  { id: "trading-broken-rules", path: "/track/trading?days=90", signedIn: true, open: openBrokenRules },
  { id: "trading-lists", path: "/track/trading/lists", signedIn: true },
  { id: "trading-account", path: "/track/trading/lists", signedIn: true, open: (page) => openAccount(page, "Combine 50K") },
  { id: "trading-practice", path: "/track/trading/lists", signedIn: true, open: (page) => openAccount(page, "Practice 50K") },
  { id: "trading-account-plain", path: "/track/trading/lists", signedIn: true, open: (page) => openAccount(page, "MT5 demo") },
  { id: "body", path: "/track/body", signedIn: true },
  { id: "body-old-week", path: "/track/body?week=2020-01-06", signedIn: true },
  { id: "brain", path: "/brain", signedIn: true },
  { id: "brain-found", path: "/brain", signedIn: true, open: (page) => askBrain(page, "climbing", /Aoife Byrne/) },
  { id: "lessons", path: "/brain/lessons", signedIn: true },
  { id: "ideas", path: "/brain/ideas", signedIn: true },
  { id: "lesson", path: "/brain/lessons", signedIn: true, open: (page) => openNote(page, "Wait for the 5-min") },
  { id: "lesson-draft", path: "/brain/lessons", signedIn: true, open: (page) => openNote(page, "One entry per level") },
  { id: "idea", path: "/brain/ideas", signedIn: true, open: (page) => openNote(page, "when to leave for the bus") },
  { id: "memory", path: "/brain/memories", signedIn: true, open: (page) => openNote(page, "walked home from Howth") },
  { id: "media", path: "/brain/media", signedIn: true },
  { id: "media-theme", path: "/brain/media", signedIn: true, open: openTheme },
  { id: "collection", path: "/brain/media", signedIn: true, open: (page) => openCollection(page, "Tidewatch") },
  { id: "collection-edit", path: "/brain/media", signedIn: true, open: async (page) => { await openCollection(page, "Tidewatch"); await page.getByRole("button", { name: "Edit the titles" }).filter({ visible: true }).click(); } },
  { id: "theme", path: "/brain/media", signedIn: true, open: async (page) => { await openTheme(page); await openCollection(page, "Comfort"); } },
  { id: "designed-collection", path: "/brain/media", signedIn: true, open: (page) => openDesigned(page, "Redline") },
  { id: "designed-theme", path: "/brain/media", signedIn: true, open: (page) => openDesigned(page, "Rainy days") },
  { id: "film-in-collection", path: "/brain/media", signedIn: true, open: async (page) => { await openCollection(page, "Tidewatch"); await page.getByRole("link", { name: /^Tidewatch: Undertow/ }).last().click(); await page.getByRole("heading", { level: 1, name: "Tidewatch: Undertow" }).waitFor(); } },
  { id: "film-grey", path: "/brain/media", signedIn: true, open: async (page) => { await openCollection(page, "Tidewatch"); await page.getByRole("link", { name: /^Saltglass/ }).click(); await page.getByRole("heading", { level: 1, name: "Saltglass" }).waitFor(); } },
  { id: "film-scene", path: "/brain/media", signedIn: true, open: openScene },
  { id: "film-scene-edit", path: "/brain/media", signedIn: true, open: async (page) => { await openScene(page); await openDialog(page, "Edit film", () => page.getByRole("button", { name: "Edit", exact: true }).filter({ visible: true }).click()); } },
  { id: "film-scene-menu", path: "/brain/media", signedIn: true, open: async (page) => { await openScene(page); await page.getByRole("button", { name: "More actions" }).filter({ visible: true }).click(); } },
  { id: "film-scene-background", path: "/brain/media", signedIn: true, open: async (page) => { await openScene(page); await page.getByRole("button", { name: "More actions" }).filter({ visible: true }).click(); await openDialog(page, "Its background", click(page, "menuitem", "Its background")); } },
  { id: "backgrounds", path: "/brain/media/backgrounds", signedIn: true, open: drawnSmall },
  { id: "backgrounds-again", path: "/brain/media/backgrounds", signedIn: true, open: (page) => openDialog(page, "Try again", () => page.getByRole("button", { name: "Try again" }).first().click()) },
  { id: "film-unsure", path: "/brain/media?kind=film&status=backlog", signedIn: true, open: (page) => openTitle(page, "Echo") },
  { id: "books", path: "/brain/media?kind=book", signedIn: true },
  { id: "films", path: "/brain/media?kind=film", signedIn: true },
  { id: "shows", path: "/brain/media?kind=show&status=done", signedIn: true },
  { id: "film", path: "/brain/media?kind=film&status=backlog", signedIn: true, open: (page) => openTitle(page, "Arrival") },
  { id: "film-watched", path: "/brain/media?kind=film&status=done", signedIn: true, open: (page) => openTitle(page, "Spirited Away") },
  { id: "perfumes", path: "/brain/media?kind=perfume", signedIn: true },
  { id: "perfumes-when", path: "/brain/media?kind=perfume&season=Winter&time=Evening", signedIn: true },
  { id: "perfumes-larp", path: "/brain/media?kind=perfume", signedIn: true, open: larp },
  { id: "perfume", path: "/brain/media?kind=perfume", signedIn: true, open: (page) => openPerfume(page, "Harbour", { inside: true }) },
  { id: "perfume-red", path: "/brain/media?kind=perfume", signedIn: true, open: (page) => openPerfume(page, "Crystal Avenue") },
  { id: "perfume-dark", path: "/brain/media?kind=perfume", signedIn: true, open: (page) => openPerfume(page, "Cedar Room") },
  { id: "perfume-pale", path: "/brain/media?kind=perfume", signedIn: true, open: (page) => openPerfume(page, "White Linen Day") },
  { id: "perfume-empty", path: "/brain/media?kind=perfume", signedIn: true, open: (page) => openPerfume(page, "Oud oil") },
  { id: "perfume-vault", path: "/brain/media?kind=perfume", signedIn: true, open: (page) => openPerfume(page, "Harbour Intense") },
  { id: "perfume-black", path: "/brain/media?kind=perfume", signedIn: true, open: (page) => openPerfume(page, "Salt Chapel", { black: true }) },
  { id: "book", path: "/brain/media?kind=book&status=in_progress", signedIn: true, open: (page) => openTitle(page, "Atomic Habits") },
  { id: "book-read", path: "/brain/media?kind=book&status=done", signedIn: true, open: (page) => openTitle(page, "The Psychology of Money") },
  { id: "book-new", path: "/brain/media?kind=book&status=backlog", signedIn: true, open: (page) => openTitle(page, "Zen and the Art") },
  { id: "people", path: "/brain/people", signedIn: true },
  { id: "people-found", path: "/brain/people", signedIn: true, open: (page) => askPeople(page, "trader", /Daniel Murphy/) },
  { id: "people-nobody", path: "/brain/people", signedIn: true, open: (page) => askPeople(page, "zebra", /Nobody matches/) },
  { id: "person", path: "/brain/people", signedIn: true, open: (page) => openPerson(page, "Aoife") },
  { id: "person-long", path: "/brain/people", signedIn: true, open: (page) => openPerson(page, "Maximiliana") },
  { id: "person-empty", path: "/brain/people", signedIn: true, open: (page) => openPerson(page, "Sam") },
  { id: "grow", path: "/grow", signedIn: true },
  { id: "reviews", path: "/grow/reviews", signedIn: true },
  { id: "review-week", path: WEEK_REVIEW, signedIn: true },
  { id: "review-week-old", path: "/grow/reviews/week/2020-01-06", signedIn: true },
  { id: "review-week-go", path: `${WEEK_REVIEW}/go`, signedIn: true },
  { id: "review-week-habits", path: `${WEEK_REVIEW}/go`, signedIn: true, open: (page) => reviewStep(page, /of your habits/) },
  { id: "review-week-plan", path: `${WEEK_REVIEW}/go`, signedIn: true, open: (page) => reviewStep(page) },
  { id: "review-month", path: MONTH_REVIEW, signedIn: true },
  { id: "review-month-go", path: `${MONTH_REVIEW}/go`, signedIn: true },
  { id: "review-month-change", path: `${MONTH_REVIEW}/go`, signedIn: true, open: (page) => reviewStep(page) },
  { id: "review-quarter", path: QUARTER_REVIEW, signedIn: true },
  { id: "review-quarter-correct", path: QUARTER_REVIEW, signedIn: true, open: (page) => openDialog(page, "Correct your answer", () => page.getByRole("button", { name: /^Correct/ }).first().click()) },
  { id: "review-quarter-waiting", path: reviewHref("quarter", quarterOf(reviewedDay)), signedIn: true },
  { id: "review-quarter-questions", path: QUARTER_REVIEW, signedIn: true, open: (page) => openDialog(page, "Questions", async () => { await page.getByRole("button", { name: "More" }).filter({ visible: true }).click(); await page.getByRole("menuitem", { name: "Edit questions" }).click(); }) },
  ...wrappedScreens,
  { id: "goal", path: "/grow", signedIn: true, open: (page) => openGoal(page, "Read on 25 evenings") },
  { id: "goal-year", path: "/grow", signedIn: true, open: (page) => openGoal(page, "Read on 300 evenings") },
  { id: "goal-money", path: "/grow", signedIn: true, open: (page) => openGoal(page, "Put money aside") },
  { id: "goal-tasks", path: "/grow", signedIn: true, open: (page) => openGoal(page, "Get the flat") },
  { id: "goal-rules", path: "/grow", signedIn: true, open: (page) => openGoal(page, "20 trades with every rule kept") },
  { id: "goal-ended", path: "/grow", signedIn: true, open: (page) => openGoal(page, "Meditate on 28 days") },
  { id: "goal-long", path: "/grow", signedIn: true, open: (page) => openGoal(page, "Move abroad") },
  { id: "goal-long-money", path: "/grow", signedIn: true, open: (page) => openGoal(page, "Save for a van") },
  { id: "parcels", path: "/track/parcels", signedIn: true },
  { id: "parcel", path: "/track/parcels", signedIn: true, open: (page) => openParcel(page, "Running shoes") },
  { id: "parcel-unknown", path: "/track/parcels", signedIn: true, open: (page) => openParcel(page, "Phone case") },
  { id: "countdowns", path: "/grow/countdowns", signedIn: true },
  { id: "ideas-category", path: "/brain/ideas?category=1", signedIn: true },
  { id: "book-add", path: "/brain/media?kind=book", signedIn: true, open: (page) => findTitle(page, "book", "atomic") },
  { id: "brain-add", path: "/brain", signedIn: true, open: (page) => openDialog(page, "Add an idea", () => page.getByRole("button", { name: "Add to Brain" }).filter({ visible: true }).first().click()) },
  { id: "brain-link", path: "/brain/ideas", signedIn: true, open: async (page) => { await openNote(page, "when to leave for the bus"); await openDialog(page, "Link something", click(page, "button", "Link something")); } },
  { id: "person-add", path: "/brain/people", signedIn: true, open: (page) => openDialog(page, "Add someone", click(page, "button", "Add someone")) },
  { id: "person-edit", path: "/brain/people", signedIn: true, open: async (page) => { await openPerson(page, "Aoife"); await openDialog(page, /^Edit Aoife/, click(page, "button", "Edit")); } },
  { id: "people-groups", path: "/brain/people", signedIn: true, open: async (page) => { await click(page, "button", "More actions")(); await openDialog(page, "Groups", click(page, "menuitem", "Groups")); } },
  { id: "collection-new", path: "/brain/media", signedIn: true, open: async (page) => { await openDialog(page, "New collection", addToMedia(page, "New collection")); await page.getByLabel("Name").fill("Harbour Lights"); await page.getByRole("list", { name: "You have these already" }).waitFor(); } },
  { id: "theme-new", path: "/brain/media", signedIn: true, open: async (page) => { await openDialog(page, "New theme", addToMedia(page, "New theme")); await page.getByLabel("Name").fill("Horror nights"); } },
  { id: "collection-place", path: "/brain/media", signedIn: true, open: (page) => openPlace(page, "The Ninth Wave") },
  { id: "collection-add", path: "/brain/media", signedIn: true, open: async (page) => { await openCollection(page, "Tidewatch"); await page.getByRole("button", { name: "Edit the titles" }).filter({ visible: true }).click(); await openDialog(page, "Add titles", click(page, "button", "Add titles")); } },
  { id: "design-wish", path: "/brain/media", signedIn: true, open: (page) => openDesignMenu(page, "Design this page") },
  { id: "design-earlier", path: "/brain/media", signedIn: true, open: (page) => openDesignMenu(page, "Earlier designs") },
  { id: "film-which", path: "/brain/media?kind=film&status=backlog", signedIn: true, open: async (page) => { await openTitle(page, "Echo"); await openDialog(page, "Which one is it?", () => page.getByRole("button", { name: /^Echo/ }).click()); await page.getByRole("list", { name: "It could be" }).waitFor(); } },
  { id: "film-add", path: "/brain/media?kind=film", signedIn: true, open: (page) => findTitle(page, "film", "arrival") },
  { id: "perfume-check", path: "/brain/media?kind=perfume", signedIn: true, open: (page) => checkPerfume(page, "dior sauvage") },
  { id: "perfume-check-unsure", path: "/brain/media?kind=perfume", signedIn: true, open: (page) => checkPerfume(page, "angel") },
  { id: "perfume-add", path: "/brain/media?kind=perfume", signedIn: true, open: (page) => findPerfume(page, "sauvage") },
  { id: "perfume-add-unknown", path: "/brain/media?kind=perfume", signedIn: true, open: (page) => findPerfume(page, "corner shop oud") },
  { id: "perfume-edit", path: "/brain/media?kind=perfume", signedIn: true, open: async (page) => { await openPerfume(page, "Harbour Intense"); await page.getByRole("button", { name: "More actions" }).filter({ visible: true }).click(); await openDialog(page, "Edit perfume", click(page, "menuitem", "Edit")); } },
  { id: "book-log", path: "/brain/media?kind=book", signedIn: true, open: (page) => openDialog(page, "What did you read?", () => page.getByRole("button", { name: "Add what you read" }).filter({ visible: true }).first().click()) },
  { id: "book-link", path: "/brain/media?kind=book", signedIn: true, open: async (page) => { await openTitle(page, "Atomic Habits"); await openDialog(page, "Link a habit or task", click(page, "button", /^Link a habit or task/)); } },
  { id: "book-finish", path: "/brain/media?kind=book&status=done", signedIn: true, open: async (page) => { await openTitle(page, "The Psychology of Money"); await openDialog(page, "How was it?", click(page, "button", /^Getting rich/)); } },
  { id: "book-next", path: "/brain/media?kind=book&status=done", signedIn: true, open: async (page) => { await openTitle(page, "The Psychology of Money"); await openDialog(page, "What’s the next book?", click(page, "button", /^Next book for/)); } },
  { id: "ideas-done", path: "/brain/ideas", signedIn: true, open: async (page) => { await page.getByRole("button", { name: /^Done \d+$/ }).filter({ visible: true }).click(); await page.getByRole("list", { name: "Done ideas" }).waitFor(); } },
  { id: "money-suggested", path: "/track/money/subscriptions", signedIn: true, open: (page) => openDialog(page, "Add a subscription", click(page, "button", /^Add Claude/)) },
  { id: "parcel-add", path: "/track/parcels", signedIn: true, open: (page) => openDialog(page, "Add a parcel", () => page.getByRole("button", { name: "Add a parcel" }).filter({ visible: true }).first().click()) },
  { id: "countdown-add", path: "/grow/countdowns", signedIn: true, open: (page) => openDialog(page, "Add a countdown", () => page.getByRole("button", { name: "Add a countdown" }).filter({ visible: true }).first().click()) },
  { id: "idea-categories", path: "/brain/ideas", signedIn: true, open: (page) => openDialog(page, "Edit categories", () => page.getByRole("button", { name: "Edit categories" }).filter({ visible: true }).first().click()) },
  {
    id: "goal-add-long",
    path: "/grow",
    signedIn: true,
    open: async (page) => {
      await openDialog(page, "Add a goal", () => page.getByRole("button", { name: "Add a goal" }).filter({ visible: true }).first().click());
      await page.getByRole("dialog", { name: "Add a goal" }).getByLabel("For").selectOption({ label: "A year or more" });
    },
  },
  { id: "goal-add", path: "/grow", signedIn: true, open: (page) => openDialog(page, "Add a goal", () => page.getByRole("button", { name: "Add a goal" }).filter({ visible: true }).first().click()) },
  { id: "grades", path: "/track/grades", signedIn: true },
  { id: "grades-module", path: "/track/grades/module?name=COMP2007", signedIn: true },
  { id: "grades-add", path: "/track/grades", signedIn: true, open: (page) => openDialog(page, "Add a mark", click(page, "button", "Add a mark")) },
  { id: "money", path: "/track/money", signedIn: true },
  { id: "money-list", path: "/track/money", signedIn: true, open: (page) => click(page, "button", "Show as a list")() },
  { id: "money-lists", path: "/track/money/lists", signedIn: true },
  { id: "money-import", path: "/track/money/import", signedIn: true },
  { id: "money-import-check", path: "/track/money/import", signedIn: true, open: chooseStatement },
  { id: "money-subscriptions", path: "/track/money/subscriptions", signedIn: true },
  { id: "money-add", path: "/track/money", signedIn: true, open: (page) => openDialog(page, "Add an entry", click(page, "button", "Type one in")) },
  { id: "money-edit", path: "/track/money", signedIn: true, open: (page) => openDialog(page, "Edit entry", () => page.getByRole("button", { name: /^Charting/ }).click()) },
  { id: "money-export", path: "/track/money", signedIn: true, open: openExport },
  { id: "money-edit-list", path: "/track/money/lists", signedIn: true, open: (page) => openDialog(page, "Edit list", click(page, "button", /^Trading/)) },
  { id: "money-edit-subscription", path: "/track/money/subscriptions", signedIn: true, open: (page) => openDialog(page, "Edit subscription", click(page, "button", /^Netflix/)) },
  { id: "money-splits", path: "/track/money/splits", signedIn: true },
  { id: "money-split", path: "/track/money", signedIn: true, open: openSplit },
  { id: "money-edit-split-group", path: "/track/money/splits", signedIn: true, open: (page) => openDialog(page, "Edit group", click(page, "button", /^Wages .*Rent/)) },
  { id: "habits", path: "/habits", signedIn: true },
  { id: "habit-detail", path: "/habits", signedIn: true, open: (page) => goToHabitDetail(page) },
  { id: "habit-timed", path: "/habits", signedIn: true, open: (page) => goToHabitDetail(page, /Practise guitar/) },
  { id: "habit-linked", path: "/habits", signedIn: true, open: (page) => goToHabitDetail(page, /Yoga/) },
  { id: "habit-quit", path: "/habits", signedIn: true, open: (page) => goToHabitDetail(page, /No phone in bed/) },
  {
    id: "tasks-task-open",
    path: "/tasks/upcoming",
    signedIn: true,
    open: async (page) => {
      await click(page, "button", /^Renew car insurance/)();
      await page.getByRole("complementary", { name: "Edit task" }).waitFor();
    },
  },
  { id: "classes", path: "/classes", signedIn: true },
  { id: "classes-empty-week", path: "/classes?week=2020-01-06", signedIn: true },
  { id: "classes-edit-class", path: "/classes", signedIn: true, open: (page) => openClass(page, /Web development/) },
  { id: "classes-question", path: "/classes", signedIn: true, open: askAboutClass },
  { id: "classes-link-changes", path: "/classes", signedIn: true, open: (page) => openDialog(page, "Timetable changes", click(page, "button", /changes to review/)) },
  { id: "classes-link-disconnect", path: "/classes/import", signedIn: true, open: (page) => openDialog(page, "Disconnect the timetable link?", click(page, "button", "Disconnect")) },
  { id: "classes-import-preview", path: "/classes/import", signedIn: true, open: previewImport },
  { id: "tasks-inbox", path: "/tasks/inbox", signedIn: true },
  {
    id: "tasks-new-assignment",
    path: "/tasks/inbox",
    signedIn: true,
    open: async (page) => {
      await openNewTask(page);
      const dialog = page.getByRole("dialog", { name: "New task" });
      await dialog.getByRole("switch", { name: "Assignment" }).click();
      await dialog.getByLabel("Module").scrollIntoViewIfNeeded();
    },
  },
  { id: "tasks-quick-add", path: "/tasks/upcoming", signedIn: true, open: typeQuickAdd },
  {
    id: "tasks-repeat-question",
    path: "/tasks/upcoming",
    signedIn: true,
    open: async (page) => {
      await click(page, "button", /^Renew car insurance/)();
      await page.getByRole("complementary", { name: "Edit task" }).getByLabel("Notes").fill("Compare quotes first.");
      await page.getByRole("group", { name: /^This task repeats/ }).waitFor();
    },
  },
  { id: "track", path: "/track", signedIn: true },
  { id: "to-sort", path: "/inbox", signedIn: true },
  { id: "tasks-use-template", path: "/tasks/templates", signedIn: true, open: (page) => openDialog(page, "Weekend away", click(page, "button", "Use Weekend away")) },
  { id: "settings", path: "/settings", signedIn: true },
  { id: "settings-appearance", path: "/settings/appearance", signedIn: true },
  { id: "settings-own-accent", path: "/settings/appearance", signedIn: true, open: openAccentWheel },
  { id: "settings-notifications", path: "/settings/notifications", signedIn: true },
  { id: "settings-calendar", path: "/settings/calendar", signedIn: true },
  { id: "settings-ai", path: "/settings/ai", signedIn: true },
  { id: "settings-trading", path: "/settings/trading", signedIn: true },
  { id: "settings-solana", path: "/settings/solana", signedIn: true },
  { id: "settings-integrations", path: "/settings/integrations", signedIn: true },
  {
    id: "integrations-app-password",
    path: "/settings/integrations",
    signedIn: true,
    open: (page) => openDialog(page, "Create an app password", click(page, "button", "Create an app password")),
  },
  {
    id: "integrations-add-to-reminders",
    path: "/settings/integrations",
    signedIn: true,
    open: async (page) => {
      await openDialog(page, "Create an app password", click(page, "button", "Create an app password"));
      const dialog = page.getByRole("dialog", { name: "Create an app password" });
      await dialog.getByLabel("Device").fill("iPad");
      await openDialog(page, "Add it to Reminders", () => dialog.getByRole("button", { name: /^Create/ }).click());
    },
  },
  { id: "settings-activity", path: "/settings/activity", signedIn: true },
  { id: "settings-sign-in", path: "/settings/sign-in", signedIn: true },
  { id: "settings-data", path: "/settings/data", signedIn: true },
  {
    id: "habit-linked-edit",
    path: "/habits",
    signedIn: true,
    open: async (page) => {
      await goToHabitDetail(page, /Yoga/);
      await openDialog(page, "Edit habit", click(page, "button", "Edit"));
      await page.getByRole("dialog", { name: "Edit habit" }).getByLabel("Shares its streak with").scrollIntoViewIfNeeded();
    },
  },
  {
    id: "habits-new-habit",
    path: "/habits",
    signedIn: true,
    open: async (page) => {
      await openDialog(page, "New habit", click(page, "button", "New habit"));
      const dialog = page.getByRole("dialog", { name: "New habit" });
      await dialog.getByLabel("Name").fill("Practise guitar");
      await dialog.getByText("Count", { exact: true }).click();
      await dialog.getByLabel("Target").fill("20");
      await dialog.getByLabel("Unit").fill("minutes");
      await dialog.getByText("Some days").click();
      await dialog.getByRole("switch", { name: "Reminder on" }).click();
    },
  },
  { id: "today-capture", path: "/", signedIn: true, open: (page) => openDialog(page, "Capture", () => page.keyboard.press("n")) },
  {
    id: "search",
    path: "/",
    signedIn: true,
    open: async (page) => {
      await openDialog(page, "Search or add", () => page.keyboard.press("ControlOrMeta+k"));
      await page.getByRole("combobox", { name: /^Search/ }).fill("re");
      await page.getByRole("option", { name: /Read 20 pages/ }).waitFor();
    },
  },
];

/** Every state captured on phones, screens first. */
export const inventory: ScreenEntry[] = [...screens, ...openStates];

/** Opens an entry's page, runs its action and waits until the page has settled. */
export async function showEntry(page: Page, entry: ScreenEntry) {
  if (!entry.signedIn) await page.context().clearCookies();
  const response = await page.goto(entry.path);
  // The not-found screen would pass every check, so a missing page has to fail by itself.
  if (!response?.ok()) throw new Error(`${entry.path} answered ${response?.status()}`);
  await page.waitForLoadState("networkidle");
  await entry.open?.(page);
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}
