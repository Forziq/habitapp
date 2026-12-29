import { expect, test, type Page } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
});

/** A day from today, by the calendar: that is how a countdown counts, also after midnight while the app's day goes on. */
const day = (from: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Dublin" }).format(new Date(Date.now() + from * 86_400_000));

async function add(page: Page, name: string, date: string, format: string, shown = true) {
  await page.goto("/grow/countdowns");
  await page.getByRole("button", { name: "Add a countdown" }).filter({ visible: true }).first().click();
  const sheet = page.getByRole("dialog", { name: "Add a countdown" });
  await sheet.getByLabel("Name", { exact: true }).fill(name);
  await sheet.getByLabel("Day", { exact: true }).fill(date);
  await sheet.getByRole("radio", { name: format }).check({ force: true });
  if (shown) await sheet.getByRole("switch", { name: "On Today" }).click();
  await sheet.getByRole("button", { name: "Save" }).click();
  return sheet;
}

test("a countdown is on Today, at the top near its date, and a fourth is refused", async ({ page }) => {
  await expect(await add(page, "Exam", day(40), "Days")).toBeHidden();
  await expect(await add(page, "Flight home", day(3), "Live")).toBeHidden();
  await expect(await add(page, "Summer", day(200), "Months")).toBeHidden();
  const refused = await add(page, "Too many", day(50), "Days");
  await expect(refused.getByRole("alert")).toContainText("Take one off first: Exam, Flight home, Summer");
  await refused.getByRole("switch", { name: "On Today" }).click();
  await refused.getByRole("button", { name: "Save" }).click();
  await expect(refused).toBeHidden();
  await expect(page.getByRole("list", { name: "Coming up" }).getByRole("listitem")).toHaveCount(4);

  await page.goto("/");
  const [near, others] = [page.getByRole("region", { name: "Countdowns" }).first(), page.getByRole("region", { name: "Countdowns" }).last()];
  await expect(near).toContainText("Flight home");
  await expect(near).not.toContainText("Exam");
  await expect(others).toContainText("40 days");
  await expect(others).toContainText(/6 months/);
  const top = async (one: typeof near) => (await one.boundingBox())!.y;
  const topThree = page.getByRole("region", { name: /Top 3/ }).first();
  expect(await top(near)).toBeLessThan(await top(topThree));
  expect(await top(others)).toBeGreaterThan(await top(topThree));
  // A live one runs by the second.
  const clock = near.getByText(/\d\d:\d\d:\d\d/);
  const before = await clock.textContent();
  await expect(clock).not.toHaveText(before!);

  // Changed where it stands.
  await others.getByRole("button", { name: /^Exam/ }).click();
  const sheet = page.getByRole("dialog", { name: "Edit countdown" });
  await sheet.getByRole("button", { name: "Delete" }).click();
  await expect(others).not.toContainText("Exam");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(others).toContainText("Exam");

  // Live clocks are the widest, and stay inside their card.
  for (const name of [/^Exam/, /^Summer/]) {
    await others.getByRole("button", { name }).click();
    await sheet.getByRole("radio", { name: "Live" }).check({ force: true });
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect(sheet).toBeHidden();
  }
  const roomBeside = (path: string) => page.getByRole("main").getByText(/^(\d+d )?\d\d:\d\d:\d\d$/).evaluateAll((clocks, padding) => clocks.map((clock) => {
    const card = clock.closest("button")!.getBoundingClientRect();
    return Math.round(card.right - clock.getBoundingClientRect().right) - padding;
  }), path === "/" ? 16 : 0);
  for (const path of ["/", "/grow/countdowns"]) {
    for (const width of [360, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(path);
      await expect.poll(async () => (await roomBeside(path)).length, { message: `${path} at ${width}` }).toBe(3);
      expect(Math.min(...await roomBeside(path)), `${path} at ${width}`).toBeGreaterThanOrEqual(0);
    }
  }
});

test("the widget's script is copied with a token that only reads countdowns", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/settings/integrations");
  await page.getByRole("button", { name: "Copy the script" }).click();
  await expect(page.getByText(/Script copied/)).toBeVisible();
  const script = await page.evaluate(() => navigator.clipboard.readText());
  const [, token] = /const TOKEN = "(countdowns_[^"]+)";/.exec(script)!;
  const bearer = { headers: { Authorization: `Bearer ${token}` } };
  expect((await (await page.request.get("/api/widget/countdowns", bearer)).json()).countdowns.length).toBeGreaterThan(0);
  expect((await page.request.get("/api/v1/countdowns", { ...bearer, maxRedirects: 0 })).status()).toBe(401);
  await page.reload();
  await page.getByRole("button", { name: /^Revoke the widget/ }).first().click();
  await page.getByRole("alertdialog", { name: "Revoke this widget?" }).getByRole("button", { name: "Revoke", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Revoke the widget/ })).toHaveCount(0);
  expect((await page.request.get("/api/widget/countdowns", bearer)).status()).toBe(401);
});

test("a birthday and a countdown are on their days in Upcoming", async ({ page }) => {
  await page.goto("/brain/people");
  await page.getByRole("button", { name: "Add someone" }).filter({ visible: true }).first().click();
  const person = page.getByRole("dialog", { name: "Add someone" });
  await person.getByLabel("Name", { exact: true }).fill("Niamh Kelly");
  await person.getByLabel("Birthday").fill(String(Number(day(9).slice(8))));
  await person.getByLabel("Month", { exact: true }).selectOption(day(9).slice(5, 7));
  await person.getByRole("button", { name: "Add", exact: true }).click();
  await expect(person).toBeHidden();
  await add(page, "Upcoming exam", day(9), "Days", false);

  await page.goto("/tasks/upcoming");
  const list = page.getByRole("list").filter({ has: page.getByRole("link", { name: /^Niamh Kelly’s birthday/ }) });
  await expect(list.getByRole("link", { name: /^Upcoming exam/ })).toHaveAttribute("href", "/grow/countdowns");
  await list.getByRole("link", { name: /^Niamh Kelly/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Niamh Kelly" })).toBeVisible();
});
