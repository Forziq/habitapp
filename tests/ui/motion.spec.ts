import { expect, test } from "./fixtures";

test("dragging along the tab bar onto a tab opens that tab", async ({ page }) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const nav = page.getByRole("navigation", { name: "Main" });
  const start = (await nav.getByRole("link", { name: "Today" }).boundingBox())!;
  const end = (await nav.getByRole("link", { name: "Tasks" }).boundingBox())!;
  const y = start.y + start.height / 2;
  await page.evaluate(() => {
    Element.prototype.setPointerCapture = () => {}; // synthetic pointers can't be captured
  });
  const fire = (target: "Today" | "nav", type: string, clientX: number) =>
    (target === "nav" ? nav : nav.getByRole("link", { name: "Today" })).dispatchEvent(type, {
      pointerId: 7,
      pointerType: "touch",
      isPrimary: true,
      button: 0,
      bubbles: true,
      clientX,
      clientY: y,
    });

  const from = start.x + start.width / 2;
  const to = end.x + end.width / 2;
  await fire("Today", "pointerdown", from);
  for (let step = 1; step <= 8; step++) {
    await fire("nav", "pointermove", from + ((to - from) * step) / 8);
    await page.waitForTimeout(16);
  }
  await expect(page.locator(".tab-marker")).toHaveAttribute("data-dragging", "");
  await fire("nav", "pointerup", to);

  await expect(page).toHaveURL(/\/tasks\/inbox$/);
  await expect(nav.getByRole("link", { name: "Tasks" })).toHaveAttribute("aria-current", "page");
  await expect(page.locator(".tab-marker")).not.toHaveAttribute("data-dragging", "");
});

test("a sheet animates out before it closes, keeping its content", async ({ page }) => {
  await page.goto("/tasks/inbox");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: /^Book dentist/ }).click();
  const dialog = page.getByRole("dialog", { name: "Edit task" });
  await expect(dialog.getByLabel("Title")).toHaveValue("Book dentist");

  await dialog.getByRole("button", { name: "Cancel" }).click();
  // Mid-exit: still open, marked closing, and still showing the task it was editing.
  await expect(dialog).toHaveAttribute("data-closing", "");
  await expect(dialog.getByLabel("Title")).toHaveValue("Book dentist");
  await expect(dialog).toBeHidden();
});
