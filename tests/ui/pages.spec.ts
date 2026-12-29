import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// Once with Safari's engine on a phone and once with Chromium's on a desktop: the colours and other sizes change nothing here.
test.beforeEach(({}, { project }) => test.skip(!["iphone-dark", "desk-dark"].includes(project.name)));

test.describe("from page to page", () => {
  const nav = (page: Page, name: string) => page.getByRole("navigation", { name: "Main" }).getByRole("link", { name, exact: true }).filter({ visible: true }).first();
  /** What is moving in the page's content, and the longest any of it takes. */
  const moving = (page: Page) =>
    page.evaluate(() => {
      const own = document.querySelector("main")!.getAnimations({ subtree: true }).filter((one) => !(one instanceof CSSAnimation) && !(one instanceof CSSTransition));
      return { count: own.length, longest: Math.max(0, ...own.map((one) => Number(one.effect!.getComputedTiming().endTime))), properties: [...new Set(own.flatMap((one) => (one.effect as KeyframeEffect).getKeyframes().flatMap((frame) => Object.keys(frame))))] };
    });
  /** The most that moved on every page opened from now on. Looked at with each change too: a slow machine can take longer over one frame than a page takes to come in. */
  async function watch(page: Page) {
    await page.evaluate(() => {
      const log: { path: string; count: number; copies: number }[] = [];
      (window as unknown as { pagesPut: typeof log }).pagesPut = log;
      let path = location.pathname;
      const look = () => {
        if (location.pathname !== path) log.push({ path: (path = location.pathname), count: 0, copies: 0 });
        const now = log.at(-1);
        if (!now) return;
        const own = document.querySelector("main")!.getAnimations({ subtree: true }).filter((one) => !(one instanceof CSSAnimation) && !(one instanceof CSSTransition));
        now.count = Math.max(now.count, own.length);
        now.copies = Math.max(now.copies, document.querySelectorAll(".page-leaving").length);
      };
      new MutationObserver(look).observe(document.body, { subtree: true, childList: true });
      requestAnimationFrame(function frame() {
        look();
        requestAnimationFrame(frame);
      });
    });
  }
  /** What came before is over, so only the next page counts. */
  const settled = (page: Page) => expect.poll(async () => (await moving(page)).count).toBe(0);
  const put = (page: Page) => page.evaluate(() => (window as unknown as { pagesPut: { path: string; count: number; copies: number }[] }).pagesPut);
  async function start(page: Page, path: string, reducedMotion: "reduce" | "no-preference" = "no-preference", attributes: Record<string, string> = {}) {
    await page.emulateMedia({ reducedMotion });
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await page.evaluate((given) => Object.assign(document.documentElement.dataset, given), attributes);
  }

  test("the first page is there at once", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/track", { waitUntil: "domcontentloaded" });
    expect((await moving(page)).count).toBe(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCSS("opacity", "1");
  });

  for (const pageMotion of ["glide", "depth"]) {
    test(`${pageMotion}: the next page moves in, is over in 350 ms and can be pressed meanwhile`, async ({ page }) => {
      await start(page, "/track", "no-preference", { pageMotion });
      await watch(page);
      await nav(page, "Brain").click();
      await page.waitForURL("**/brain");
      const now = await moving(page);
      // Slower machines may have finished it by now. What there still is has to keep to the rules.
      expect(now.longest).toBeLessThanOrEqual(352);
      for (const property of now.properties) expect(["opacity", "transform", "offset", "computedOffset", "easing", "composite"]).toContain(property);
      await expect.poll(async () => (await put(page))[0]).toMatchObject({ path: "/brain", copies: 1 });
      expect((await put(page))[0].count).toBeGreaterThan(2);
      await expect(page.locator(".page-leaving")).toHaveCount(0);

      // A press while it moves is taken: dispatched in the very frame the page is put up.
      await page.evaluate(() => {
        const from = location.pathname;
        const press = () => (location.pathname === from ? requestAnimationFrame(press) : document.querySelector<HTMLAnchorElement>('nav[aria-label="Main"] a[href="/"]')!.click());
        requestAnimationFrame(press);
      });
      await nav(page, "Grow").click();
      await page.waitForURL(/\/$/);
    });
  }

  test("a perfume's bottle glides from its shelf and its colours spread, and fade on the way back", async ({ page }) => {
    await start(page, "/brain/media?kind=perfume");
    // Every animation is written down as it starts, so a slow machine can't miss one.
    await page.evaluate(() => {
      const log: { on: string; properties: string[]; ms: number }[] = [];
      (window as unknown as { played: typeof log }).played = log;
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (frames, options) {
        log.push({ on: this.getAttribute("class") ?? "", properties: Object.keys((frames as Keyframe[])[0]), ms: Number((options as KeyframeAnimationOptions).duration) });
        return animate.call(this, frames, options);
      };
    });
    const played = (name: string) => page.evaluate((wanted) => (window as unknown as { played: { on: string; properties: string[]; ms: number }[] }).played.filter(({ on }) => on.split(" ").includes(wanted)).map(({ properties, ms }) => [...properties, ms]), name);
    await page.getByRole("link", { name: /^Souk/ }).click();
    await page.waitForURL(/\/brain\/perfumes\/\d+$/);
    await expect.poll(() => played("page-wash")).toEqual([["clipPath", 900]]);
    expect(await played("scent-bottle")).toEqual([["transform", 620]]);
    // Pressed while it may still be moving: a slow machine takes many seconds over it.
    await page.getByRole("link", { name: "Back to Perfumes" }).filter({ visible: true }).click();
    await page.waitForURL("**/brain/media?kind=perfume");
    await expect.poll(() => played("page-wash")).toEqual([["clipPath", 900], ["opacity", 350]]);
    await expect(page.locator(".page-wash")).toHaveCount(0, { timeout: 20_000 });

    // Calm: only a short fade.
    await page.evaluate(() => {
      document.documentElement.dataset.motion = "calm";
      (window as unknown as { played: unknown[] }).played.length = 0;
    });
    await page.getByRole("link", { name: /^Souk/ }).click();
    await page.waitForURL(/\/brain\/perfumes\/\d+$/);
    await expect.poll(async () => (await played("page-wash")).map(([property]) => property)).toEqual(["opacity"]);
    expect((await played("scent-bottle")).flat()).not.toContain("transform");
  });

  test("a film's poster glides out of its collection and back into it", async ({ page }) => {
    await start(page, "/brain/media");
    await page.getByRole("link", { name: /^Tidewatch \d of/ }).click();
    await page.waitForURL(/\/brain\/collections\/\d+$/);
    await settled(page);
    await page.evaluate(() => {
      const log: { on: string; to: string; ms: number }[] = [];
      (window as unknown as { played: typeof log }).played = log;
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (frames, options) {
        log.push({ on: this.getAttribute("data-poster") ?? this.className.toString().split(" ")[0], to: Object.keys((frames as Keyframe[])[0])[0], ms: Number((options as KeyframeAnimationOptions).duration) });
        return animate.call(this, frames, options);
      };
    });
    const played = (on: string) => page.evaluate((wanted) => (window as unknown as { played: { on: string; to: string; ms: number }[] }).played.filter((one) => one.on === wanted && one.to !== "opacity").map(({ to, ms }) => [to, ms]), on);
    // The one that's next, from the poster in the grid.
    await page.getByRole("list", { name: "The long night" }).getByRole("link", { name: /^Tidewatch: Undertow/ }).click();
    await page.waitForURL(/\/brain\/media\/\d+\?in=\d+$/);
    await expect.poll(() => played("page-wash")).toEqual([["clipPath", 900]]);
    expect(await played("big")).toEqual([["transform", 620]]);
    await page.getByRole("link", { name: "Back to Tidewatch" }).filter({ visible: true }).click();
    await page.waitForURL(/\/brain\/collections\/\d+$/);
    await expect.poll(async () => [...(await played("small")), ...(await played("big"))].length).toBe(2);
    await expect(page.locator(".page-wash")).toHaveCount(0, { timeout: 20_000 });
  });

  test("a poster glides out of a page Claude designed, which isn't loaded a second time", async ({ page }) => {
    let loads = 0;
    page.on("request", (request) => void (loads += Number(request.url().includes("/api/media-page/"))));
    await start(page, "/brain/media");
    await page.getByRole("link", { name: /^Redline \d of/ }).click();
    await page.waitForURL(/\/brain\/collections\/\d+$/);
    const design = page.frameLocator("iframe[data-design]");
    await expect(page.locator("iframe[data-design]")).toHaveCSS("opacity", "1");
    await settled(page);
    await page.evaluate(() => {
      const log: string[] = [];
      (window as unknown as { glides: string[] }).glides = log;
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (frames, options) {
        if (this.matches("[data-poster=big]")) log.push(String((frames as Keyframe[])[0].transform));
        return animate.call(this, frames, options);
      };
    });
    // The big one at the top, wherever it is on this screen.
    await design.locator("lo-next [data-act=open]").first().click();
    await page.waitForURL(/\/brain\/media\/\d+\?in=\d+$/);
    await expect.poll(() => page.evaluate(() => (window as unknown as { glides: string[] }).glides)).toEqual([expect.stringMatching(/^translate\(-?[\d.]+px, -?[\d.]+px\) scale\(\d/)]);
    await expect(page.locator(".page-leaving")).toHaveCount(0);
    expect(loads).toBe(1);
  });

  test("going back, Calm and Reduce Motion keep it quiet", async ({ page }) => {
    await start(page, "/track");
    await nav(page, "Brain").click();
    await page.waitForURL("**/brain");
    await settled(page);
    await watch(page);
    await page.goBack();
    await page.waitForURL("**/track");
    await expect.poll(() => put(page)).toEqual([{ path: "/track", count: 0, copies: 0 }]);

    await page.evaluate(() => (document.documentElement.dataset.motion = "calm"));
    await nav(page, "Brain").click();
    await page.waitForURL("**/brain");
    await expect.poll(async () => (await put(page))[1]?.copies).toBe(0);

    await start(page, "/track", "reduce");
    await watch(page);
    await nav(page, "Brain").click();
    await page.waitForURL("**/brain");
    await expect.poll(() => put(page)).toEqual([{ path: "/brain", count: 0, copies: 0 }]);
  });

  test("a pressed row grows into the page's panel, which has its glass back afterwards", async ({ page }) => {
    await start(page, "/grow");
    await page.evaluate(() => {
      const found: string[] = [];
      (window as unknown as { lent: string[] }).lent = found;
      new MutationObserver(() => document.querySelector(".glass-lent") && found.push(location.pathname)).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["class"] });
    });
    await page.locator('main a[href^="/grow/goals/"]').filter({ visible: true }).first().click();
    await page.waitForURL(/\/grow\/goals\/\d+$/);
    await expect.poll(() => page.evaluate(() => (window as unknown as { lent: string[] }).lent.length)).toBeGreaterThan(0);
    await expect(page.locator(".glass-lent")).toHaveCount(0);
    await expect(page.locator("main .rounded-hero")).toHaveCount(1);
  });

  test("the field has a new pattern on every page, with its threads on the dots, and not in Trading", async ({ page }) => {
    await start(page, "/track");
    const field = () =>
      page.evaluate(() => {
        const svg = [...document.querySelectorAll(".field-net")].find((one) => getComputedStyle(one).display !== "none")!;
        const dots = [...svg.querySelectorAll("circle[data-dot]")].map((dot) => [Number(dot.getAttribute("cx")), Number(dot.getAttribute("cy"))]);
        const ends = [...svg.querySelector("[data-threads=new]")!.getAttribute("d")!.matchAll(/M([\d.-]+) ([\d.-]+)Q\S+ \S+ ([\d.-]+) ([\d.-]+)/g)].flatMap(([, ax, ay, bx, by]) => [[Number(ax), Number(ay)], [Number(bx), Number(by)]]);
        return { dots, loose: ends.filter(([x, y]) => !dots.some(([dx, dy]) => Math.hypot(dx - x, dy - y) < 0.3)).length, threads: ends.length / 2, old: svg.querySelector("[data-threads=old]")!.getAttribute("d") ?? "" };
      });
    /** The next pattern, once the old one has gone. */
    const drawnAnew = async (before: Awaited<ReturnType<typeof field>>) => {
      await expect(async () => {
        const now = await field();
        expect(now.old).toBe("");
        expect(now.dots).not.toEqual(before.dots);
      }).toPass({ timeout: 10_000 });
      return field();
    };
    const first = await field();
    await nav(page, "Brain").click();
    await page.waitForURL("**/brain");
    const second = await drawnAnew(first);
    expect(second).toMatchObject({ loose: 0, old: "" });
    expect(second.threads).toBeGreaterThanOrEqual(second.dots.length - 1);

    // A filter or a sheet isn't another page.
    await page.evaluate(() => history.pushState(null, "", "?x=1"));
    await page.waitForTimeout(200);
    expect((await field()).dots).toEqual(second.dots);

    await nav(page, "Track").click();
    await page.waitForURL("**/track");
    const third = await drawnAnew(second);
    await page.locator('main a[href^="/track/trading"]').filter({ visible: true }).first().click();
    await page.waitForURL("**/track/trading**");
    await page.waitForTimeout(300);
    expect((await field()).dots).toEqual(third.dots);
  });

  test("the field never holds the page up", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Only Chromium can be slowed down.");
    await start(page, "/track");
    const client = await page.context().newCDPSession(page);
    await client.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    // The field's own work, frame by frame: drawing 13 to 17 dots and their threads.
    const slowest = await page.evaluate(async () => {
      const ask = window.requestAnimationFrame.bind(window);
      let most = 0;
      window.requestAnimationFrame = (step) =>
        ask((time) => {
          const from = performance.now();
          step(time);
          most = Math.max(most, performance.now() - from);
        });
      document.querySelector<HTMLAnchorElement>('nav[aria-label="Main"] a[href="/brain"]')!.click();
      await new Promise((done) => setTimeout(done, 2500));
      return most;
    });
    await client.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    expect(slowest).toBeLessThan(50);
  });
});
