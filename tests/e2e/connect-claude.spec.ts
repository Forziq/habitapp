import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { UnauthorizedError, type OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { OAuthClientInformationMixed, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import { expect, test, type Page } from "@playwright/test";

const MCP = new URL("http://localhost:3100/mcp");
const CALLBACK = "https://claude.ai/api/mcp/auth_callback";

/** Connects the way Claude does, with the SDK's own OAuth client: only the browser part is left to the test. */
class ClaudeLike implements OAuthClientProvider {
  redirectUrl = CALLBACK;
  clientMetadata = { client_name: "Claude", redirect_uris: [CALLBACK], token_endpoint_auth_method: "none" };
  signInAt?: URL;
  private client?: OAuthClientInformationMixed;
  private saved?: OAuthTokens;
  private verifier = "";

  state = () => "e2e-state";
  clientInformation = () => this.client;
  saveClientInformation = (client: OAuthClientInformationMixed) => void (this.client = client);
  tokens = () => this.saved;
  saveTokens = (tokens: OAuthTokens) => void (this.saved = tokens);
  redirectToAuthorization = (url: URL) => void (this.signInAt = url);
  saveCodeVerifier = (verifier: string) => void (this.verifier = verifier);
  codeVerifier = () => this.verifier;
}

const newClient = () => new Client({ name: "e2e", version: "1.0.0" });

/** Starts connecting. Returns the transport that finishes it and the address to sign in at. */
async function startConnecting(claude: ClaudeLike) {
  const transport = new StreamableHTTPClientTransport(MCP, { authProvider: claude });
  await expect(newClient().connect(transport)).rejects.toThrow(UnauthorizedError);
  return { transport, address: claude.signInAt!.href };
}

/** Stands in for claude.ai, so nothing leaves this machine, and returns the answer it was sent. */
async function answerAt(page: Page, click: () => Promise<void>) {
  await page.route("https://claude.ai/**", (route) => route.fulfill({ contentType: "text/html", body: "Back in Claude" }));
  await click();
  await page.waitForURL("https://claude.ai/**");
  return new URL(page.url()).searchParams;
}

async function signInFrom(page: Page, address: string) {
  await page.goto(address);
  await expect(page).toHaveURL(/\/login\?next=/);
  await page.getByLabel("Password").fill("e2e-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Connect Claude?" })).toBeVisible();
}

test("Claude connects by signing in, uses the tools and is cut off when revoked", async ({ page }) => {
  const claude = new ClaudeLike();
  const { transport, address } = await startConnecting(claude);
  await signInFrom(page, address);
  await expect(page.getByText("claude.ai")).toBeVisible();

  const answer = await answerAt(page, () => page.getByRole("button", { name: "Allow", exact: true }).click());
  expect(answer.get("state")).toBe("e2e-state");
  await transport.finishAuth(answer.get("code")!);

  const client = newClient();
  await client.connect(new StreamableHTTPClientTransport(MCP, { authProvider: claude }));
  const result = await client.callTool({ name: "add_task", arguments: { title: "E2E from Claude" } });
  expect(result.isError).toBeFalsy();
  // An access token that no longer works is renewed without asking again.
  claude.signInAt = undefined;
  claude.saveTokens({ ...claude.tokens()!, access_token: "hoa_run-out" });
  expect((await client.listTools()).tools.map((tool) => tool.name)).toContain("get_today");
  expect(claude.signInAt).toBeUndefined();

  await page.goto("/settings/integrations");
  await page.getByRole("button", { name: /^Claude\s*Read and write/ }).click();
  await page.getByRole("dialog", { name: "Claude" }).getByRole("button", { name: "Revoke access" }).click();
  await page.getByRole("alertdialog", { name: "Revoke Claude?" }).getByRole("button", { name: "Revoke access" }).click();
  await expect(page.getByText(/^Revoked /).first()).toBeVisible();
  await expect(client.listTools()).rejects.toThrow();
  await client.close();
});

test("read only and Don't allow are respected", async ({ page }) => {
  const claude = new ClaudeLike();
  const { transport, address } = await startConnecting(claude);
  await signInFrom(page, address);
  const refused = await answerAt(page, () => page.getByRole("button", { name: "Don't allow" }).click());
  expect(refused.get("error")).toBe("access_denied");
  expect(refused.has("code")).toBe(false);

  await page.goto(address);
  await page.getByText("Read only", { exact: true }).click();
  await expect(page.getByText("but not change them")).toBeVisible();
  const allowed = await answerAt(page, () => page.getByRole("button", { name: "Allow", exact: true }).click());
  await transport.finishAuth(allowed.get("code")!);
  const client = newClient();
  await client.connect(new StreamableHTTPClientTransport(MCP, { authProvider: claude }));
  expect((await client.listTools()).tools.map((tool) => tool.name)).not.toContain("add_task");
  await client.close();
});

test("an unknown app is stopped before it can send anyone anywhere", async ({ page }) => {
  const { address } = await startConnecting(new ClaudeLike());
  await signInFrom(page, address);
  const wrong = new URL(address);
  wrong.searchParams.set("redirect_uri", "https://evil.example.test/callback");
  await page.goto(wrong.href);
  await expect(page.getByRole("heading", { name: "This app can't connect" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Allow", exact: true })).toHaveCount(0);
});
