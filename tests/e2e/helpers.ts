import type { Page } from "@playwright/test";

/** Opens the full task form from the Tasks page's menu. */
export async function openNewTask(page: Page) {
  await page.getByRole("button", { name: "Lists and templates" }).click();
  await page.getByRole("menuitem", { name: "New task" }).click();
}

/** Opens the habit form: the button is worded differently before there are any habits. */
export async function openNewHabit(page: Page) {
  await page.getByRole("button", { name: /^(New habit|Add a habit)$/ }).click();
}
