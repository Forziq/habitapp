import { expect, test, type Page } from "@playwright/test";
import { MOVES, SHAPES } from "../../src/lib/scene";
import { addToMedia, createToken } from "./helpers";

// What hangs round a poster moves, so these run with motion on.
test.use({ contextOptions: { reducedMotion: "no-preference" }, viewport: { width: 390, height: 844 } });
test.describe.configure({ mode: "serial" });

let token = "";
let film = "";
const FACE = { x: 0.3, y: 0.05, w: 0.4, h: 0.3 };
const OWN_SHAPE = [[0, 0.5], [0.5, 0], [1, 0.5], [0.5, 1]];

test.beforeEach(async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
});

async function hang(page: Page, detail: object | null) {
  const scene = detail && { light: "top-left", clear: [FACE], haze: [{ tone: "light", strength: 0.2, x: 0.8, y: 0.1, w: 0.5, h: 0.3 }], details: [{ what: "a test", shape: "flake", colours: ["#000000", "#ffffff"], amount: 1, size: 1, move: "sway", ...detail }] };
  const response = await page.request.put(`/api/v1${film.replace("/brain", "")}/scene`, { headers: { Authorization: `Bearer ${token}` }, data: { scene } });
  expect(response.status(), await response.text()).toBe(200);
}
async function open(page: Page) {
  await page.goto(film);
  await expect(page.locator(".scene-front")).toHaveAttribute("data-drawn", "");
}

/** At twelve moments of their loops: over which small words, buttons or faces a piece in front has as much as a pixel. */
const overlaps = (page: Page) =>
  page.evaluate((face) => {
    const front = document.querySelector<HTMLElement>(".scene-front")!;
    const base = front.getBoundingClientRect();
    const canvases = [...front.querySelectorAll("canvas")];
    const poster = document.querySelector("main [data-poster=big]")!.getBoundingClientRect();
    const kept: [string, DOMRect][] = [["the face", new DOMRect(poster.x + poster.width * face.x, poster.y + poster.height * face.y, poster.width * face.w, poster.height * face.h)]];
    for (const one of document.querySelectorAll("main a, main button, main label")) kept.push([one.ariaLabel ?? one.textContent!, one.getBoundingClientRect()]);
    const texts = document.createTreeWalker(document.querySelector("main")!, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const node = texts.currentNode;
      if (!node.textContent!.trim() || node.parentElement!.closest("h1, style, script, dialog, [aria-hidden=true]")) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const box of range.getClientRects()) kept.push([node.textContent!, box]);
    }
    const board = document.createElement("canvas");
    [board.width, board.height] = [base.width, base.height];
    const pen = board.getContext("2d", { willReadFrequently: true })!;
    const solid = (x: number, y: number, width: number, height: number) => pen.getImageData(x, y, width, height).data.filter((value, i) => i % 4 === 3 && value > 10).length;
    const hit = new Set<string>();
    let drawn = 0;
    for (let moment = 0; moment < 12; moment++) {
      pen.setTransform(1, 0, 0, 1, 0, 0);
      pen.clearRect(0, 0, board.width, board.height);
      for (const canvas of canvases) {
        for (const one of canvas.getAnimations()) {
          one.pause();
          one.currentTime = (Number(one.effect!.getComputedTiming().duration) * moment) / 12;
        }
        const style = getComputedStyle(canvas);
        const [left, top, width, height] = [style.left, style.top, style.width, style.height].map(parseFloat);
        const { a, b, c, d, e, f } = new DOMMatrix(style.transform === "none" ? undefined : style.transform);
        pen.setTransform(1, 0, 0, 1, left + width / 2, top + height / 2);
        pen.transform(a, b, c, d, e, f);
        pen.drawImage(canvas, -width / 2, -height / 2, width, height);
      }
      drawn = Math.max(drawn, solid(0, 0, board.width, board.height));
      // What a screen reader alone sees is a pixel large.
      for (const [name, box] of kept) if (box.width > 2 && box.height > 2 && solid(box.x - base.x, box.y - base.y, box.width, box.height) > 0) hit.add(name);
    }
    return { hit: [...hit], drawn };
  }, FACE);

const moving = (page: Page) =>
  page.evaluate(() => document.getAnimations().filter((one) => (one.effect as KeyframeEffect).target instanceof HTMLCanvasElement && one.effect!.getComputedTiming().iterations === Infinity).length);

test("a film gets its poster, and Claude a way to draw round it", async ({ page }) => {
  token = await createToken(page, "Draws", "Read and write");
  await page.goto("/brain/media?kind=film");
  await addToMedia(page, "Add a film");
  const add = page.getByRole("dialog", { name: "Add a film" });
  await add.getByLabel("Find it").fill("arrival");
  await add.getByRole("button", { name: /^Arrival 2016/ }).click();
  await expect(add.getByLabel("Title")).toHaveValue("Arrival");
  await add.getByRole("button", { name: "Add film" }).click();
  await page.waitForURL(/\/brain\/media\/\d+$/);
  film = new URL(page.url()).pathname;
  // One colour from top to bottom, and a dark page or a pale one whatever the app is in.
  await expect(page.locator("[data-ground]")).toBeAttached();
  await expect(page.locator(".scene-front")).toHaveCount(0);
});

for (const width of [360, 1280]) {
  test(`at ${width} px nothing in front ever covers small words, buttons or a face`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 844 });
    for (const [i, shape] of [...SHAPES, OWN_SHAPE].entries()) {
      const move = MOVES[i % MOVES.length];
      await hang(page, { shape, move, lean: -54, spread: 26 });
      await open(page);
      const { hit, drawn } = await overlaps(page);
      expect(hit, `${shape} ${move}`).toEqual([]);
      expect(drawn, `${shape} ${move}`).toBeGreaterThan(100);
      expect(await moving(page)).toBeLessThanOrEqual(width < 1024 ? 50 : 75);
    }
  });
}

test("when stars appear the pieces in their way go, and the others stay", async ({ page }) => {
  await hang(page, { shape: "flake" });
  await open(page);
  const before = await overlaps(page);
  await page.getByText("Watched", { exact: true }).click();
  await page.getByRole("dialog", { name: "How was it?" }).getByRole("button", { name: "Not now" }).click();
  await expect(page.getByRole("region", { name: "Arrival" }).getByRole("button", { name: "3 of 5" })).toBeVisible();
  await expect.poll(async () => (await overlaps(page)).hit).toEqual([]);
  expect((await overlaps(page)).drawn).toBeGreaterThan(before.drawn / 3);
});

test("rain falls and embers rise behind the poster, and with Reduce Motion everything hangs still", async ({ page }) => {
  const goes = () => page.locator(".scene-field canvas").first().evaluate((canvas) => {
    const [animation] = canvas.getAnimations();
    const [, end] = (animation.effect as KeyframeEffect).getKeyframes();
    return new DOMMatrix(String(end.transform)).f;
  });
  await hang(page, { shape: "drop", move: "fall", lean: 100, spread: 4 });
  await open(page);
  expect(await goes()).toBeGreaterThan(500);
  await hang(page, { shape: "ember", move: "rise" });
  await open(page);
  expect(await goes()).toBeLessThan(-500);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(() => moving(page)).toBe(0);
  await expect(page.locator(".scene-front")).toHaveAttribute("data-drawn", "");
  // Without a scene the colours stay.
  await hang(page, null);
  await page.goto(film);
  await expect(page.locator(".scene-front")).toHaveCount(0);
  await expect(page.locator("[data-ground]")).toBeAttached();
});

test("he asks for a background, sends it back with a line, and keeps the next one", async ({ page }) => {
  const id = Number(film.split("/").at(-1));
  const api = async (method: "get" | "post", path: string, data?: object) => {
    const response = await page.request[method](`/api/v1${path}`, { headers: { Authorization: `Bearer ${token}` }, data });
    expect(response.status(), await response.text()).toBe(200);
    return response.json();
  };
  /** What Claude does with the job: the same for every title that is in it. */
  const draw = async (what: string) => {
    const { groups } = await api("get", "/ai-queue");
    const { jobs } = groups.find(({ type }: { type: string }) => type === "draw_scenes");
    const { scenes } = await api("get", `/ai-queue/${jobs[0].id}`);
    await api("post", `/ai-queue/${jobs[0].id}/complete`, { result: { scenes: scenes.titles.map((title: { id: number }) => ({ id: title.id, scene: { light: "top", details: [{ what, shape: "snow", colours: ["#000000", "#ffffff"], amount: 0.5, size: 0.5, move: "fall" }] } })) } });
    return scenes.titles.find((title: { id: number }) => title.id === id);
  };
  const menu = () => page.getByRole("button", { name: "More actions" }).filter({ visible: true }).click();

  await page.goto(film);
  await menu();
  await page.getByRole("menuitem", { name: "Draw its background" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Queued for Claude" })).toBeVisible();
  await menu();
  await expect(page.getByRole("menuitem", { name: /background/ })).toHaveCount(0);

  await draw("snow");
  await page.goto("/brain/media");
  await page.getByRole("link", { name: /new backgrounds?/ }).click();
  await page.waitForURL("/brain/media/backgrounds");
  const card = page.getByRole("group", { name: "Arrival", exact: true });
  await expect(card.getByText("Snow", { exact: true })).toBeVisible();
  await expect(card.locator(".scene-front")).toHaveAttribute("data-drawn", "");
  // All six are on the screen together, so each may move only a little.
  expect(await card.locator("canvas").evaluateAll((all) => all.filter((one) => one.getAnimations().length > 0).length)).toBeLessThanOrEqual(14);
  await card.getByRole("button", { name: "Try again" }).click();
  const sheet = page.getByRole("dialog", { name: "Try again" });
  await sheet.getByLabel("What should change?").fill("Rain, not snow");
  await sheet.getByRole("button", { name: "Try again" }).click();
  await expect(card).toHaveCount(0);
  // The others, if there are any, need an answer before the next ones come.
  const keep = page.getByRole("button", { name: "Keep" });
  while ((await keep.count()) > 0) {
    const left = await keep.count();
    await keep.first().click();
    await expect(keep).toHaveCount(left - 1);
  }
  await expect(page.getByText("All looked at")).toBeVisible();

  expect(await draw("rain")).toMatchObject({ note: "Rain, not snow", scene: { details: [{ what: "snow" }] } });
  await page.goto(film);
  await menu();
  await page.getByRole("menuitem", { name: "Its background" }).click();
  await page.getByRole("dialog", { name: "Its background" }).getByRole("button", { name: "Just the gradient" }).click();
  await expect(page.locator(".scene-front")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".scene-front")).toHaveAttribute("data-drawn", "");
  await page.goto("/brain/media/backgrounds");
  await card.getByRole("button", { name: "Keep" }).click();
  await expect(card).toHaveCount(0);
  await page.goto(film);
  await menu();
  await page.getByRole("menuitem", { name: "Its background" }).click();
  await expect(page.getByRole("dialog", { name: "Its background" }).getByRole("button", { name: "Keep" })).toHaveCount(0);
});

test.afterAll(async ({ request }) => {
  // The other specs add the same film.
  await request.post("/api/v1/media/delete", { headers: { Authorization: `Bearer ${token}` }, data: { ids: [Number(film.split("/").at(-1))] } });
});
