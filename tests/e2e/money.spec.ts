import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { addDays, dayFor } from "../../src/lib/day";
import { copy, png, pressPaste } from "./helpers";

const today = dayFor(new Date(), 4);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
});

test("an entry in three taps, the cockpit's ring, a list, a subscription and an export", async ({ page }) => {
  // Money isn't on the cockpit until it's used.
  await expect(page.getByText("Spent today")).toBeHidden();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Track" }).click();
  await page.getByRole("main").getByRole("link", { name: /^Money/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Money" })).toBeVisible();

  // Tap, type, Save: the amount has the focus and the rest is filled in.
  await page.getByRole("button", { name: "Type one in" }).click();
  const sheet = page.getByRole("dialog", { name: "Add an entry" });
  await expect(sheet.getByLabel("Amount in euro")).toBeFocused();
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet.getByRole("alert")).toContainText("Type an amount");
  await sheet.getByLabel("Amount in euro").pressSequentially("23,40");
  await sheet.getByLabel("Note (optional)").fill("Corner shop");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  const day = page.getByRole("region", { name: "Today", exact: true });
  await expect(day.getByRole("button", { name: /^Corner shop/ })).toContainText("€23.40");

  // Nobody said what it was for, so the page asks. One tap files it, and the split bar has it.
  const asked = page.getByRole("region", { name: "What were these for?" });
  await asked.getByRole("group", { name: "Category for Corner shop" }).getByRole("button", { name: "Shopping" }).click();
  await expect(asked).toBeHidden();
  await expect(page.getByRole("region", { name: "Where it went" })).toContainText("Shopping took 100%");
  await expect(page.getByRole("img", { name: /^Spent €23\.40 by day/ }).filter({ visible: true })).toBeVisible();

  // The ring on Today opens today's entries.
  await page.goto("/");
  const ring = page.getByRole("link", { name: /Spent today/ });
  await expect(ring).toContainText("€23.40");
  await ring.click();
  await expect(page).toHaveURL(new RegExp(`/track/money#day-${today}$`));

  // A list of his own, and money that came in, yesterday, in it.
  await page.goto("/track/money/lists");
  await page.getByRole("button", { name: "New list" }).click();
  await page.getByRole("dialog", { name: "New list" }).getByLabel("Name").fill("Side project");
  await page.getByRole("dialog", { name: "New list" }).getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("list", { name: "Lists" }).getByRole("listitem")).toHaveCount(2);
  await page.goto("/track/money");
  await page.getByRole("button", { name: "Type one in" }).click();
  await sheet.getByLabel("Amount in euro").fill("100");
  await sheet.getByText("Came in").click();
  await sheet.getByText("Side project").click();
  await sheet.getByRole("button", { name: "Yesterday" }).click();
  await sheet.getByLabel("Note (optional)").fill("Flyers for Sam");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();

  // The month of yesterday, which is another one on the 1st.
  const yesterday = addDays(today, -1);
  await page.goto(`/track/money?month=${yesterday.slice(0, 7)}`);
  await page.getByRole("group", { name: "Lists" }).getByRole("link", { name: "Side project" }).filter({ visible: true }).click();
  await expect(page.getByRole("button", { name: /^Flyers for Sam/ })).toContainText("+€100.00");
  await page.getByRole("button", { name: "Show as a list" }).click();
  await expect(page.getByRole("button", { name: /^Corner shop/ })).toHaveCount(0);

  await expect(page.getByRole("list", { name: "Yesterday" })).toContainText("Flyers for Sam");

  // Deleting can be undone.
  await page.getByRole("button", { name: /^Flyers for Sam/ }).filter({ visible: true }).click();
  await page.getByRole("dialog", { name: "Edit entry" }).getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("button", { name: /^Flyers for Sam/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: /^Flyers for Sam/ }).filter({ visible: true })).toBeVisible();

  // A subscription that renews today adds itself, and moves on.
  await page.goto("/track/money/subscriptions");
  await page.getByRole("button", { name: "Add a subscription" }).click();
  const subscription = page.getByRole("dialog", { name: "Add a subscription" });
  await subscription.getByLabel("Amount in euro").fill("12.99");
  await subscription.getByLabel("Name").fill("Netflix");
  await subscription.getByLabel("Next renewal").fill(today);
  await subscription.getByText("Personal").click();
  await subscription.getByRole("button", { name: "Save" }).click();
  await expect(subscription).toBeHidden();
  await expect(page.getByRole("button", { name: /^Netflix/ })).not.toContainText("Today");
  await page.goto("/track/money");
  await expect(day.getByRole("button", { name: /^Netflix/ })).toContainText("€12.99");

  // The export has the list's entries, as a CSV and as a PDF.
  await page.getByRole("button", { name: "Lists, splits, subscriptions, import and export" }).click();
  await page.getByRole("menuitem", { name: "Export" }).click();
  const exporting = page.getByRole("dialog", { name: "Export a list" });
  await exporting.getByText("Personal").click();
  await exporting.getByRole("button", { name: "This month" }).click();
  await expect(exporting.getByText("2 entries")).toBeVisible();
  const csv = page.waitForEvent("download");
  await exporting.getByRole("button", { name: "Download CSV" }).click();
  const file = await csv;
  expect(file.suggestedFilename()).toMatch(/^personal-\d{4}-\d\d-01-to-.*\.csv$/);
  expect(await readFile(await file.path(), "utf8")).toContain(`${today},Netflix,Personal,,12.99,EUR`);
  await expect(exporting).toBeHidden();
  const pdf = await page.request.get(`/api/money/export?list=1&from=${today}&to=${today}&format=pdf`);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
});

test("a screenshot of the banking app is queued as it arrives, picked or pasted, and can be deleted", async ({ page }) => {
  await page.goto("/track/money");
  const waiting = page.getByRole("list", { name: "Screenshots" }).getByRole("listitem");
  await page.getByLabel("Choose screenshots of your banking app").setInputFiles({ name: "revolut.png", mimeType: "image/png", buffer: await png() });
  await expect(waiting).toHaveCount(1);
  await expect(waiting).toContainText("Queued for Claude");
  await expect(waiting).toContainText("Today");

  // Pasted with the button, which is how it goes on the iPhone.
  await copy(page, "Only words");
  await page.getByRole("button", { name: "Paste a screenshot" }).click();
  await expect(page.getByText("No image copied yet")).toBeVisible();
  await copy(page);
  await page.getByRole("button", { name: "Paste a screenshot" }).click();
  await expect(waiting).toHaveCount(2);
  // And from the keyboard.
  await pressPaste(page);
  await expect(waiting).toHaveCount(3);

  await page.goto("/settings/ai");
  await expect(page.getByRole("list", { name: "Read a money screenshot" }).getByRole("listitem")).toHaveCount(3);

  await page.goto("/track/money");
  for (const left of [2, 1, 0]) {
    await waiting.first().getByRole("button", { name: /^Delete the screenshot/ }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete screenshot" }).click();
    await expect(waiting).toHaveCount(left);
  }
});

test("a bank statement is read, checked and added, and can be taken out again", async ({ page }) => {
  await page.goto("/track/money");
  await page.getByRole("button", { name: "Lists, splits, subscriptions, import and export" }).click();
  await page.getByRole("menuitem", { name: "Import a statement" }).click();
  const file = page.getByLabel("Choose a bank statement");
  await file.setInputFiles({ name: "statement.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7") });
  await expect(page.getByText("That’s a PDF")).toBeVisible();

  const rows = ["2026-03-02 10:00:00,Bookshop,-14.20,EUR,COMPLETED", "2026-03-03 10:00:00,Bakery,-3.10,EUR,COMPLETED", "2026-03-04 10:00:00,Ticket,-9.00,EUR,REVERTED"];
  const statement = { name: "statement.csv", mimeType: "text/csv", buffer: Buffer.from(["Started Date,Description,Amount,Currency,State", ...rows].join("\n")) };
  await file.setInputFiles(statement);
  await expect(page.getByRole("list", { name: "Left out" })).toContainText("Didn’t go through");
  await page.getByRole("checkbox", { name: /^Bakery/ }).uncheck({ force: true });
  await page.getByRole("button", { name: "Add 1 entry" }).click();
  await expect(page.getByRole("heading", { name: /1\s*entry added/ })).toBeVisible();
  await page.getByRole("link", { name: "See them" }).click();
  await expect(page).toHaveURL(/month=2026-03/);
  await expect(page.getByRole("button", { name: /^Bookshop/ }).filter({ visible: true })).toContainText("€14.20");

  // The same file again: only what isn't there yet.
  await page.goto("/track/money/import");
  await file.setInputFiles(statement);
  await expect(page.getByRole("list", { name: "Left out" }).getByRole("listitem").filter({ hasText: "Bookshop" })).toContainText("In Money already");
  await page.getByRole("button", { name: "Add 1 entry" }).click();
  await page.getByRole("button", { name: "Take them out" }).click();
  await expect(page.getByRole("button", { name: "Choose a statement" })).toBeVisible();
  await page.goto("/track/money?month=2026-03");
  await expect(page.getByRole("button", { name: /^Bookshop/ }).filter({ visible: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Bakery/ })).toHaveCount(0);
});

test("what counts as profit fills a goal for the month, and the card says when it's hit", async ({ page }) => {
  await page.goto("/track/money/lists");
  await page.getByRole("button", { name: "New list" }).filter({ visible: true }).first().click();
  const list = page.getByRole("dialog", { name: "New list" });
  await list.getByLabel("Name").fill("Reselling");
  await list.getByRole("switch", { name: "Counts as profit" }).click();
  await list.getByRole("button", { name: "Save" }).click();
  await expect(list).toBeHidden();

  await page.goto("/track/money");
  const month = page.getByRole("group", { name: /^Profit, [A-Z]/ });
  await expect(month).toContainText("€0.00");
  await month.getByRole("button", { name: /^Set a goal for/ }).click();
  const goal = page.getByRole("dialog", { name: "Add a goal" });
  await expect(goal.getByLabel("Goal")).toHaveValue("Profit");
  await expect(goal.getByRole("switch", { name: "Every month" })).toBeChecked();
  await goal.getByLabel("To make, EUR").fill("50");
  await goal.getByRole("button", { name: "Save" }).click();
  await expect(month).toContainText("€50.00 to go".replace(".00", ""));

  const add = async (amount: string, note: string, act?: (sheet: ReturnType<typeof page.getByRole>) => Promise<void>) => {
    await page.getByRole("button", { name: "Type one in" }).click();
    const sheet = page.getByRole("dialog", { name: "Add an entry" });
    await sheet.getByLabel("Amount in euro").fill(amount);
    await sheet.getByRole("radio", { name: "Reselling" }).check({ force: true });
    await sheet.getByLabel("Note (optional)").fill(note);
    await act?.(sheet);
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect(sheet).toBeHidden();
  };
  await add("10", "Postage");
  await expect(month).toContainText("−€10.00");
  // Not part of it, though it's in the list.
  await add("4", "Coffee", async (sheet) => void (await sheet.getByRole("switch", { name: "Counts as profit" }).click()));
  await expect(month).toContainText("−€10.00");
  await add("70", "Jacket sold", async (sheet) => void (await sheet.getByRole("radio", { name: "Came in" }).check({ force: true })));
  await expect(month).toContainText("€60.00");
  await expect(month).toContainText(/Hit on \d+ [A-Z]/);
});

test("a split group, an amount split by it, and a split that is kept", async ({ page }) => {
  await page.goto("/track/money");
  await page.getByRole("button", { name: "Split", exact: true }).click();
  await page.getByRole("dialog", { name: "Split an amount" }).getByRole("link", { name: "Set one up" }).click();
  await page.waitForURL("**/track/money/splits");

  await page.getByRole("button", { name: "Add a group" }).click();
  const form = page.getByRole("dialog", { name: "New group" });
  await form.getByLabel("Name").fill("Payout");
  await form.getByLabel("Part 1", { exact: true }).fill("Rent");
  await form.getByText("€", { exact: true }).first().click();
  await form.getByLabel("Amount in euro").fill("200");
  await form.getByLabel("Part 2", { exact: true }).fill("Tax");
  await form.getByLabel("Percentage", { exact: true }).and(form.getByRole("textbox")).fill("130");
  await expect(form.getByText(/shared out/)).toContainText("30% too much");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("alert")).toBeInViewport();
  await form.getByLabel("Percentage", { exact: true }).and(form.getByRole("textbox")).fill("30");
  await expect(form.getByText(/shared out/)).toContainText("70% left over");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form).toBeHidden();
  await expect(page.getByRole("button", { name: /^Payout/ })).toContainText("Rent €200.00 first · Tax 30%");

  // The parts change places by their handles.
  await page.getByRole("button", { name: /^Payout/ }).click();
  const edit = page.getByRole("dialog", { name: "Edit group" });
  const [from, to] = [await edit.getByRole("button", { name: "Reorder Tax" }).boundingBox(), await edit.getByRole("button", { name: "Reorder Rent" }).boundingBox()];
  await page.mouse.move(from!.x + 20, from!.y + 20);
  await page.mouse.down();
  await page.mouse.move(from!.x + 20, from!.y - 20, { steps: 5 });
  await page.mouse.move(to!.x + 20, to!.y, { steps: 10 });
  await page.mouse.up();
  await expect(edit.getByLabel("Part 1", { exact: true })).toHaveValue("Tax");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toBeHidden();
  await expect(page.getByRole("button", { name: /^Payout/ })).toContainText("Tax 30% · Rent €200.00 first");

  await page.goto("/track/money");
  await page.getByRole("button", { name: "Split", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Split an amount" });
  await expect(sheet.getByLabel("Amount in euro")).toBeFocused();
  await sheet.getByLabel("Amount in euro").pressSequentially("150");
  await expect(sheet.getByRole("listitem").filter({ hasText: "Rent" })).toContainText("€50.00 short");
  await sheet.getByLabel("Amount in euro").fill("1200");
  await expect(sheet.getByRole("listitem").filter({ hasText: "Tax" })).toContainText("€300.00");
  await expect(sheet.getByRole("listitem").filter({ hasText: "Left over" })).toContainText("€700.00");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();

  await page.goto("/track/money/splits");
  await expect(page.getByRole("region", { name: /^Split in/ })).toContainText("€300.00");
  await page.getByRole("region", { name: "Kept splits" }).getByRole("button", { name: /^Payout/ }).click();
  await page.getByRole("dialog", { name: "Payout" }).getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("region", { name: "Kept splits" })).toBeHidden();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("region", { name: "Kept splits" })).toBeVisible();
});
