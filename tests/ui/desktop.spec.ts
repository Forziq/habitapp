import type { Locator } from "@playwright/test";
import { expect, test } from "./fixtures";
import { screens, showEntry } from "./screens";

test("a task edits itself in the side panel and J, K and Esc move around", async ({ page }) => {
  await page.goto("/tasks/upcoming");
  await page.waitForLoadState("networkidle");
  const panel = page.getByRole("complementary", { name: "Edit task" });

  await page.keyboard.press("j");
  await expect(panel.getByLabel("Title")).toHaveValue("Plan the quarterly review");
  await page.keyboard.press("j");
  await expect(panel.getByLabel("Title")).toHaveValue("Pick up prescription");
  await page.keyboard.press("k");
  await expect(panel.getByLabel("Title")).toHaveValue("Plan the quarterly review");

  // Typed letters stay in the field, and the change saves by itself.
  const notes = panel.getByLabel("Notes");
  const before = await notes.inputValue();
  await notes.fill(`${before}jk`);
  await expect(panel.getByText("Saved")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: /^Plan the quarterly review/ }).click();
  await expect(notes).toHaveValue(`${before}jk`);
  await notes.fill(before);
  await expect(panel.getByText("Saved")).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
});

test("⌘K finds a task and opens it in its list", async ({ page }) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("combobox", { name: /^Search/ }).fill("boiler");
  await expect(page.getByRole("option", { name: /^Ring the landlord/ })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/tasks\/\d+/);
  await expect(page.getByRole("complementary", { name: "Edit task" }).getByLabel("Title")).toHaveValue(/^Ring the landlord/);
});

test("the habits table sorts by streak and back", async ({ page }) => {
  await page.goto("/habits");
  const first = page.getByRole("rowheader").first();
  await expect(first).toContainText("Drink water");
  await page.getByRole("button", { name: "Streak" }).click();
  await expect(first).toContainText("Read 20 pages");
  await page.getByRole("button", { name: "Streak" }).click();
  await expect(first).toContainText("Drink water");
});

test("Today gives the Top 3 and the habits half the page each, side by side", async ({ page }) => {
  await page.goto("/");
  const [day, top, habits] = await Promise.all(
    [page.getByRole("region", { name: /^Your day/ }), page.getByRole("region", { name: "Top 3 today" }), page.getByRole("region", { name: "Habits" })].map(async (part) => (await part.boundingBox())!),
  );
  expect(habits.x).toBeGreaterThan(top.x + top.width);
  for (const panel of [top, habits]) expect(panel.width).toBeGreaterThan(day.width * 0.45);
});

test("Today’s right column carries on under the habits, beside Next up", async ({ page }) => {
  const box = async (part: Locator) => (await part.boundingBox())!;
  const region = (name: string) => box(page.getByRole("region", { name, exact: true }));
  for (const id of ["today", "today-morning"]) {
    await showEntry(page, screens.find((entry) => entry.id === id)!);
    const [habits, nextUp, quiet, spent] = [await region("Habits"), await region("Next up"), await region("Quiet"), await box(page.getByRole("main").getByRole("link", { name: /spent today/i }))];
    for (const part of [spent, quiet]) expect(Math.abs(part.x - habits.x), id).toBeLessThan(2);
    expect(nextUp.x + nextUp.width, id).toBeLessThan(habits.x);
    // Before noon Your day comes between, so there it starts level with Next up.
    expect(Math.round(spent.y - (id === "today" ? habits.y + habits.height + 24 : nextUp.y)), id).toBe(0);
  }
});
