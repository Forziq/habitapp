import { expect, test, type Page } from "@playwright/test";
import { addDays, dayFor, startOfWeek } from "../../src/lib/day";

// The server only fetches public https links, so the calendar itself is handed to the services here,
// on the same database. Everything the user does goes through the app.
process.env.DATABASE_PATH = "./test-results/e2e.db";
process.env.SESSION_SECRET = "e2e-only-secret-e2e-only-secret-e2e-only";

const monday = (weeks: number) => addDays(startOfWeek(dayFor(new Date(), 4)), weeks * 7);

/** Physics on Mondays and Chemistry on Tuesdays, from next week on. */
function calendar({ physics, chemistry }: { physics: string; chemistry: string }) {
  const event = (week: number, day: number, title: string, room: string) =>
    ["BEGIN:VEVENT", `UID:${title}-${week}`, "DTSTAMP:20260101T000000Z", ...["START", "END"].map((edge, i) => `DT${edge};TZID=Europe/Dublin:${addDays(monday(week), day).replaceAll("-", "")}T1${i}0000`), `SUMMARY:${title}`, `LOCATION:${room}`, "END:VEVENT"].join("\r\n");
  const weeks = Array.from({ length: 8 }, (_, i) => i + 1);
  const events = weeks.flatMap((week) => [event(week, 0, "PHYS 1001(10001C)/Physics/Lec/Sem1", physics), event(week, 1, "CHEM 1001(10002C)/Chemistry/Lab/Sem1", chemistry)]);
  return async () => ["BEGIN:VCALENDAR", "VERSION:2.0", ...events, "END:VCALENDAR", ""].join("\r\n");
}

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
}

const review = (page: Page) => page.getByRole("dialog", { name: "Timetable changes" });
const inGrid = (page: Page, title: string) => page.getByRole("button", { name: new RegExp(title) });

test("a link that can't be used is explained, and nothing is added", async ({ page }) => {
  await signIn(page);
  await page.goto("/classes/import");
  for (const [link, message] of [["http://example.com/a.ics", "Use a link that starts with https://"], ["https://localhost/a.ics", "That address can't be used"]]) {
    await page.getByLabel("Calendar link of your timetable").fill(link);
    await page.getByRole("button", { name: "Check link" }).click();
    await expect(page.getByRole("alert").filter({ hasText: message })).toBeVisible();
  }
  await expect(page.getByRole("region", { name: "Preview" })).toBeHidden();
});

test("review what the link changed when the app is opened again, then disconnect", async ({ page }) => {
  const { connectLink, refreshLink } = await import("../../src/server/services/class-link");
  await connectLink("https://timetable.example.com/me.ics", calendar({ physics: "P-1", chemistry: "C-1" }));

  await signIn(page);
  await page.goto(`/classes?week=${monday(1)}`);
  await inGrid(page, "Chemistry").click();
  const edit = page.getByRole("dialog", { name: "Edit class" });
  await edit.getByLabel("Room").fill("My bench");
  await edit.getByRole("button", { name: "Save" }).click();
  await page.getByRole("alertdialog", { name: "Change which ones?" }).getByRole("button", { name: "From now on" }).click();
  await expect(inGrid(page, "Chemistry")).toHaveAccessibleName(/My bench/);

  await refreshLink(calendar({ physics: "P-2", chemistry: "C-2" }));
  // Still the same visit: nothing opens by itself, but the changes are there.
  await page.reload();
  await expect(page.getByRole("button", { name: /2 changes to review/ })).toBeVisible();
  await expect(review(page)).toBeHidden();

  // A new tab is the app opened again.
  const opened = await page.context().newPage();
  await opened.goto("/");
  await expect(review(opened)).toBeVisible();
  const physics = review(opened).getByRole("group", { name: /Physics/ });
  const chemistry = review(opened).getByRole("group", { name: /Chemistry/ });
  await expect(physics.getByRole("radio", { name: /New.*P-2/ })).toBeChecked();
  await expect(chemistry.getByRole("radio", { name: /Current.*My bench/ })).not.toBeChecked();
  await expect(chemistry).toContainText("You edited this");
  await expect(review(opened).getByRole("button", { name: "Save choices" })).toBeDisabled();

  // Put off, it stays away for this visit and can be opened on Classes.
  await review(opened).getByRole("button", { name: "Later" }).click();
  await expect(review(opened)).toBeHidden();
  await opened.goto(`/classes?week=${monday(1)}`);
  await opened.getByRole("button", { name: /2 changes to review/ }).click();
  await physics.getByText("P-1").click();
  await chemistry.getByText("C-2").click();
  await review(opened).getByRole("button", { name: "Save choices" }).click();
  await expect(review(opened)).toBeHidden();
  await expect(opened.getByRole("button", { name: /to review/ })).toBeHidden();
  await expect(inGrid(opened, "Physics")).toHaveAccessibleName(/P-1/);
  await expect(inGrid(opened, "Chemistry")).toHaveAccessibleName(/C-2/);

  await opened.goto("/classes/import");
  await expect(opened.getByRole("region", { name: "Timetable link" })).toContainText("timetable.example.com");
  await opened.getByRole("button", { name: "Disconnect" }).click();
  await opened.getByRole("alertdialog").getByRole("button", { name: "Remove the classes" }).click();
  await expect(opened.getByText("Link disconnected, classes removed")).toBeVisible();
  await expect(opened.getByLabel("Calendar link of your timetable")).toBeVisible();
  await opened.goto(`/classes?week=${monday(1)}`);
  await expect(inGrid(opened, "Physics")).toBeHidden();
});
