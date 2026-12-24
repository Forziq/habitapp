import { expect, test, type Page } from "@playwright/test";
import { dayFor } from "../../src/lib/day";
import { openNewTask } from "./helpers";

const month = dayFor(new Date(), 4).slice(0, 7);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
});

/** Something ticked off this month, and a goal, so there are at least two cards. */
async function prepare(page: Page) {
  const title = "Return the library book";
  await page.goto("/tasks/inbox");
  await openNewTask(page);
  const sheet = page.getByRole("dialog", { name: "New task" });
  await sheet.getByLabel("Title").fill(title);
  await sheet.getByRole("button", { name: "Add task" }).click();
  await expect(sheet).toBeHidden();
  const complete = page.getByRole("checkbox", { name: `Complete ${title}`, exact: true });
  await complete.click();
  await expect(complete).toBeHidden();
  await page.goto("/grow");
  await page.getByRole("button", { name: "Add a goal" }).click();
  const goal = page.getByRole("dialog", { name: "Add a goal" });
  await goal.getByLabel("Goal", { exact: true }).fill("Clear the inbox");
  await goal.getByLabel("Fills itself from").selectOption("A task list");
  await goal.getByLabel("Tasks to finish").fill("1");
  await goal.getByRole("button", { name: "Save" }).click();
  await expect(goal).toBeHidden();
}

test("a month's cards open from its review, and move with a button, a key and a swipe", async ({ page }) => {
  await prepare(page);
  await page.goto(`/grow/reviews/month/${month}`);
  await page.getByRole("link", { name: "Wrapped" }).click();
  await page.waitForURL(`**/grow/wrapped/${month}`);
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();

  await page.evaluate(() => {
    document.addEventListener("lifeos-press", () => (document.body.dataset.presses = String(Number(document.body.dataset.presses ?? 0) + 1)));
  });
  const heading = page.getByRole("heading", { level: 1 });
  const first = (await heading.textContent())!;
  expect(first).toMatch(/^Your /);
  await expect(page.getByRole("button", { name: "Back", exact: true })).toBeDisabled();
  // The figure is the biggest thing by far, smaller only in a low window.
  const figureSize = () => page.locator(".figure-wrapped").evaluate((figure) => parseFloat(getComputedStyle(figure).fontSize));
  expect(await figureSize()).toBe(120);
  await page.setViewportSize({ width: 390, height: 660 });
  expect(await figureSize()).toBe(88);
  await page.setViewportSize({ width: 1440, height: 1000 });
  expect(await figureSize()).toBe(200);
  await page.setViewportSize({ width: 390, height: 844 });

  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(heading).not.toHaveText(first);
  await expect(heading).toBeFocused();
  const second = (await heading.textContent())!;
  await page.keyboard.press("ArrowLeft");
  await expect(heading).toHaveText(first);
  await page.keyboard.press("ArrowRight");
  await expect(heading).toHaveText(second);

  const swipe = (from: number, to: number) =>
    heading.evaluate((node, [x, end]) => {
      const fire = (type: string, clientX: number) => node.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: "touch", isPrimary: true, bubbles: true, clientX, clientY: 300 }));
      fire("pointerdown", x);
      fire("pointerup", end);
    }, [from, to]);
  await swipe(120, 320);
  await expect(heading).toHaveText(first);
  await swipe(320, 120);
  await expect(heading).toHaveText(second);
  // The field answers each step on, and none back.
  await expect(page.locator("body")).toHaveAttribute("data-presses", "3");

  const next = page.getByRole("button", { name: "Next", exact: true });
  while (await next.isVisible()) {
    const before = (await heading.textContent())!;
    await next.click();
    await expect(heading).not.toHaveText(before);
  }
  await page.getByRole("link", { name: "Done", exact: true }).click();
  await page.waitForURL(`**/grow/reviews/month/${month}`);
});

test("says so when there was nothing, and has no page for a year to come", async ({ page }) => {
  await page.goto("/grow/wrapped/2010");
  await expect(page.getByText("Nothing to look back on")).toBeVisible();
  expect((await page.goto("/grow/wrapped/2999"))?.status()).toBe(404);
  expect((await page.goto("/grow/wrapped/soon"))?.status()).toBe(404);
});

test("a new goal can open for the year ahead", async ({ page }) => {
  const year = String(Number(month.slice(0, 4)) + 1);
  await page.goto(`/grow?goal=${year}`);
  const sheet = page.getByRole("dialog", { name: "Add a goal" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByLabel("For", { exact: true })).toHaveValue(year);
});
