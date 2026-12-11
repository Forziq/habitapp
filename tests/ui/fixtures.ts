import { test as base, expect } from "@playwright/test";
import { DEMO_SESSION_TOKEN, SESSION_COOKIE } from "./env";

/** Playwright test whose browser context is already signed in as the demo user. */
export const test = base.extend({
  context: async ({ context, baseURL }, provide) => {
    await context.addCookies([{ name: SESSION_COOKIE, value: DEMO_SESSION_TOKEN, url: baseURL! }]);
    await provide(context);
  },
});

export { expect };
