import type { Page } from "@playwright/test";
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
