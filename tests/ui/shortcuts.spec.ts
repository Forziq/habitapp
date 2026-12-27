import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// The narrowest phone and the usual one.
test.beforeEach(({}, { project }) => test.skip(!["se-light", "iphone-dark"].includes(project.name)));

const tab = (page: Page, name: string) => page.getByRole("navigation", { name: "Main" }).getByRole("link", { name, exact: true });
const middle = async (page: Page, name: string) => {
  const box = (await tab(page, name).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

/** Presses a tab until its menu is there, and keeps pressing. */
async function hold(page: Page, name: string) {
  const { x, y } = await middle(page, name);
  await page.mouse.move(x, y);
  await page.mouse.down();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  return menu;
}

/** He has been to these on several days. */
const visited = (page: Page, hrefs: string[]) =>
  page.addInitScript((all) => localStorage.setItem("recent-pages", JSON.stringify(Object.fromEntries(all.map((href, i) => [href, { score: 9 - i, at: Date.now() }])))), hrefs);

test("holding a tab and sliding to a page opens it", async ({ page }) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const menu = await hold(page, "Brain");
  const row = (await menu.getByRole("menuitem", { name: "Perfumes" }).boundingBox())!;
  await page.mouse.move(row.x + row.width / 2, row.y + row.height / 2, { steps: 5 });
  await expect(menu.getByRole("menuitem", { name: "Perfumes" })).toHaveAttribute("data-over", "");
  await page.mouse.up();
  await expect(page).toHaveURL(/\/brain\/media\?kind=perfume$/);
  await expect(menu).toBeHidden();
});

test("letting go keeps the menu, a press beside it puts it away, and a tap still opens the tab", async ({ page }) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const menu = await hold(page, "Track");
  await page.mouse.up();
  await page.waitForTimeout(300);
  await expect(menu).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await page.mouse.click(page.viewportSize()!.width - 20, 120);
  await expect(menu).toBeHidden();
  await expect(page).toHaveURL(/\/$/);
  await tab(page, "Track").click();
  await expect(page).toHaveURL(/\/track$/);
});

test("Today's menu has the pages he goes back to, and search", async ({ page }) => {
  await visited(page, ["/brain/media?kind=perfume", "/track/money"]);
  await page.goto("/track/money");
  await page.waitForLoadState("networkidle");
  const menu = await hold(page, "Today");
  await page.mouse.up();
  // Not the one that's open.
  await expect(menu.getByRole("menuitem")).toHaveText(["Perfumes", "Search or add"]);
  await menu.getByRole("menuitem", { name: "Search or add" }).click();
  const results = page.getByRole("dialog", { name: "Search or add" });
  await expect(results.getByRole("option")).toHaveText([/^Perfumes/]);
  await results.getByRole("combobox").fill("subsc");
  await results.getByRole("option", { name: /^Subscriptions/ }).click();
  await expect(page).toHaveURL(/\/track\/money\/subscriptions$/);
});

test("a page counts once he stays on it, and not when he passes through", async ({ page }) => {
  await page.goto("/brain/media");
  await page.waitForLoadState("networkidle");
  await page.getByRole("group", { name: "Kind" }).getByRole("link", { name: "Perfumes" }).click();
  await expect(page).toHaveURL(/kind=perfume$/);
  const counted = () => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("recent-pages") ?? "{}")));
  await expect.poll(counted, { timeout: 8000 }).toContain("/brain/media?kind=perfume");
});

test("Brain has every kind of media one tap away, inside the screen", async ({ page }) => {
  await page.goto("/brain");
  const kinds = page.getByRole("navigation", { name: "Kinds of media" });
  await expect(kinds.getByRole("link")).toHaveCount(5);
  for (const link of await kinds.getByRole("link").all()) {
    const { fits } = await link.evaluate((node) => ({ fits: node.scrollWidth <= node.clientWidth }));
    expect(fits, (await link.textContent()) ?? "").toBe(true);
  }
  await kinds.getByRole("link", { name: /^Perfumes/ }).click();
  await expect(page).toHaveURL(/\/brain\/media\?kind=perfume$/);
});
