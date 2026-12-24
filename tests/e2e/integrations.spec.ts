import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { dayFor } from "../../src/lib/day";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { png } from "./helpers";

const BASE = "http://localhost:3100";

// The app's "today" runs until 04:00, so it is still yesterday's date in the small hours.
const appToday = () => dayFor(new Date(), 4);

/** The secret can only be put away once it has been copied. */
async function copyAndClose(sheet: Locator) {
  await sheet.page().context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await sheet.getByRole("button", { name: /^Copy / }).click();
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(sheet).toBeHidden();
}

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
}

async function createToken(page: Page, name: string, access: "Read only" | "Read and write"): Promise<string> {
  await page.goto("/settings/integrations");
  await page.getByRole("button", { name: "New token" }).click();
  const dialog = page.getByRole("dialog", { name: "Create a token" });
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByText(access, { exact: true }).click();
  await dialog.getByRole("button", { name: "Create token" }).click();
  const shown = page.getByRole("dialog", { name: "Your new token" });
  // Masked until asked for.
  await expect(shown.getByTestId("new-token")).toContainText("••••");
  await shown.getByRole("button", { name: "Show" }).click();
  const token = (await shown.getByTestId("new-token").textContent())?.trim() ?? "";
  expect(token.length).toBeGreaterThan(20);
  await copyAndClose(shown);
  return token;
}

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function revokeInUi(page: Page, name: string) {
  await page.goto("/settings/integrations");
  await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await page.getByRole("dialog", { name }).getByRole("button", { name: "Revoke token" }).click();
  await page.getByRole("alertdialog", { name: `Revoke ${name}?` }).getByRole("button", { name: "Revoke token" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: name })).toContainText("Revoked");
}

test.describe.serial("integrations", () => {
  let token = "";
  let api: APIRequestContext;

  test.beforeAll(async ({ playwright }) => {
    api = await playwright.request.newContext({ baseURL: BASE });
  });
  test.afterAll(async () => {
    await api.dispose();
  });

  test("a token opens the API and MCP endpoints", async ({ page }) => {
    await signIn(page);
    token = await createToken(page, "E2E writer", "Read and write");

    const ok = await api.get("/api/v1/today", { headers: bearer(token), maxRedirects: 0 });
    expect(ok.status()).toBe(200);
    expect(ok.headers()["content-type"]).toContain("application/json");

    const anonymous = await api.get("/api/v1/today", { maxRedirects: 0 });
    expect(anonymous.status()).toBe(401);
    expect(anonymous.headers()["content-type"]).toContain("application/json");

    expect((await api.get("/mcp", { headers: bearer(token), maxRedirects: 0 })).status()).toBe(405);
    expect((await api.post("/mcp", { data: {}, maxRedirects: 0 })).status()).toBe(401);
    expect((await api.get("/api/v1/openapi.json", { maxRedirects: 0 })).status()).toBe(200);
  });

  test("a task added through the API shows in the app and in Activity", async ({ page }) => {
    await signIn(page);
    const title = "E2E API task";
    const created = await api.post("/api/v1/tasks", { headers: bearer(token), data: { title, dueDate: appToday() } });
    expect(created.status()).toBeLessThan(300);

    await page.goto("/tasks/today");
    await expect(page.getByRole("button", { name: title }).first()).toBeVisible();

    await page.goto("/settings/activity");
    await expect(page.getByRole("cell", { name: `Added task “${title}”` })).toBeVisible();
  });

  test("Claude can use the MCP endpoint", async () => {
    const client = new Client({ name: "e2e", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), {
      requestInit: { headers: bearer(token) },
    });
    await client.connect(transport);
    try {
      const { tools } = await client.listTools();
      expect(tools.map((tool) => tool.name)).toContain("add_task");
      const result = await client.callTool({ name: "add_task", arguments: { title: "E2E MCP task" } });
      expect(result.isError).toBeFalsy();
    } finally {
      await client.close();
    }
  });

  test("Claude can add a screenshot to the day's session, with the command it is told", async ({ page }) => {
    const client = new Client({ name: "e2e", version: "1.0.0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), { requestInit: { headers: bearer(token) } }));
    const file = path.join(mkdtempSync(path.join(tmpdir(), "chart-")), "chart.png");
    try {
      const { content } = (await client.callTool({ name: "add_trading_screenshot", arguments: { to: "session", date: "2026-01-07" } })) as { content: { text: string }[] };
      writeFileSync(file, await png());
      const answer = execFileSync("curl", ["-sS", "--data-binary", `@${file}`, JSON.parse(content[0].text).url], { encoding: "utf8" });
      expect(JSON.parse(answer)).toMatchObject({ width: 1600, height: 800 });
    } finally {
      await client.close();
      rmSync(path.dirname(file), { recursive: true, force: true });
    }
    await signIn(page);
    await page.goto("/track/trading/day/2026-01-07");
    await page.getByRole("button", { name: "Open the chart" }).click();
    const shot = page.getByRole("dialog", { name: "Screenshot" }).getByRole("img", { name: "Screenshot, larger" });
    await expect.poll(() => shot.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  });

  test("the iPhone shortcuts can be fetched without signing in, and ask for a token of their own", async ({ page }) => {
    await signIn(page);
    await page.goto("/settings/integrations");
    const list = page.getByRole("list", { name: "iPhone shortcuts" });
    const add = list.getByRole("link", { name: /^Add / });
    await expect(add).toHaveCount(5);
    for (const link of await add.all()) {
      // What the Shortcuts app does with it, signed out.
      const wanted = new URL(new URL((await link.getAttribute("href"))!).searchParams.get("url")!);
      const file = await api.get(wanted.pathname, { maxRedirects: 0 });
      expect(file.status()).toBe(200);
      expect((await file.body()).subarray(0, 4).toString()).toBe("AEA1");
    }

    await list.getByRole("button", { name: "Make a token for them" }).click();
    const shown = page.getByRole("dialog", { name: "Your new token" });
    await expect(shown).toContainText("iPhone Shortcuts");
    await expect(shown).toContainText("Read and write");
    await copyAndClose(shown);
  });

  // The protocol itself is tested in tests/integration: this is about Next.js letting it through.
  test("Reminders signs in with an app password and sees the lists", async ({ page }) => {
    await signIn(page);
    await page.goto("/settings/integrations");
    await page.getByRole("button", { name: "Create an app password" }).click();
    const dialog = page.getByRole("dialog", { name: "Create an app password" });
    await dialog.getByLabel("Device").fill("E2E iPhone");
    await dialog.getByRole("button", { name: "Create password" }).click();
    const shown = page.getByRole("dialog", { name: "Add it to Reminders" });
    await expect(shown.getByTestId("new-password")).toContainText("••••-••••");
    await shown.getByRole("button", { name: "Show" }).click();
    const password = (await shown.getByTestId("new-password").textContent()) ?? "";
    await copyAndClose(shown);
    await page.getByRole("switch", { name: "Habits today in Reminders" }).check({ force: true });

    const basic = (secret: string) => ({ Authorization: `Basic ${Buffer.from(`habit:${secret}`).toString("base64")}` });
    const propfind = (path: string, headers = {}) =>
      api.fetch(path, { method: "PROPFIND", headers: { Depth: "1", ...headers }, maxRedirects: 0 });

    const wellKnown = await propfind("/.well-known/caldav");
    expect(wellKnown.status()).toBe(301);
    expect(wellKnown.headers().location).toBe("/dav/");

    expect((await propfind("/dav/")).status()).toBe(401);
    expect((await propfind("/dav/", basic(token))).status()).toBe(401);
    expect((await api.get("/api/v1/today", { headers: bearer(password), maxRedirects: 0 })).status()).toBe(401);

    await expect(async () => {
      const lists = await propfind("/dav/lists/", basic(password));
      expect(lists.status()).toBe(207);
      const body = await lists.text();
      expect(body).toContain("<d:displayname>Inbox</d:displayname>");
      expect(body).toContain("<d:displayname>Habits today</d:displayname>");
    }).toPass();

    const title = "E2E from Reminders";
    const reminder = ["BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VTODO", "UID:e2e-1", `SUMMARY:${title}`, "END:VTODO", "END:VCALENDAR"].join("\r\n");
    const saved = await api.fetch("/dav/lists/1/e2e-1.ics", {
      method: "PUT",
      headers: { ...basic(password), "Content-Type": "text/calendar", "If-None-Match": "*" },
      data: reminder,
    });
    expect(saved.status()).toBe(201);
    await page.goto("/tasks/inbox");
    await expect(page.getByRole("button", { name: title }).first()).toBeVisible();

    await page.goto("/settings/integrations");
    await page.getByRole("button", { name: "Revoke E2E iPhone" }).click();
    await page.getByRole("alertdialog", { name: "Revoke E2E iPhone?" }).getByRole("button", { name: "Revoke password" }).click();
    await expect(page.getByRole("button", { name: "Revoke E2E iPhone" })).toBeHidden();
    expect((await propfind("/dav/lists/", basic(password))).status()).toBe(401);
  });

  test("a revoked token stops working", async ({ page }) => {
    await signIn(page);
    await revokeInUi(page, "E2E writer");
    const response = await api.get("/api/v1/today", { headers: bearer(token), maxRedirects: 0 });
    expect(response.status()).toBe(401);
  });

  test("a read-only token cannot change anything", async ({ page }) => {
    await signIn(page);
    const readOnly = await createToken(page, "E2E reader", "Read only");
    const response = await api.post("/api/v1/tasks", {
      headers: bearer(readOnly),
      data: { title: "Should not exist" },
      maxRedirects: 0,
    });
    expect(response.status()).toBe(403);
    expect((await api.get("/api/v1/today", { headers: bearer(readOnly) })).status()).toBe(200);
  });
});
