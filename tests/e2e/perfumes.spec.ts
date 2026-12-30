import { expect, test, type Page } from "@playwright/test";
import { createToken, revokeInUi } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
});

const CABINET = "/brain/media?kind=perfume";
const LOOK = { glass: ["#cfe3f2", "#a9cbe6"], see: 0.85, liquid: "#7fb2dc", cap: ["#8d99a8", "#eef3f8"], label: null };

/** Finds one by typing, puts it on a shelf and waits for its page. */
async function add(page: Page, query: string, result: RegExp | null, shelf: string) {
  await page.goto(CABINET);
  await page.getByRole("button", { name: "Add a perfume" }).filter({ visible: true }).first().click();
  const sheet = page.getByRole("dialog", { name: "Add a perfume" });
  await sheet.getByLabel("Name, house or both").fill(query);
  await sheet.getByRole("group", { name: "Where it goes" }).getByText(shelf, { exact: true }).click();
  await (result ? sheet.getByRole("list", { name: "Found" }).getByRole("button", { name: result }) : sheet.getByRole("button", { name: "Add it for Claude" })).click();
  await page.waitForURL(/\/brain\/perfumes\/\d+$/);
  await page.getByRole("heading", { level: 1 }).waitFor();
}
const back = (page: Page) => page.getByRole("link", { name: "Back to Perfumes" }).filter({ visible: true }).click();
const accent = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--accent-light").trim());

test("one that is found comes with its details, and Essence Vault's two versions beside it", async ({ page }) => {
  await page.goto(CABINET);
  const own = await accent(page);
  await add(page, "dior sauvage edp", /^Sauvage Dior · Eau de parfum/, "Own it");
  await expect(page.getByRole("heading", { level: 1, name: "Sauvage" })).toBeVisible();
  const hero = page.getByRole("region", { name: "Sauvage", exact: true });
  await expect(hero).toContainText("Eau de parfum · 2018");
  await expect(hero.getByRole("button", { name: "Lavender, no opinion" })).toBeVisible();
  // The page takes its perfume's colours.
  expect(await accent(page)).not.toBe(own);

  const versions = page.getByRole("region", { name: "Essence Vault versions" });
  await expect(versions.getByRole("group").getByRole("button")).toHaveText([/^197INTENSEIntense/, /^197Usual/]);
  await expect(versions.getByRole("button", { name: /Intense/ }).first()).toHaveAttribute("aria-pressed", "true");
  await versions.getByRole("button", { name: "Put Sauvage Intense, No. 197 on To try" }).click();
  await expect(versions).toContainText("In both");
  await versions.getByRole("link", { name: "Open Sauvage Intense, No. 197" }).click();
  await page.waitForURL(/\/brain\/perfumes\/\d+$/);
  await expect(page.getByRole("heading", { level: 1, name: "Sauvage Intense, No. 197" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Its other versions" })).toContainText("Original");

  // Larp mode: it passes for the original, in the cabinet and on its page, and is itself again afterwards.
  const address = page.url();
  await page.goto(CABINET);
  const square = page.getByRole("button", { name: "Larp mode" }).filter({ visible: true });
  await square.click();
  await expect(square).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("region", { name: "Your perfumes" })).not.toContainText("Essence Vault");
  await expect(page.getByRole("region", { name: "To try" }).getByRole("link", { name: /^Sauvage/ })).toContainText("Dior");
  await page.goto(address);
  await expect(page.getByRole("heading", { level: 1, name: "Sauvage", exact: true })).toBeVisible();
  await expect(page.locator("main")).not.toContainText(/Essence Vault|No\. 197|INTENSE/);
  await page.goto(CABINET);
  await square.click();
  // The square answers at once; the names come back once it's saved.
  await expect(page.getByRole("region", { name: "Your perfumes" })).toContainText("Essence Vault");
  await page.goto(address);
  await expect(page.getByRole("heading", { level: 1, name: "Sauvage Intense, No. 197" })).toBeVisible();

  // It is on To try, so it has no stars until he has tried it.
  await expect(page.getByRole("group", { name: "Rating" })).toHaveCount(0);
  await page.getByRole("button", { name: "I’ve tried it" }).click();
  await expect(page.getByRole("group", { name: "Rating" })).toBeVisible();

  // The slider shows what's in the bottle.
  await page.getByRole("slider", { name: "Time on skin" }).fill("100");
  await expect(page.getByRole("radio", { name: "What’s in it" })).toBeChecked();

  // Leaving puts his own accent back.
  await back(page);
  await page.waitForURL(`**${CABINET}`);
  await expect.poll(() => accent(page)).toBe(own);
  await expect(page.getByRole("region", { name: "Tried" })).toContainText("Sauvage Intense, No. 197");
});

test("stars go by halves, notes and taps are kept, and it moves from shelf to shelf", async ({ page }) => {
  await add(page, "khamrah", /^Khamrah/, "Tried");
  const rating = page.getByRole("group", { name: "Rating" });
  await rating.getByRole("button", { name: "4 of 5" }).click();
  await rating.getByRole("button", { name: "4 of 5, press again for a half" }).click();
  await expect(rating.getByRole("button", { name: "3.5 of 5, press to clear" })).toBeVisible();
  await page.getByRole("button", { name: "Cinnamon, no opinion" }).click();
  await page.getByRole("button", { name: "Too sweet" }).click();
  await expect(page.getByRole("button", { name: "Too sweet" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Would you buy it again?")).toHaveCount(0);
  await page.getByRole("group", { name: "Shelf" }).getByText("Owned it", { exact: true }).click();
  await page.getByRole("group", { name: "Would you buy it again?" }).getByRole("button", { name: "Yes" }).click();
  await expect(page.getByRole("button", { name: "Yes" })).toHaveAttribute("aria-pressed", "true");

  await expect.poll(async () => {
    await page.reload();
    return page.getByRole("button", { name: /^(3\.5 of 5|Cinnamon, liked|Too sweet)/ }).count();
  }).toBe(3);
  await back(page);
  await page.getByRole("group", { name: "Shelf" }).getByRole("button", { name: /^Owned it/ }).click();
  await page.waitForURL(`**${CABINET}&shelf=owned`);
  await page.getByRole("link", { name: /^Khamrah/ }).click();
  await page.waitForURL(/\/brain\/perfumes\/\d+$/);
  await page.goBack();
  await expect(page.getByRole("region", { name: "Owned it" })).toContainText("3.5 of 5 stars");
  await expect(page.getByRole("region", { name: "Tried" })).toHaveCount(0);
});

test("one nobody knows waits for Claude, whose changes wait for him, and a missing shape is one task", async ({ page }) => {
  await add(page, "corner shop oud", null, "Tried");
  const id = Number(new URL(page.url()).pathname.split("/").at(-1));
  await expect(page.getByText("No notes yet")).toBeVisible();
  await expect(page.getByRole("region", { name: "Details" })).toContainText("Queued for Claude");
  await page.goto(CABINET);
  await expect(page.getByRole("link", { name: /^corner shop oud/ })).toContainText("For Claude");

  // Claude does its part twice, the second time after he asked for a redo.
  const token = await createToken(page, "Perfumes", "Read and write");
  const headers = { Authorization: `Bearer ${token}` };
  const complete = async (perfume: object) => {
    const { groups } = await (await page.request.get("/api/v1/ai-queue", { headers })).json();
    const job = groups.flatMap((group: { jobs: { id: number; targetId: number }[]; type: string }) => (group.type === "describe_perfume" ? group.jobs : [])).find((one: { targetId: number }) => one.targetId === id);
    const done = await page.request.post(`/api/v1/ai-queue/${job.id}/complete`, { headers, data: { result: { perfume } } });
    expect(done.status()).toBe(200);
  };
  const star = { shape: "facet", look: LOOK, missingShape: { name: "star-shaped", description: "A five-pointed star." } };
  await complete({ ...star, facts: { year: 2020, heart: ["Oud", "Rose"] }, sources: { year: "example.com", heart: "example.com" } });
  await page.goto(`/brain/perfumes/${id}`);
  await expect(page.getByRole("button", { name: "Oud, no opinion" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Details" })).toContainText("Added by Claude");
  const notice = page.getByRole("region", { name: "New shape needed" });
  await notice.getByRole("button", { name: "OK" }).click();
  await expect(notice).toHaveCount(0);

  await page.getByRole("button", { name: "Not right? Ask Claude to redo it" }).click();
  await expect(page.getByRole("region", { name: "Details" })).toContainText("Queued for Claude");
  await complete({ ...star, facts: { year: 2021, heart: ["Oud", "Amber"] }, sources: { year: "example.com", heart: "example.com" } });
  await page.reload();
  const suggests = page.getByRole("region", { name: "Claude suggests" });
  await expect(suggests).toContainText("Claude would change 2 things");
  await expect(page.getByRole("button", { name: "Rose, no opinion" })).toBeVisible();
  await suggests.getByRole("listitem").filter({ hasText: "Came out" }).getByRole("button", { name: "Keep mine" }).click();
  await expect(suggests).toContainText("Claude would change 1 thing");
  await suggests.getByRole("button", { name: "Replace all" }).click();
  await expect(suggests).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Amber, no opinion" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Details" })).toContainText("2020");

  const { tasks } = await (await page.request.get("/api/v1/tasks?search=star-shaped", { headers })).json();
  expect(tasks.map((task: { title: string }) => task.title)).toEqual(["Draw a star-shaped bottle for corner shop oud"]);
  await revokeInUi(page, "Perfumes");

  // Deleted, and back with everything.
  await page.goto(`/brain/perfumes/${id}`);
  await page.getByRole("button", { name: "More actions" }).filter({ visible: true }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.waitForURL(`**${CABINET}`);
  await expect(page.getByRole("link", { name: /^corner shop oud/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByRole("link", { name: /^corner shop oud/ })).toBeVisible();
});

test("his own taps are offered everywhere, Claude says when to wear one, and his taste goes by the version he likes", async ({ page }) => {
  const token = await createToken(page, "Wear", "Read and write");
  const headers = { Authorization: `Bearer ${token}` };
  const put = async (data: object) => (await (await page.request.post("/api/v1/perfumes", { headers, data })).json()).perfume.id as number;
  const original = await put({ name: "Smoke Vanille", house: "Example House", shelf: "tried", rating: 3.5, top: ["Tobacco"], base: ["Vanilla"] });
  const copy = await put({ name: "Smoke and Vanilla", house: "The Essence Vault", strength: "Parfum", shelf: "own", rating: 1.5, top: ["Tobacco"], base: ["Vanilla"] });

  // Told apart by name until he says which original it is.
  await page.goto(`/brain/perfumes/${copy}`);
  await expect(page.getByText(/^Your taste goes by/)).toHaveCount(0);
  await page.getByRole("button", { name: "More actions" }).filter({ visible: true }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await page.getByLabel("Inspired by").selectOption({ label: "Smoke Vanille, Example House" });
  await page.getByRole("button", { name: "Save" }).filter({ visible: true }).click();
  await expect(page.getByText(/^Your taste goes by Smoke Vanille by Example House/)).toBeVisible();

  // A tap of his own, ticked as soon as it's there.
  const when = page.getByRole("group", { name: "When you’d wear it" });
  await when.getByRole("button", { name: "Your own for when you’d wear it" }).click();
  await when.getByRole("textbox", { name: "Your own for when you’d wear it" }).fill("boat trips");
  await when.getByRole("textbox").press("Enter");
  await expect(when.getByRole("button", { name: "Boat trips" })).toHaveAttribute("aria-pressed", "true");
  const card = page.getByRole("region", { name: "When to wear it" });
  await expect(card).toContainText("Queued for Claude");
  await page.goto(`/brain/perfumes/${original}`);
  await expect(page.getByText(/^Your taste goes by this one, not Smoke and Vanilla by The Essence Vault/)).toBeVisible();
  await expect(when.getByRole("button", { name: "Boat trips" })).toHaveAttribute("aria-pressed", "false");

  // Claude does the job.
  const { groups } = await (await page.request.get("/api/v1/ai-queue", { headers })).json();
  const jobId = groups.find(({ type }: { type: string }) => type === "wear_perfumes").jobs[0].id;
  const { wear } = await (await page.request.get(`/api/v1/ai-queue/${jobId}`, { headers })).json();
  const answers = wear.perfumes.map(({ id }: { id: number }) => ({ id, advice: "Cold evenings. Two sprays.", when: ["Winter", "Gym"], ...(id === copy && { question: { tick: "Boat trips", text: "Isn’t it too heavy for the sea?" } }) }));
  expect((await page.request.post(`/api/v1/ai-queue/${jobId}/complete`, { headers, data: { result: { wear: answers } } })).status()).toBe(200);
  await page.goto(`/brain/perfumes/${copy}`);
  await expect(card).toContainText("Cold evenings. Two sprays.");
  await expect(card.getByRole("group", { name: "Claude asks about Boat trips" })).toContainText("Settle it with Claude in a chat");

  // One press keeps Claude's, and a second takes it off for good.
  await when.getByRole("button", { name: "Winter (Claude’s idea)" }).click();
  await expect(when.getByRole("button", { name: "Winter", exact: true })).toHaveAttribute("aria-pressed", "true");
  await when.getByRole("button", { name: "Winter", exact: true }).click();
  await expect(when.getByRole("button", { name: "Winter", exact: true })).toHaveAttribute("aria-pressed", "false");
  await expect.poll(async () => {
    const { perfume } = await (await page.request.get(`/api/v1/perfumes/${copy}`, { headers })).json();
    return [perfume.wear, perfume.wearByClaude];
  }).toEqual([["Boat trips"], ["Gym"]]);
  for (const id of [original, copy]) await page.request.delete(`/api/v1/perfumes/${id}`, { headers });
  await revokeInUi(page, "Wear");
});

test("one can be checked against his taste without saving it, then put on To try", async ({ page }) => {
  const token = await createToken(page, "Rate", "Read and write");
  const headers = { Authorization: `Bearer ${token}` };
  for (const [i, rating] of [5, 4.5, 4, 2, 1].entries()) {
    const added = await page.request.post("/api/v1/perfumes", { headers, data: { name: `Rated ${i}`, rating, top: ["Coconut"], heart: ["Honey"], base: rating > 3 ? ["Patchouli"] : ["Oud"] } });
    expect(added.status()).toBe(200);
  }
  await revokeInUi(page, "Rate");
  await page.goto(CABINET);
  await page.getByRole("button", { name: "Check a perfume" }).filter({ visible: true }).click();
  const sheet = page.getByRole("dialog", { name: "Check a perfume" });
  await sheet.getByLabel("Name, house or both").fill("angel mugler");
  await sheet.getByRole("list", { name: "Found" }).getByRole("button", { name: /^Angel/ }).click();
  await expect(sheet.getByRole("img", { name: /per cent match/ })).toBeVisible();
  await expect(sheet.getByRole("region", { name: "In plain words" })).toContainText("It starts sweet");
  await expect(sheet.getByRole("region", { name: "Speaks for it" })).toContainText("Patchouli");
  await sheet.getByRole("button", { name: "Put it on To try" }).click();
  await expect(sheet).toBeHidden();
  await page.getByRole("region", { name: "To try" }).getByRole("link", { name: /^Angel/ }).click();
  await page.waitForURL(/\/brain\/perfumes\/\d+$/);
  await expect(page.getByRole("region", { name: "In plain words" })).toContainText("damp earth and old wood");
});

test("the cabinet is narrowed to a season and a time of day, and remembers it", async ({ page }) => {
  const token = await createToken(page, "Seasons", "Read and write");
  const headers = { Authorization: `Bearer ${token}` };
  const ids: number[] = [];
  for (const [name, wear] of [["Frost Night", ["Winter", "Evening"]], ["Beach Noon", ["Summer", "Day"]], ["All Year Suit", ["Evening"]]] as const) {
    const { perfume } = await (await page.request.post("/api/v1/perfumes", { headers, data: { name, house: "Example House", shelf: "own", rating: 4, wear } })).json();
    ids.push(perfume.id);
  }
  await page.goto(CABINET);
  const bottle = (name: string) => page.getByRole("region", { name: "Your perfumes" }).getByRole("link", { name: new RegExp(name) });
  const season = page.getByRole("group", { name: "Season" });
  const time = page.getByRole("group", { name: "Time of day" });
  await season.getByRole("button", { name: "Winter" }).click();
  await expect(bottle("Beach Noon")).toHaveCount(0);
  await expect(bottle("Frost Night")).toBeVisible();
  await expect(bottle("All Year Suit")).toBeVisible();
  await time.getByRole("button", { name: "Day" }).click();
  await expect(bottle("Frost Night")).toHaveCount(0);
  await time.getByRole("button", { name: "Evening" }).click();
  await expect(page).toHaveURL(/season=Winter&time=Evening/);

  // Back from a bottle it's still narrowed, and a second press takes it off.
  await bottle("Frost Night").click();
  await page.waitForURL(/\/brain\/perfumes\/\d+$/);
  await page.goBack();
  await expect(season.getByRole("button", { name: "Winter" })).toHaveAttribute("aria-pressed", "true");
  await expect(bottle("Beach Noon")).toHaveCount(0);
  await season.getByRole("button", { name: "Winter" }).click();
  await time.getByRole("button", { name: "Evening" }).click();
  await expect(bottle("Beach Noon")).toBeVisible();
  for (const id of ids) await page.request.delete(`/api/v1/perfumes/${id}`, { headers });
  await revokeInUi(page, "Seasons");
});
