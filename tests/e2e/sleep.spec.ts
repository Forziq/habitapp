import { expect, test } from "@playwright/test";

const phone = { width: 390, height: 844 };

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
});

test("the week's wake-up times, the next morning and the Sleep page", async ({ page }) => {
  // The first open of the week asks for the week's times.
  const prompt = page.getByRole("region", { name: "Wake-up times this week" });
  await expect(prompt).toBeVisible();
  const fields = prompt.getByLabel(/^(Today · )?\w{3} \d+ \w{3}$/);
  const days = await fields.count();
  for (let i = 0; i < days; i++) await fields.nth(i).fill("07:30");
  await prompt.getByRole("button", { name: "Save" }).click();
  await expect(prompt).toBeHidden();
  await page.reload();
  await expect(page.getByRole("region", { name: "Wake-up times this week" })).toBeHidden();

  // The card shows the next morning; changing it changes that morning only.
  const next = page.getByRole("region", { name: "Next up" }).getByRole("button", { name: /^Wake-up/ });
  await next.click();
  const sheet = page.getByRole("dialog", { name: /^Wake-up (today|tomorrow)$/ });
  await sheet.getByLabel("Another time").fill("06:45");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  await expect(next).toContainText("06:45");

  // Without a time it says so, and never makes one up.
  await next.click();
  await sheet.getByRole("button", { name: "Clear the time" }).click();
  await expect(sheet).toBeHidden();
  await expect(next).toContainText("No time set");

  // Sleep, under Track: the week and the settings.
  await page.goto("/track/sleep");
  await expect(page.getByRole("heading", { name: "Sleep", level: 1 })).toBeVisible();
  const times = page.getByLabel(/^Wake-up time, /);
  await expect(times).toHaveCount(7);
  // Today was in the prompt, so it has its own time now (06:45 if it was also the next morning).
  const values = await times.evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
  expect(values.some((value) => value === "07:30" || value === "06:45")).toBe(true);
  const saved = page.waitForResponse((response) => response.request().method() === "POST");
  await page.getByLabel("Time to fall asleep").selectOption("30");
  await saved;
  await page.reload();
  await expect(page.getByLabel("Time to fall asleep")).toHaveValue("30");
  await expect(page.getByText("None yet")).toBeVisible();
});
