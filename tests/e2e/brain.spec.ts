import { expect, test, type Page } from "@playwright/test";
import { createToken } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
});

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter({ visible: true });
const linked = (page: Page) => page.getByRole("region", { name: "Linked" });

/** From a shelf's own button. */
async function add(page: Page, shelf: "ideas" | "lessons" | "memories", text: string, note = "") {
  const words = { ideas: ["Add an idea", "What’s the idea?"], lessons: ["Add a lesson", "What did you learn?"], memories: ["Add a memory", "What do you want to remember?"] }[shelf];
  await page.goto(`/brain/${shelf}`);
  await button(page, words[0]).first().click();
  const sheet = page.getByRole("dialog", { name: words[0] });
  await sheet.getByLabel(words[1]).fill(text);
  await sheet.getByLabel("Note", { exact: true }).fill(note);
  await sheet.getByRole("button", { name: "Keep it" }).click();
  await page.waitForURL(new RegExp(`/brain/${shelf}/\\d+$`));
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("region", { name: /^(Idea|Lesson|Memory)$/ })).toContainText(text);
}

/** Does the open job of this type the way Claude does, through the API. */
async function doJob(page: Page, token: string, type: string, result: object) {
  const headers = { authorization: `Bearer ${token}` };
  const queue = await (await page.request.get("/api/v1/ai-queue", { headers })).json();
  const { id } = queue.groups.find((group: { type: string }) => group.type === type).jobs.at(-1);
  const done = await page.request.post(`/api/v1/ai-queue/${id}/complete`, { headers, data: result });
  expect(done.ok()).toBe(true);
}

test("a lesson is kept, found, still true, moved to another shelf, deleted and brought back", async ({ page }) => {
  await add(page, "lessons", "Never trade on an empty stomach", "Two bad mornings in a row.");
  await expect(page.getByRole("region", { name: "Note" })).toContainText("Two bad mornings");
  await button(page, "Still true").click();
  await expect(button(page, "Still true")).toHaveAttribute("aria-pressed", "true");

  await page.goto("/brain");
  await page.getByRole("searchbox", { name: "Find in Brain" }).fill("empty stomachs");
  await page.getByRole("list", { name: "Lessons, ideas and memories" }).getByRole("link", { name: /empty stomach/ }).click();
  await page.waitForURL(/\/brain\/lessons\/\d+$/);

  await button(page, "Edit").click();
  const sheet = page.getByRole("dialog", { name: "Edit lesson" });
  await sheet.getByText("Memory", { exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await page.waitForURL(/\/brain\/memories\/\d+$/);
  await button(page, "More about this memory").click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.waitForURL("**/brain/memories");
  await expect(page.getByRole("link", { name: /empty stomach/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByRole("link", { name: /empty stomach/ }).filter({ visible: true })).toBeVisible();
});

test("an idea is linked to something else and becomes a task", async ({ page }) => {
  await add(page, "memories", "Purple rain over Howth");
  await add(page, "ideas", "A postcard app");
  await button(page, "Link something").click();
  const sheet = page.getByRole("dialog", { name: "Link something" });
  await sheet.getByRole("searchbox").fill("purple");
  const found = sheet.getByRole("button", { name: /Purple rain over Howth/ });
  await found.click();
  await expect(found).toHaveAttribute("aria-pressed", "true");
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(sheet).toBeHidden();
  await expect(linked(page).getByRole("link", { name: /Purple rain/ })).toBeVisible();

  await button(page, "Make it a task").click();
  await expect(linked(page).getByRole("link", { name: /A postcard app/ })).toContainText("Task");
  await button(page, "Unlink Purple rain over Howth").click();
  await expect(linked(page).getByRole("link", { name: /Purple rain/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await linked(page).getByRole("link", { name: /Purple rain/ }).click();
  // Seen from the other side too.
  await page.waitForURL(/\/brain\/memories\/\d+$/);
  await expect(linked(page).getByRole("link", { name: /A postcard app/ })).toBeVisible();
});

test("Claude expands an idea and suggests a link: nothing is added until it's accepted", async ({ page }) => {
  const token = await createToken(page, "Brain e2e", "Read and write");
  await add(page, "memories", "The ferry to Holyhead");
  const memoryId = Number(page.url().split("/").at(-1));
  await add(page, "ideas", "A ferry timetable app");
  await button(page, "Expand this idea").click();
  await expect(page.getByRole("status").filter({ hasText: "Expand this idea" })).toContainText("Queued for Claude");
  await button(page, "Find connections").click();
  await expect(page.getByRole("status").filter({ hasText: "Find connections" })).toContainText("Queued for Claude");
  await doJob(page, token, "expand_idea", { expansion: { steps: ["Start with one route"], tasks: ["Find the ferry times", "Buy a boat"] } });
  await doJob(page, token, "find_connections", { links: [{ type: "brain", id: memoryId, reason: "The same crossing" }] });

  await page.goto("/brain");
  await page.getByRole("list", { name: "To look at" }).getByRole("link", { name: /A ferry timetable app 1 link and 2 tasks suggested/ }).click();
  const steps = page.getByRole("region", { name: "Next steps" });
  await expect(steps).toContainText("Added by Claude");
  await steps.getByRole("button", { name: "Add: Find the ferry times" }).click();
  await expect(steps.getByRole("listitem").filter({ hasText: "Find the ferry times" })).toContainText("Added");
  await steps.getByRole("button", { name: "Remove: Buy a boat" }).click();
  await expect(steps.getByText("Buy a boat")).toHaveCount(0);
  await expect(linked(page)).toContainText("The same crossing");
  await linked(page).getByRole("button", { name: "Keep: The ferry to Holyhead" }).click();
  await expect(linked(page).getByRole("button", { name: "Unlink The ferry to Holyhead" })).toBeVisible();

  await page.goto("/tasks/inbox");
  await expect(page.getByRole("button", { name: /^Find the ferry times/ })).toBeVisible();
  await expect(page.getByText("Buy a boat")).toHaveCount(0);
});

test("a trade's comment becomes a lesson, and Claude drafts another", async ({ page }) => {
  const token = await createToken(page, "Lesson e2e", "Read and write");
  const made = await page.request.post("/api/v1/trades", { headers: { authorization: `Bearer ${token}` }, data: { source: "futures", instrument: "MNQ", direction: "long", entryPrice: "20000", exitPrice: "19990", stopPrice: "19990", size: "1", pnl: "-20", comment: "Bought the top again" } });
  expect(made.ok()).toBe(true);
  await page.goto(`/track/trading/${(await made.json()).trade.id}`);
  await page.getByRole("region", { name: "Comments" }).getByRole("button", { name: "Make this a lesson" }).click();
  const sheet = page.getByRole("dialog", { name: "Add a lesson" });
  await expect(sheet.getByLabel("What did you learn?")).toHaveValue("Bought the top again");
  await sheet.getByLabel("What did you learn?").fill("Buy the pullback, not the top");
  await sheet.getByRole("button", { name: "Keep it" }).click();
  await expect(sheet).toBeHidden();
  await expect(linked(page).getByRole("link", { name: /Buy the pullback/ })).toContainText("from here");

  await button(page, "Draft a lesson").click();
  await expect(linked(page).getByRole("status")).toContainText("Queued for Claude");
  await doJob(page, token, "draft_lesson", { lesson: { text: "Mark the level before the open.", note: "This one was found mid-move." } });
  await page.reload();
  await expect(linked(page)).toContainText("Added by Claude");
  await linked(page).getByRole("button", { name: "Keep: Mark the level before the open." }).click();
  await expect(button(page, "Draft a lesson")).toBeVisible();
  await linked(page).getByRole("link", { name: /Mark the level/ }).click();
  await page.waitForURL(/\/brain\/lessons\/\d+$/);
  await expect(page.getByRole("region", { name: "Lesson", exact: true })).toContainText("Added by Claude");
});

test("a captured note goes to the shelf that's picked, and a stuck task to a lesson", async ({ page }) => {
  await button(page, "Capture").click();
  const capture = page.getByRole("dialog", { name: "Capture" });
  await capture.getByRole("textbox").fill("The heron at the canal");
  await capture.getByRole("button", { name: "Save" }).click();
  await expect(capture).toBeHidden();
  await page.goto("/inbox");
  await page.getByRole("list", { name: "To sort" }).getByRole("listitem").filter({ hasText: "The heron" }).getByRole("button", { name: "Brain" }).click();
  await page.getByRole("dialog", { name: "What is it?" }).getByRole("button", { name: /^Memory/ }).click();
  await expect(page.getByText("Added to Memories")).toBeVisible();
  await page.goto("/brain/memories");
  await page.getByRole("link", { name: /The heron at the canal/ }).click();
  await expect(page.getByRole("region", { name: "Memory", exact: true })).toContainText("Captured");

  await add(page, "ideas", "Sort the attic");
  await button(page, "Make it a task").click();
  await linked(page).getByRole("link", { name: /Sort the attic/ }).click();
  await page.waitForURL(/\/tasks\//);
  await button(page, "I’m stuck").first().click();
  await page.getByRole("dialog", { name: "What’s in the way?" }).getByRole("button", { name: "Tired" }).click();
  await button(page, "Make it a lesson").click();
  const sheet = page.getByRole("dialog", { name: "Add a lesson" });
  await expect(sheet).toContainText("Stuck on Sort the attic: tired");
  await sheet.getByLabel("What did you learn?").fill("Attics are a morning job");
  await sheet.getByRole("button", { name: "Keep it" }).click();
  await expect(page.getByText("Lesson kept")).toBeVisible();
});

test("ideas are put in categories of his own, narrowed and sorted", async ({ page }) => {
  await page.goto("/brain/ideas");
  const addIdea = async (text: string) => {
    await page.goto("/brain/ideas");
    await page.getByRole("button", { name: "Add an idea" }).filter({ visible: true }).first().click();
    const sheet = page.getByRole("dialog", { name: "Add an idea" });
    await sheet.getByLabel("What’s the idea?").fill(text);
    return sheet;
  };
  const first = await addIdea("Zebra crossing map");
  await first.getByRole("button", { name: "New category" }).click();
  await first.getByRole("group", { name: "New category" }).getByLabel("Name").fill("Apps");
  await first.getByRole("button", { name: "Add it" }).click();
  await expect(first.getByRole("button", { name: "Apps" })).toHaveAttribute("aria-pressed", "true");
  await first.getByRole("button", { name: "Keep it" }).click();
  await expect(page).toHaveURL(/\/brain\/ideas\/\d+/);
  const second = await addIdea("Aran islands by bike");
  await second.getByRole("button", { name: "Keep it" }).click();
  await expect(page).toHaveURL(/\/brain\/ideas\/\d+/);

  await page.goto("/brain/ideas");
  const chips = page.getByRole("group", { name: "Categories" });
  await chips.getByRole("link", { name: /^Apps/ }).click();
  await expect(page).toHaveURL(/category=\d+/);
  const rows = page.getByRole("list", { name: "Ideas" });
  await expect(rows.getByRole("listitem")).toHaveCount(1);
  // One that is opened keeps the category for the way back.
  await rows.getByRole("link", { name: /^Zebra/ }).click();
  await expect(page).toHaveURL(/\/brain\/ideas\/\d+\?category=\d+/);
  await page.goto("/brain/ideas");
  await expect(chips.getByRole("link", { name: /^No category/ })).toBeVisible();

  const saved = page.waitForResponse((response) => response.request().method() === "POST");
  await page.getByLabel("Sort ideas").selectOption({ label: "A to Z" });
  await saved;
  await page.reload();
  await expect(page.getByLabel("Sort ideas")).toHaveValue("az");
  const texts = await rows.getByRole("listitem").allTextContents();
  expect(texts.findIndex((text) => text.startsWith("Aran"))).toBeLessThan(texts.findIndex((text) => text.startsWith("Zebra")));
  await page.getByLabel("Sort ideas").selectOption({ label: "By category" });
  await expect(page.getByRole("region", { name: "Apps" }).getByRole("link", { name: /^Zebra/ })).toBeVisible();

  await page.getByRole("button", { name: "Edit categories" }).click();
  const sheet = page.getByRole("dialog", { name: "Edit categories" });
  await sheet.getByRole("button", { name: "Apps" }).click();
  await sheet.getByRole("button", { name: "Delete Apps" }).click();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(sheet.getByRole("button", { name: "Apps" })).toBeVisible();
});
