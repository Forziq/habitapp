import { expect, test } from "./fixtures";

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
