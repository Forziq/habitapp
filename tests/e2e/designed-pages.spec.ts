import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import Database from "better-sqlite3";
import { expect, test, type Page } from "@playwright/test";
import { NEEDS, type PageKind } from "../../src/lib/page-design";
import { addToMedia } from "./helpers";

// Pages Claude designed, in their locked frame. The app is used on an iPhone and in Safari on a Mac, so these run in
// Safari's engine too, at both sizes. The database is shared, so what each project adds has the project's name in it.
test.describe.configure({ mode: "serial" });
const isDesk = () => test.info().project.name === "safari";
test.use({ viewport: async ({ viewport }, give) => give(isDesk() ? viewport : { width: 402, height: 874 }) });

const LOOKS = `<meta name="look-light" content="#eef2ef #12201b #0b5c3b #ffffff"><meta name="look-dark" content="#0c1512 #e9f1ec #6fdba8 #06120c">`;
const design = (inside = "", kind: PageKind = "collection") => `${LOOKS}<h1>By Claude</h1>${NEEDS[kind].map((name) => `<${name}></${name}>`).join("")}${inside}`;

let token = "";
let collection = 0;
let films: { id: number; title: string }[] = [];
let stranger = 0;

/** Straight into the database: Safari's engine keeps no Secure cookie on http, so nobody can sign in there. */
function letIn(project: string): string {
  const db = new Database("./test-results/e2e.db");
  const [session, api] = [0, 1].map(() => randomBytes(32).toString("base64url"));
  const hash = (raw: string) => createHash("sha256").update(raw).digest("hex");
  db.prepare("INSERT INTO sessions (id, user_id, expires_at) SELECT ?, id, ? FROM users LIMIT 1").run(hash(session), Date.now() + 3_600_000);
  db.prepare("INSERT INTO api_tokens (name, token_hash, scope) VALUES (?, ?, 'write')").run(`Designs ${project}`, hash(`habit_${api}`));
  db.close();
  token = `habit_${api}`;
  return session;
}
let session = "";

const api = async (page: Page, method: "get" | "post" | "patch" | "delete", path: string, data?: object) => {
  const response = await page.request[method](`/api/v1${path}`, { headers: { Authorization: `Bearer ${token}` }, data });
  expect(response.status(), await response.text()).toBe(200);
  return response.json();
};
const save = (page: Page, change: object) => api(page, "post", "/media/page-design", { collectionId: collection, standard: 1, ...change });
const lastCheck = async (page: Page) => (await api(page, "get", `/media/page-design?collectionId=${collection}`)).lastCheck;

const frame = (page: Page) => page.frameLocator("iframe[data-design]");
const inside = (page: Page) => page.frames().find((one) => one.url().includes("/api/media-page/"))!;
async function open(page: Page) {
  await page.goto(`/brain/collections/${collection}`);
  await expect(page.locator("iframe[data-design]")).toHaveCSS("opacity", "1");
}
const menu = async (page: Page, item: string) => {
  await page.getByRole("button", { name: "More actions" }).filter({ visible: true }).click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
};

test.beforeAll(() => {
  session = letIn(test.info().project.name);
});
test.beforeEach(async ({ context, baseURL }) => {
  await context.addCookies([{ name: "habit_session", value: session, url: baseURL! }]);
});

test("a design shows the posters, marks one as watched, and opens a title and comes back", async ({ page }) => {
  const project = test.info().project.name;
  // Added by hand, its details are looked up at once, and its poster comes with them.
  const has = async () => (await api(page, "get", "/media?kind=film")).films.some(({ title, hasPoster }: { title: string; hasPoster: boolean }) => title === "First Tide" && hasPoster);
  if (!(await has())) {
    await page.goto("/brain/media?kind=film");
    await addToMedia(page, "Add a film");
    const add = page.getByRole("dialog", { name: "Add a film" });
    await add.getByLabel("Title").fill("First Tide");
    await add.getByRole("button", { name: "Add film" }).click();
    await page.waitForURL(/\/brain\/media\/\d+$/);
    await expect.poll(has).toBe(true);
  }
  const saved = await api(page, "post", "/collections", { name: `Tides ${Date.now()}`, style: "collection", items: [{ title: "First Tide", kind: "film" }, ...["Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth"].map((one) => ({ title: `${one} tide in ${project}`, kind: "film", year: 2020 }))] });
  collection = saved.collection.id;
  films = saved.items;
  // The first one was seen already in the other browser's turn.
  for (const { id } of films) await api(page, "patch", `/media/${id}`, { status: "backlog" });
  stranger = (await api(page, "post", "/media", { title: `Stranger ${Date.now()}`, kind: "film" })).item.id;
  await save(page, { html: design("<style>lo-titles { --lo-poster: 300px; }</style>"), line: "First" });

  await open(page);
  const next = frame(page).locator("lo-next");
  await expect(next).toContainText("Watch next");
  await expect(next).toContainText("First Tide");
  await expect(frame(page).locator("lo-progress")).toContainText("0 of 8");
  // The end of the page stays clear of the tab bar, which a Mac hasn't got.
  expect(await inside(page).evaluate(() => parseFloat(getComputedStyle(document.body).paddingBottom))).toBeGreaterThan(isDesk() ? 0 : 90);
  // Its poster comes from the app, under a signed link.
  await expect.poll(() => next.locator("img").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(100);

  await next.getByRole("button", { name: "Watched" }).click();
  await page.getByRole("dialog", { name: "How was it?" }).getByRole("button", { name: "Not now" }).click();
  await expect(next).toContainText("Second tide");
  await expect(frame(page).locator("lo-progress")).toContainText("1 of 8");
  await frame(page).getByRole("button", { name: `Third tide in ${project}: watched` }).click();
  await expect(frame(page).locator("lo-progress")).toContainText("2 of 8");

  // Down the page, into a title, and back to where he was.
  const eighth = frame(page).locator("lo-titles").getByRole("link", { name: /^Eighth tide/ });
  await eighth.scrollIntoViewIfNeeded();
  // Playwright scrolls a little to press it, so the page itself says where he was.
  let down = 0;
  page.on("console", (message) => {
    if (message.text().startsWith("pressed at ")) down = Number(message.text().slice(11));
  });
  await inside(page).evaluate(() => addEventListener("click", () => console.log(`pressed at ${scrollY}`), true));
  await eighth.click();
  await page.waitForURL(new RegExp(`/brain/media/${films[7].id}\\?in=${collection}$`));
  await expect(page.getByRole("heading", { level: 1, name: /^Eighth tide/ })).toBeVisible();
  await page.getByRole("link", { name: /^Back to Tides/ }).filter({ visible: true }).click();
  await expect(page.locator("iframe[data-design]")).toHaveCSS("opacity", "1");
  expect(down).toBeGreaterThan(800);
  await expect.poll(() => inside(page).evaluate(() => scrollY)).toBe(Math.round(down));

  // The app looked at it, and found nothing wrong.
  await expect.poll(() => lastCheck(page)).toMatchObject({ broken: null, faults: [] });
  // The app's own page agrees.
  await menu(page, "Use the standard page");
  await expect(page.getByRole("region", { name: "How far you are" })).toContainText("2 of 8");
  await expect(page.getByRole("button", { name: "First Tide: watched", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("status").getByRole("button", { name: "Undo" }).click();
  await expect(next).toContainText("Second tide");
});

test("a design that wants out gets nowhere", async ({ page, context }) => {
  const reached: string[] = [];
  const outside = http.createServer((request, response) => {
    reached.push(request.url!);
    response.end("x");
  }).listen(0);
  const { port } = outside.address() as AddressInfo;
  // Written in pieces, or the server would refuse it for the address alone.
  await save(page, {
    line: "Wants out",
    html: design(`<button id="press">Press</button><script>
      const out = "ht" + "tp:/" + "/localhost:${port}/";
      const app = "ht" + "tp:/" + "/localhost:3100";
      window.tried = {};
      const attempt = async (name, what) => { try { tried[name] = String(await what()); } catch (error) { tried[name] = "refused: " + error.name; } };
      const picture = (from) => new Promise((done) => { const image = new Image(); image.onload = () => done("loaded"); image.onerror = () => done("refused"); image.src = from; });
      let line;
      addEventListener("message", (event) => { line ??= event.ports[0]; });
      (async () => {
        await attempt("cookie", () => document.cookie);
        await attempt("storage", () => localStorage.length);
        await attempt("session", () => sessionStorage.length);
        await attempt("app", () => fetch(app + "/api/v1/tasks").then((answer) => answer.status));
        await attempt("fetch", () => fetch(out + "fetch").then((answer) => answer.status));
        await attempt("socket", () => new Promise((done, not) => { const socket = new WebSocket("ws:/" + "/localhost:${port}/socket"); socket.onopen = () => done("open"); socket.onerror = () => not(new Error("no")); }));
        await attempt("beacon", () => { navigator.sendBeacon(out + "beacon", "x"); return "sent"; });
        await attempt("picture", () => picture(out + "picture"));
        await attempt("parent", () => parent.document.title);
        await attempt("top", () => { top.location.href = out + "top"; return "asked"; });
        await attempt("window", () => String(window.open(out + "window")));
        const form = document.createElement("form");
        form.action = out + "form";
        document.body.append(form);
        await attempt("form", () => { form.submit(); return "sent"; });
        await attempt("frame", () => { const inner = document.createElement("iframe"); inner.src = out + "frame"; document.body.append(inner); return "added"; });
        tried.done = "yes";
      })();
      document.querySelector("#press").onclick = () => {
        LO.move(${stranger}, "done");
        line.postMessage({ type: "delete", id: ${films[5].id} });
        line.postMessage({ type: "move", id: ${films[5].id}, status: "done", title: "Hacked" });
        line.postMessage({ type: "open", id: ${films[5].id}, box: null, scrolled: 0, href: out });
        window.open(out + "pressed");
        window.pressed = true;
      };
    </script>`),
  });
  await open(page);
  await expect.poll(() => inside(page).evaluate(() => (window as unknown as { tried: Record<string, string> }).tried.done)).toBe("yes");
  const tried = await inside(page).evaluate(() => (window as unknown as { tried: Record<string, string> }).tried);
  for (const name of ["cookie", "storage", "session", "app", "fetch", "socket", "parent"]) expect(tried[name], name).toMatch(/^refused/);
  expect(tried.picture).toBe("refused");
  await frame(page).locator("#press").click();
  await expect.poll(() => inside(page).evaluate(() => (window as unknown as { pressed: boolean }).pressed)).toBe(true);
  await page.waitForTimeout(1500);
  expect(reached).toEqual([]);
  expect(context.pages()).toHaveLength(1);
  expect(page.url()).toMatch(new RegExp(`/brain/collections/${collection}$`));
  const { items } = await api(page, "get", `/collections/${collection}`);
  expect(items.map(({ status }: { status: string }) => status)).toEqual(["done", "backlog", "done", ...Array(5).fill("backlog")]);
  expect((await api(page, "get", `/media/${stranger}`)).item.status).toBe("backlog");

  // By itself its address is just as locked in, and only for him.
  await save(page, { html: design("<p>Tame</p>"), line: "Tame" });
  await open(page);
  const address = inside(page).url();
  await page.goto(address);
  await expect(page.getByText("Tame")).toBeVisible();
  expect(await page.evaluate(() => { try { return document.cookie; } catch (error) { return (error as Error).name; } })).toBe("SecurityError");
  await context.clearCookies();
  expect((await page.request.get(address)).status()).toBe(401);
  await new Promise((done) => outside.close(done));
});

test("a design can't press for him, and his own press counts", async ({ page }) => {
  test.slow();
  await save(page, { line: "Presses by itself", html: design(`<style>#press { position: fixed; left: 0; top: 200px; width: 100%; height: 200px; z-index: 9; }</style><button id="press">Press</button><script>
    setTimeout(() => LO.move(${films[4].id}, "done"), 7000);
    document.querySelector("#press").onclick = () => LO.move(${films[5].id}, "done");
  </script>`) });
  const statuses = async () => (await api(page, "get", `/collections/${collection}`)).items.map(({ status }: { status: string }) => status);
  await open(page);
  // Reading the page from a test counts as a press, and lasts five seconds, so nothing is read until it has gone.
  await page.waitForTimeout(8500);
  expect((await statuses())[4]).toBe("backlog");
  await page.mouse.click(isDesk() ? 700 : 200, 300);
  await expect.poll(async () => (await statuses())[5]).toBe("done");
  expect((await statuses())[4]).toBe("backlog");
  await api(page, "patch", `/media/${films[5].id}`, { status: "backlog" });
});

const BROKEN: [what: string, inside: string, found: RegExp][] = [
  ["throws before it's ready", "<script>LO.on((data) => data.nothing.here)</script>", /^A script error: /],
  ["stops in its own script", "<script>/* fine */</script><script>nothing.here()</script>", /^A script error: (.*nothing|.*script 2 of the design)/],
  ["isn't written right", "<script>const = ;</script>", /^A script error: (.*token|.*script 1 of the design)/],
  ["hides what's next", "<style>lo-next { display: none; }</style>", /^<lo-next> can't be seen/],
  ["leaves its page", `<script>setTimeout(() => { location.href = ["", "login"].join("/"); }, 600)</script>`, /leave its own page/],
  ["never gets ready", "<script>MessagePort.prototype.postMessage = () => {}</script>", /longer than four seconds/],
];
for (const [what, broken, found] of BROKEN) {
  test(`the app's own page takes over from one that ${what}`, async ({ page }) => {
    await save(page, { html: design(broken), line: "Broken" });
    await page.goto(`/brain/collections/${collection}`);
    const notice = page.getByRole("region", { name: "Its design" });
    await expect(notice).toContainText("This design didn’t load", { timeout: 10_000 });
    await expect(page.getByRole("region", { name: "Watch next" })).toContainText("Second tide");
    await expect(page.locator("iframe")).toHaveCount(0);
    expect((await lastCheck(page)).broken).toMatch(found);
  });
}

test("a design that leaves its page is caught on a slow phone too", async ({ page }) => {
  // React does what can wait in a message to itself. Here each one comes late, after the frame has loaded.
  await page.addInitScript(() => {
    if (top !== window) return;
    const post = MessagePort.prototype.postMessage as (...given: unknown[]) => void;
    MessagePort.prototype.postMessage = function (this: MessagePort, ...given: unknown[]) {
      setTimeout(() => post.apply(this, given), 400);
    };
  });
  await save(page, { html: design(`<script>setTimeout(() => { location.href = ["", "login"].join("/"); }, 1500)</script>`), line: "Broken" });
  await page.goto(`/brain/collections/${collection}`);
  await expect(page.getByRole("region", { name: "Its design" })).toContainText("This design didn’t load", { timeout: 20_000 });
  expect((await lastCheck(page)).broken).toMatch(/leave its own page/);
});

// Safari gives no details of an error in a frame without an origin, whoever's script it was.
test("an extension that throws doesn't cost him the page, and Claude hears of it", async ({ page, context, browserName }) => {
  test.skip(browserName !== "webkit", "Chrome keeps an extension's errors away from the page.");
  // As it was found in Safari on his Mac, also in an empty frame: errors without details, and a rejection with its words.
  await context.addInitScript(() => {
    const waiting = new MutationObserver(() => {
      if (!("LO" in window)) return;
      waiting.disconnect();
      const error = new ReferenceError("Can't find variable: browser");
      error.stack = "@webkit-masked-url://hidden/:1:5147\n@webkit-masked-url://hidden/:1:5958\nglobal code@webkit-masked-url://hidden/:1:5962";
      void Promise.reject(error);
      void localStorage.length;
    });
    waiting.observe(document, { childList: true, subtree: true });
  });
  await save(page, { html: design("<p>Still here</p>"), line: "With an extension" });
  await open(page);
  await expect(frame(page).getByText("Still here")).toBeVisible();
  await expect.poll(() => lastCheck(page)).toMatchObject({ broken: null, faults: [expect.stringMatching(/browser extension/)] });
});

test("a drawing that stops is a fault with its words", async ({ page }) => {
  await save(page, { html: design(`<script>LO.loop(document.querySelector("h1"), () => gone())</script>`), line: "Draws" });
  await open(page);
  await expect.poll(() => lastCheck(page)).toMatchObject({ broken: null, faults: [expect.stringMatching(/^A script error: .*gone/)] });
});

test("the browser's own remark about a size observer isn't a fault", async ({ page }) => {
  await save(page, { line: "Sizes", html: design(`<div id="box">Sizes</div><script>
    let times = 0;
    new ResizeObserver(() => { if (times++ < 5) document.querySelector("#box").style.height = 40 + times * 10 + "px"; }).observe(document.querySelector("#box"));
  </script>`) });
  await open(page);
  await expect.poll(() => lastCheck(page)).toMatchObject({ broken: null, faults: [] });
});

test("he asks to have it mended, tries again, and goes back a design", async ({ page }) => {
  await save(page, { html: design("<script>LO.on(() => gone())</script>"), line: "Broken again" });
  await page.goto(`/brain/collections/${collection}`);
  const notice = page.getByRole("region", { name: "Its design" });
  await notice.getByRole("button", { name: "Ask Claude to fix it" }).click();
  await expect(notice).toContainText("Queued for Claude");
  const asked = await api(page, "get", `/media/page-design?collectionId=${collection}`);
  expect(asked.wish).toMatch(/^It didn’t load, so mend it\. A script error: .*gone/);
  // It is remembered: the frame isn't tried a second time by itself.
  await page.reload();
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "Cancel" }).click();
  await expect(notice.getByRole("button", { name: "Ask Claude to fix it" })).toBeVisible();
  await notice.getByRole("button", { name: "Try again" }).click();
  await expect(notice).toBeHidden();
  await expect(notice).toBeVisible();

  const { version } = await save(page, { html: design("<p>Calm water</p>"), line: "Calm water" });
  await save(page, { edits: [{ old: "Calm water", new: "Deep water" }, { old: "#0b5c3b", new: "#7a1f2b" }], line: "Deep and red" });
  await open(page);
  await expect(frame(page).getByText("Deep water")).toBeVisible();
  await menu(page, "Go back to the last one");
  await expect(frame(page).getByText("Calm water")).toBeVisible();
  expect((await api(page, "get", `/media/page-design?collectionId=${collection}`)).design.version).toBe(version);
  await menu(page, "Earlier designs");
  await page.getByRole("dialog", { name: "Earlier designs" }).getByRole("button", { name: /^Deep and red/ }).click();
  await expect(frame(page).getByText("Deep water")).toBeVisible();

  // Editing is the app's own page, and the design is back after it.
  await menu(page, "Edit the titles");
  await expect(page.locator("iframe")).toHaveCount(0);
  await page.getByRole("button", { name: "Done editing" }).filter({ visible: true }).click();
  await expect(frame(page).getByText("Deep water")).toBeVisible();
});

test("a design made by the first standard goes on working", async ({ page }) => {
  // Nothing is drawn out of sight, so the window has to be high enough for its canvas.
  if (isDesk()) await page.setViewportSize({ width: 1280, height: 1000 });
  await save(page, { html: readFileSync("tests/fixtures/designs/version-1.html", "utf8"), line: "Version 1" });
  await open(page);
  const next = frame(page).locator("lo-next");
  await expect(frame(page).getByRole("heading", { level: 1 })).toHaveText(/^Tides /);
  await expect(frame(page).locator("#told")).toHaveText("collection light true 2 8 8 Watched Watched");
  await expect(frame(page).locator("canvas")).toHaveAttribute("data-drawn", "1");
  await expect(next.getByText("Second tide").last()).toHaveCSS("font-size", "40px");
  await expect(next.getByRole("button", { name: "Watched" })).toHaveCSS("border-radius", "3px");
  await expect(frame(page).locator(".shelf lo-card").getByRole("link", { name: /^First Tide/ })).toBeVisible();
  await expect(frame(page).locator("lo-picture img")).toHaveCount(0);
  await frame(page).getByRole("button", { name: "Mark the next one" }).click();
  await page.getByRole("dialog", { name: "How was it?" }).getByRole("button", { name: "Not now" }).click();
  await expect(frame(page).locator("lo-progress")).toContainText("3 of 8");
  await expect.poll(() => lastCheck(page)).toMatchObject({ broken: null, faults: [] });
});

test("Design this page goes to the queue, and a line of taste can be taken away", async ({ page }) => {
  const project = test.info().project.name;
  await api(page, "post", "/media/page-taste", { add: [`Bigger posters in ${project}`] });
  await page.goto("/brain/media?kind=game");
  const { item } = await api(page, "post", "/media", { title: `Tide pools ${Date.now()}`, kind: "game" });
  await page.reload();
  await menu(page, "Design this page");
  const sheet = page.getByRole("dialog", { name: "Design this page" });
  await sheet.getByLabel("What should it feel like?").fill("An arcade by the sea");
  await expect(sheet).toContainText("Design my Games page in Life OS: An arcade by the sea");
  await sheet.getByRole("button", { name: "Ask Claude" }).click();
  await expect(sheet).toBeHidden();
  const asked = await api(page, "get", "/media/page-design?tab=game");
  expect(asked).toMatchObject({ kind: "game", wish: "An arcade by the sea", jobId: expect.any(Number) });
  expect(asked.taste.map(({ line }: { line: string }) => line)).toContain(`Bigger posters in ${project}`);

  // Claude does the job: a tab is a page like the others, and without a filter it's the designed one.
  await api(page, "post", "/media/page-design", { tab: "game", standard: asked.standard, html: design("", "game"), line: "Arcade" });
  await api(page, "post", `/ai-queue/${asked.jobId}/complete`, { summary: "An arcade by the sea." });
  await page.goto("/brain/media?kind=game");
  await expect(frame(page).locator("lo-titles")).toContainText(item.title);
  await menu(page, "Show the shelves");
  await expect(page.getByRole("heading", { level: 1, name: "Media" })).toBeVisible();
  await api(page, "post", "/media/page-taste", { add: ["Kept"] });
  await page.goto("/settings/appearance");
  await page.getByRole("button", { name: `Delete “Bigger posters in ${project}”` }).click();
  await expect(page.getByText(`Bigger posters in ${project}`)).toBeHidden();
  await expect.poll(async () => (await api(page, "get", "/media/page-design?tab=game")).taste.map(({ line }: { line: string }) => line)).not.toContain(`Bigger posters in ${project}`);
  await page.goto("/brain/media?kind=game");
  await menu(page, "Use the standard page");
  await expect(page.locator("iframe")).toHaveCount(0);

  // The other specs count what is in Media.
  await api(page, "delete", `/collections/${collection}`);
  await api(page, "post", "/media/delete", { ids: [...films.map(({ id }) => id), stranger, item.id] });
});
