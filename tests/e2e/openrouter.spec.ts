import { expect, test, type Page } from "@playwright/test";

const phone = { width: 390, height: 844 };

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
});

async function capture(page: Page, text: string) {
  await page.getByRole("button", { name: "Capture", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Capture" });
  await sheet.getByRole("textbox").fill(text);
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
}

async function switchTo(page: Page, on: boolean) {
  await page.goto("/settings/ai");
  await page.getByRole("switch", { name: "OpenRouter" }).setChecked(on, { force: true });
  await expect(page.getByText(on ? "this month" : "Off. Work waits in the queue for Claude.")).toBeVisible();
  // Saved, not just shown.
  await expect(async () => {
    await page.reload();
    await expect(page.getByRole("switch", { name: "OpenRouter" })).toBeChecked({ checked: on, timeout: 1000 });
  }).toPass();
}

test("off, nothing offers OpenRouter; on, it sorts a note, splits a task and reads pasted text", async ({ page }) => {
  await page.goto("/tasks/inbox");
  await page.getByRole("button", { name: "Lists and templates" }).click();
  await expect(page.getByRole("menuitem", { name: "New task" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Paste text" })).toHaveCount(0);

  await switchTo(page, true);

  // A cap of its own, checked before it's saved.
  const cap = page.getByLabel("Most in a month");
  await cap.fill("0");
  await cap.press("Enter");
  await expect(page.getByText("Use $1 to $100.")).toBeVisible();
  await cap.fill("3");
  await cap.press("Enter");
  await expect(page.getByText("$3.00")).toBeVisible();

  // Paste: find, untick one, add the rest.
  await page.goto("/tasks/inbox");
  await page.getByRole("button", { name: "Lists and templates" }).click();
  await page.getByRole("menuitem", { name: "Paste text" }).click();
  const paste = page.getByRole("dialog", { name: "Paste text" });
  await paste.getByRole("textbox", { name: "Text to read" }).fill("Essay due on 15 January at 5pm.");
  await paste.getByRole("button", { name: "Find tasks" }).click();
  await expect(paste.getByRole("heading", { name: "3 tasks found" })).toBeVisible();
  await paste.getByRole("checkbox", { name: "Keep Buy a graphing calculator" }).uncheck({ force: true });
  await paste.getByRole("button", { name: /^Book a slot with the tutor/ }).click();
  await paste.getByLabel("Title").fill("Email the tutor");
  await paste.getByRole("button", { name: "Add 2 tasks" }).click();
  await expect(paste).toBeHidden();
  await expect(page.getByText("Added 2 tasks")).toBeVisible();
  const list = page.getByRole("main");
  await expect(list.getByRole("button", { name: /^Hand in the marketing essay/ })).toBeVisible();
  await expect(list.getByRole("button", { name: /^Buy a graphing calculator/ })).toHaveCount(0);

  // A split is shown before it's saved.
  await list.getByRole("button", { name: /^Email the tutor/ }).click();
  const task = page.getByRole("dialog", { name: "Edit task" });
  await task.getByRole("button", { name: "Ask Claude to split" }).click();
  await task.getByRole("button", { name: "Run with OpenRouter now" }).click();
  const steps = page.getByRole("dialog", { name: "Suggested steps" });
  await steps.getByRole("textbox", { name: "Step 1" }).fill("Open the inbox");
  await steps.getByRole("checkbox", { name: "Keep step 3" }).uncheck({ force: true });
  await steps.getByRole("button", { name: "Add 2 steps" }).click();
  await expect(steps).toBeHidden();
  await expect(task.getByRole("textbox", { name: "Rename Open the inbox" })).toBeVisible();
  await expect(task.getByRole("button", { name: "Ask Claude to split" })).toBeVisible();
  await task.getByRole("button", { name: "Close" }).click();

  // The queue page runs a queued note.
  await page.goto("/inbox");
  await capture(page, "OpenRouter sorts this");
  await page.getByRole("button", { name: "Pick" }).click();
  await page.getByRole("checkbox", { name: /OpenRouter sorts this/ }).check({ force: true });
  await page.getByRole("button", { name: "Queue 1 for Claude" }).click();
  await expect(page.getByRole("list", { name: "Queued" }).getByRole("button", { name: "Run with OpenRouter now" }).first()).toBeVisible();
  await page.goto("/settings/ai/queue");
  await page.getByRole("button", { name: "Run now with OpenRouter: OpenRouter sorts this" }).click();
  await expect(page.getByText("Added task “Sort this note”")).toBeVisible();
  await expect(page.getByText("OpenRouter sorts this")).toHaveCount(0);

  await switchTo(page, false);
  await page.goto("/settings/ai/queue");
  await expect(page.getByRole("button", { name: /^Run now/ })).toHaveCount(0);
});
