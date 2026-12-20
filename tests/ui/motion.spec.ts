import { expect, test } from "./fixtures";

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
