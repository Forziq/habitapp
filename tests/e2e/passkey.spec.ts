import { expect, test } from "@playwright/test";

test("a passkey can be added and then signs in", async ({ page, context }) => {
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true },
  });

  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();

  await page.goto("/settings/sign-in");
  await page.getByRole("button", { name: "Add a passkey" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a passkey" });
  await dialog.getByLabel("Passkey name").fill("Test key");
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("list", { name: "Passkeys" })).toContainText("Test key");

  await context.clearCookies();
  await page.goto("/login?next=/habits");
  // The virtual key may answer the password field's offer by itself; otherwise the button does.
  await page.getByRole("button", { name: "Sign in with a passkey" }).click({ timeout: 2000 }).catch(() => {});
  await expect(page).toHaveURL(/\/habits$/);
  await expect(page.getByRole("heading", { level: 1, name: "Habits" })).toBeVisible();
});
