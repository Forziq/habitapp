import { expect, test } from "./fixtures";

type Icon = { src: string; sizes: string; type: string; purpose?: string };

test("manifest, service worker and icons make the app installable", async ({ page, request }) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");

  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(href, "link[rel=manifest]").toBeTruthy();
  const response = await request.get(new URL(href!, page.url()).toString());
  const manifest = await response.json();

  for (const key of ["name", "short_name", "start_url", "background_color", "theme_color"]) {
    expect(manifest[key], `manifest.${key}`).toBeTruthy();
  }
  expect(manifest.display).toBe("standalone");

  const icons: Icon[] = manifest.icons ?? [];
  for (const size of ["192x192", "512x512"]) {
    expect(
      icons.some((i) => i.sizes === size && i.type === "image/png"),
      `PNG icon ${size}`,
    ).toBe(true);
  }
  expect(icons.some((i) => i.purpose?.includes("maskable")), "maskable icon").toBe(true);

  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);

  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForLoadState("networkidle");
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null), "service worker controls the page").toBe(true);
});

test("splash screens load without signing in", async ({ browser, baseURL }) => {
  // iOS fetches startup images when the app is added to the Home Screen, possibly signed out.
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await page.goto("/login");
  const hrefs = await page.locator('link[rel="apple-touch-startup-image"]').evaluateAll((links) =>
    links.map((link) => link.getAttribute("href") ?? ""),
  );
  expect(hrefs.length, "startup images linked").toBeGreaterThanOrEqual(12);
  for (const href of hrefs) {
    const response = await context.request.get(href, { maxRedirects: 0 });
    expect(response.status(), href).toBe(200);
    expect(response.headers()["content-type"], href).toBe("image/png");
  }
  await context.close();
});
