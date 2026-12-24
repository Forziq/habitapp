import { expect, test, type Page } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
});

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true });

async function add(page: Page, name: string, fill: (sheet: ReturnType<Page["getByRole"]>) => Promise<void> = async () => {}) {
  await page.goto("/brain/people");
  await button(page, "Add someone").first().click();
  const sheet = page.getByRole("dialog", { name: "Add someone" });
  await sheet.getByLabel("Name", { exact: true }).fill(name);
  await fill(sheet);
  await sheet.getByRole("button", { name: "Add", exact: true }).click();
  await page.waitForURL(/\/brain\/people\/\d+$/);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  // While the sheet slides away the page can't take any typing.
  await expect(sheet).toBeHidden();
}

test("someone is added, gets facts and a gift idea, and is found by other words", async ({ page }) => {
  await add(page, "Daniel Murphy", async (sheet) => {
    await sheet.getByRole("button", { name: "College" }).click();
    await sheet.getByLabel("Who they are, in one line").fill("From my databases group");
    await sheet.getByLabel("Facts, one a line").fill("Trades gold\nHas a dog");
  });
  const facts = page.getByRole("region", { name: "Facts" });
  await expect(facts.getByRole("button", { name: "Change Trades gold" })).toBeVisible();

  // Another fact with Enter, one changed in its row, one deleted and brought back.
  await facts.getByLabel("Add a fact").fill("Plays chess");
  await facts.getByLabel("Add a fact").press("Enter");
  await expect(facts.getByRole("button", { name: "Change Plays chess" })).toBeEnabled();
  await expect(facts.getByLabel("Add a fact")).toHaveValue("");
  await facts.getByRole("button", { name: "Change Has a dog" }).click();
  await facts.getByRole("textbox", { name: "Change “Has a dog”" }).fill("Has a black dog");
  await page.keyboard.press("Enter");
  await expect(facts.getByRole("button", { name: "Change Has a black dog" })).toBeVisible();
  await facts.getByRole("button", { name: "Change Plays chess" }).click();
  await facts.getByRole("button", { name: "Delete" }).click();
  await expect(facts.getByText("Plays chess")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(facts.getByText("Plays chess")).toBeVisible();

  await button(page, "More about them").click();
  await page.getByRole("menuitem", { name: "Add a gift idea" }).click();
  await page.keyboard.type("A dog bowl");
  await page.keyboard.press("Enter");
  const given = page.getByRole("button", { name: "Given: A dog bowl" });
  await expect(given).toBeEnabled();
  await given.click();
  await expect(page.getByRole("button", { name: "Not given: A dog bowl" })).toHaveAttribute("aria-pressed", "true");

  // "trader" isn't written anywhere, and "uni" is another name for College.
  await page.getByRole("link", { name: "Back to People" }).filter({ visible: true }).click();
  await page.waitForURL("**/brain/people");
  const ask = page.getByRole("searchbox", { name: "Find someone" });
  const found = page.getByRole("list", { name: "Found" });
  for (const query of ["gold trader", "uni", "blakc dog"]) {
    await ask.fill(query);
    await expect(found.getByRole("link", { name: /^Daniel Murphy/ })).toBeVisible();
  }
  await ask.fill("zebra");
  await expect(page.getByText("Nobody matches")).toBeVisible();
  await page.getByRole("button", { name: "Show everyone" }).click();
  await page.getByRole("list", { name: "Everyone" }).getByRole("link", { name: /^Daniel Murphy/ }).click();

  await button(page, "More about them").click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.waitForURL("**/brain/people");
  await expect(page.getByRole("link", { name: /^Daniel Murphy/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByRole("link", { name: /^Daniel Murphy/ }).filter({ visible: true })).toBeVisible();
});

test("a birthday today is on Today, and a wrong one is refused", async ({ page }) => {
  // The app's day ends at 04:00, so ask the page which day it is.
  await page.goto("/");
  const heading = await page.getByRole("heading", { level: 1 }).textContent();
  const [, day, month] = heading!.match(/(\d+) (\w+)$/)!;
  await add(page, "Birthday Bea", async (sheet) => {
    await sheet.getByLabel("Birthday").fill("31");
    await sheet.getByLabel("Month").selectOption("February");
    await sheet.getByRole("button", { name: "Add", exact: true }).click();
    await expect(sheet.getByText("Not a valid birthday.")).toBeVisible();
    await sheet.getByLabel("Birthday").fill(day);
    await sheet.getByLabel("Month").selectOption(month);
  });
  await expect(page.getByRole("region", { name: "Birthday" })).toContainText(`${day} ${month}`);
  await page.goto("/");
  await page.getByRole("region", { name: "Quiet" }).getByRole("link", { name: /Birthday Bea’s birthday\s*today/ }).click();
  await page.waitForURL(/\/brain\/people\/\d+$/);
});

test("a captured note goes to someone who is there or someone new", async ({ page }) => {
  await add(page, "Capture Cara");
  for (const text of ["Moved to Galway", "Sings in a choir"]) {
    await button(page, "Capture").click();
    const sheet = page.getByRole("dialog", { name: "Capture" });
    await sheet.getByRole("textbox").fill(text);
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect(sheet).toBeHidden();
  }
  await page.goto("/inbox");
  const note = (text: string) => page.getByRole("list", { name: "To sort" }).getByRole("listitem").filter({ hasText: text });
  const picker = page.getByRole("dialog", { name: "Who is it about?" });
  await note("Moved to Galway").getByRole("button", { name: "Person" }).click();
  await picker.getByRole("button", { name: /^Capture Cara/ }).click();
  await expect(note("Moved to Galway")).toHaveCount(0);
  await note("Sings in a choir").getByRole("button", { name: "Person" }).click();
  await picker.getByLabel("Find someone").fill("Choir Conor");
  await picker.getByRole("button", { name: "Add “Choir Conor”" }).click();
  await expect(note("Sings in a choir")).toHaveCount(0);

  await page.goto("/brain/people");
  for (const [query, name] of [["galway", "Capture Cara"], ["choirs", "Choir Conor"]]) {
    await page.getByRole("searchbox", { name: "Find someone" }).fill(query);
    await expect(page.getByRole("list", { name: "Found" }).getByRole("link", { name: new RegExp(`^${name}`) })).toBeVisible();
  }
});

test("a group gets another name, and finds its people by it", async ({ page }) => {
  await add(page, "Gym Gary", async (sheet) => {
    await sheet.getByRole("button", { name: "New group" }).click();
    await sheet.getByLabel("The new group’s name").fill("Gym");
  });
  await page.goto("/brain/people");
  await button(page, "More actions").click();
  await page.getByRole("menuitem", { name: "Groups" }).click();
  await page.getByRole("dialog", { name: "Groups" }).getByRole("button", { name: /^Gym/ }).click();
  const edit = page.getByRole("dialog", { name: "Edit group" });
  await expect(edit.getByRole("button", { name: "Delete group" })).toHaveCount(0);
  await edit.getByLabel("Also called").fill("weights, FlyeFit");
  await edit.getByRole("button", { name: "Save" }).click();
  const groups = page.getByRole("dialog", { name: "Groups" });
  await expect(groups.getByRole("button", { name: /^Gym weights, FlyeFit/ })).toBeVisible();
  await groups.getByRole("button", { name: "Close" }).click();
  await expect(groups).toBeHidden();
  await page.getByRole("searchbox", { name: "Find someone" }).fill("flyefit");
  await expect(page.getByRole("list", { name: "Found" }).getByRole("link", { name: /^Gym Gary/ })).toBeVisible();
});
