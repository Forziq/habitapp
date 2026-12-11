import type { Page } from "@playwright/test";

/**
 * Swipes a list row with synthetic touch pointer events: Playwright's WebKit has no
 * real touch swipes, and the row ignores mouse pointers on purpose.
 */
export async function swipeRow(page: Page, rowName: RegExp, dx: number) {
  const target = page.getByRole("button", { name: rowName });
  const box = (await target.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.evaluate(() => {
    Element.prototype.setPointerCapture = () => {}; // synthetic pointers can't be captured
  });
  const fire = (type: string, clientX: number) =>
    target.dispatchEvent(type, {
      pointerId: 7,
      pointerType: "touch",
      isPrimary: true,
      bubbles: true,
      clientX,
      clientY: y,
    });
  await fire("pointerdown", x);
  const steps = 8;
  for (let step = 1; step <= steps; step++) {
    await fire("pointermove", x + (dx * step) / steps);
    await page.waitForTimeout(16);
  }
  await fire("pointerup", x + dx);
  await page.waitForTimeout(400);
}
