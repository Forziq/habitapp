import { test as base, expect } from "@playwright/test";
import { DEMO_SESSION_TOKEN, SESSION_COOKIE } from "./env";

/** Playwright test whose browser context is already signed in as the demo user, with the app in use. */
export const test = base.extend({
  context: async ({ context, baseURL }, provide) => {
    await context.addCookies([{ name: SESSION_COOKIE, value: DEMO_SESSION_TOKEN, url: baseURL! }]);
    // The demo timetable has changes to review. They'd open on top of every screen as if the app had just been opened.
    await context.addInitScript(() => {
      if (!sessionStorage.getItem("timetable-last-used")) sessionStorage.setItem("timetable-last-used", String(Date.now()));
    });
    // The field's pattern is random on every page after the first. Here it's each page's own, and the same every time.
    await context.addInitScript(() => localStorage.setItem("field-seed", "ui"));
    await provide(context);
  },
});

export { expect };
