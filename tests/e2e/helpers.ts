import { expect, type Locator, type Page } from "@playwright/test";
import sharp from "sharp";

/** Opens the full task form from the Tasks page's menu. */
export async function openNewTask(page: Page) {
  await page.getByRole("button", { name: "Lists and templates" }).click();
  await page.getByRole("menuitem", { name: "New task" }).click();
}

/** Opens the habit form: the button is worded differently before there are any habits. */
export async function openNewHabit(page: Page) {
  await page.getByRole("button", { name: /^(New habit|Add a habit)$/ }).click();
}

/** From the plus of Media, by what it says in its menu. */
export async function addToMedia(page: Page, item: string) {
  await page.getByRole("button", { name: "Add", exact: true }).filter({ visible: true }).click();
  await page.getByRole("menuitem", { name: item }).click();
}

export const png = () => sharp({ create: { width: 1800, height: 900, channels: 3, background: "#224466" } }).png().toBuffer();

/** Copies some text or, without any, a picture. The test browser keeps a clipboard of its own. */
export async function copy(page: Page, text?: string) {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate(async ([words, image]) => {
    if (words !== null) return navigator.clipboard.writeText(words);
    const blob = new Blob([Uint8Array.from(atob(image), (char) => char.charCodeAt(0))], { type: "image/png" });
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
  }, [text ?? null, text === undefined ? (await png()).toString("base64") : ""] as const);
}

export const pressPaste = (page: Page) => page.keyboard.press("ControlOrMeta+v");

/** The secret can only be put away once it has been copied. */
export async function copyAndClose(sheet: Locator) {
  await sheet.page().context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await sheet.getByRole("button", { name: /^Copy / }).click();
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(sheet).toBeHidden();
}

/** A new API token, made in Settings. */
export async function createToken(page: Page, name: string, access: "Read only" | "Read and write"): Promise<string> {
  await page.goto("/settings/integrations");
  await page.getByRole("button", { name: "New token" }).click();
  const dialog = page.getByRole("dialog", { name: "Create a token" });
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByText(access, { exact: true }).click();
  await dialog.getByRole("button", { name: "Create token" }).click();
  const shown = page.getByRole("dialog", { name: "Your new token" });
  // Masked until asked for.
  await expect(shown.getByTestId("new-token")).toContainText("••••");
  await shown.getByRole("button", { name: "Show" }).click();
  const token = (await shown.getByTestId("new-token").textContent())?.trim() ?? "";
  expect(token.length).toBeGreaterThan(20);
  await copyAndClose(shown);
  return token;
}

export async function revokeInUi(page: Page, name: string) {
  await page.goto("/settings/integrations");
  await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await page.getByRole("dialog", { name }).getByRole("button", { name: "Revoke token" }).click();
  await page.getByRole("alertdialog", { name: `Revoke ${name}?` }).getByRole("button", { name: "Revoke token" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: name })).toContainText("Revoked");
}

/** Picks an instrument in a trade's form, and adds it to the list first when it isn't there yet. */
export async function pickInstrument(form: Locator, name: string) {
  const field = form.getByRole("combobox", { name: "Instrument" });
  if ((await field.locator("option").allTextContents()).includes(name)) return void (await field.selectOption(name));
  await field.selectOption({ label: "Add another…" });
  await form.getByLabel("New instrument").fill(name);
  await form.getByRole("button", { name: "Add to my list" }).click();
  await expect(field).toHaveValue(name);
}
