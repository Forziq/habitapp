import { createHash, randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as serverMetadata } from "@/app/.well-known/oauth-authorization-server/route";
import { GET as resourceMetadata } from "@/app/.well-known/oauth-protected-resource/[[...path]]/route";
import { POST as register } from "@/app/oauth/register/route";
import { POST as revoke } from "@/app/oauth/revoke/route";
import { POST as token } from "@/app/oauth/token/route";
import { getDb } from "@/db/client";
import { activityLog, apiTokens, oauthClients, oauthCodes, oauthTokens } from "@/db/schema";
import { approve, readAuthorizeRequest, refuse, tidyConnections, type AuthorizeParams } from "@/server/services/oauth";
import { listRevokedTokens, listTokens, revokeToken } from "@/server/services/tokens";
import { freshDb, mcpClient, mcpRaw, newToken, rest } from "./helpers";

const APP = "https://habit.example.test";
const CALLBACK = "https://claude.ai/api/mcp/auth_callback";
const DOCUMENT = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const MINUTE = 60_000;
const DAY = 86_400_000;

beforeEach(() => {
  freshDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-14T12:00:00Z"));
  vi.stubEnv("APP_URL", APP);
  vi.stubEnv("OAUTH_REDIRECT_HOSTS", "claude.ai,claude.com");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const wait = (ms: number) => vi.setSystemTime(Date.now() + ms);

async function post(handler: (request: Request) => Promise<Response>, body: string) {
  const response = await handler(new Request(`${APP}/oauth`, { method: "POST", body }));
  return { status: response.status, headers: response.headers, body: await response.json() };
}
const form = (handler: typeof token, fields: Record<string, string>) => post(handler, new URLSearchParams(fields).toString());
const registerApp = (metadata: object = {}) =>
  post(register, JSON.stringify({ client_name: "Claude", redirect_uris: [CALLBACK], token_endpoint_auth_method: "none", ...metadata }));

const verifier = randomBytes(32).toString("base64url");
const challenge = createHash("sha256").update(verifier).digest("base64url");

const authorizeParams = (clientId: string, extra: AuthorizeParams = {}): AuthorizeParams => ({
  client_id: clientId,
  redirect_uri: CALLBACK,
  response_type: "code",
  code_challenge: challenge,
  code_challenge_method: "S256",
  scope: "read write offline_access",
  resource: `${APP}/mcp`,
  state: "a state",
  ...extra,
});

async function consent(params: AuthorizeParams) {
  const result = await readAuthorizeRequest(params);
  if (!("request" in result)) throw new Error(JSON.stringify(result));
  return result.request;
}

/** Registers and agrees. Returns what the app needs to swap the code for tokens. */
async function getCode(scope: "read" | "write" = "write", extra: AuthorizeParams = {}) {
  const clientId: string = (await registerApp()).body.client_id;
  const back = new URL(approve(await consent(authorizeParams(clientId, extra)), scope));
  return { clientId, back, code: back.searchParams.get("code")! };
}

const swap = ({ clientId, code }: { clientId: string; code: string }, extra: Record<string, string> = {}) =>
  form(token, { grant_type: "authorization_code", client_id: clientId, code, redirect_uri: CALLBACK, code_verifier: verifier, resource: `${APP}/mcp`, ...extra });

const refresh = (clientId: string, refreshToken: string, extra: Record<string, string> = {}) =>
  form(token, { grant_type: "refresh_token", client_id: clientId, refresh_token: refreshToken, ...extra });

async function connect(scope: "read" | "write" = "write") {
  const grant = await getCode(scope);
  const { body } = await swap(grant);
  return { clientId: grant.clientId, access: body.access_token as string, refresh: body.refresh_token as string };
}

const mcpStatus = async (raw: string) => (await mcpRaw("POST", { authorization: `Bearer ${raw}` })).status;

describe("discovery", () => {
  it("a 401 from /mcp leads to the metadata, which leads to the endpoints", async () => {
    const refused = await mcpRaw("POST");
    expect(refused.status).toBe(401);
    expect(refused.headers.get("www-authenticate")).toBe(
      `Bearer resource_metadata="${APP}/.well-known/oauth-protected-resource/mcp", scope="read write"`,
    );
    const wrong = await mcpRaw("POST", { authorization: "Bearer hoa_nope" });
    expect(wrong.headers.get("www-authenticate")).toContain('error="invalid_token"');

    for (const path of [["mcp"], undefined]) {
      const resource = await (await resourceMetadata(new Request(APP), { params: Promise.resolve({ path }) })).json();
      expect(resource).toMatchObject({ resource: `${APP}/mcp`, authorization_servers: [APP] });
    }
    expect((await resourceMetadata(new Request(APP), { params: Promise.resolve({ path: ["other"] }) })).status).toBe(404);

    expect(await serverMetadata().json()).toMatchObject({
      issuer: APP,
      authorization_endpoint: `${APP}/oauth/authorize`,
      token_endpoint: `${APP}/oauth/token`,
      registration_endpoint: `${APP}/oauth/register`,
      revocation_endpoint: `${APP}/oauth/revoke`,
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    });
  });

  it("leaves the REST API's 401 as it was", async () => {
    expect((await rest("GET", "/today")).headers.get("www-authenticate")).toBe("Bearer");
  });
});

describe("the whole flow", () => {
  it("register, agree, swap the code, call MCP, refresh, revoke", async () => {
    const registered = await registerApp();
    expect(registered.status).toBe(201);
    expect(registered.headers.get("cache-control")).toBe("no-store");
    const clientId = registered.body.client_id as string;

    const request = await consent(authorizeParams(clientId));
    expect(request).toMatchObject({ clientName: "Claude", redirectHost: "claude.ai", scope: "write" });
    const back = new URL(approve(request, "write"));
    expect(back.origin + back.pathname).toBe(CALLBACK);
    expect(back.searchParams.get("state")).toBe("a state");
    expect(back.searchParams.get("iss")).toBe(APP);

    const first = await swap({ clientId, code: back.searchParams.get("code")! });
    expect(first.status).toBe(200);
    expect(first.headers.get("cache-control")).toBe("no-store");
    expect(first.body).toMatchObject({ token_type: "Bearer", expires_in: 3600, scope: "read write" });

    const client = await mcpClient(first.body.access_token);
    expect((await client.callTool({ name: "add_task", arguments: { title: "Milk" } })).isError).toBeFalsy();
    const [connection] = listTokens();
    expect(connection).toMatchObject({ name: "Claude", scope: "write", signedIn: true });
    expect(connection.lastUsedAt).not.toBeNull();
    expect(getDb().select().from(activityLog).get()).toMatchObject({ source: "mcp", tokenId: connection.id });

    wait(61 * MINUTE);
    expect(await mcpStatus(first.body.access_token)).toBe(401);
    const second = await refresh(clientId, first.body.refresh_token);
    expect(second.status).toBe(200);
    expect(second.body.refresh_token).not.toBe(first.body.refresh_token);
    expect(await mcpStatus(second.body.access_token)).toBe(200);
    expect(listTokens()).toHaveLength(1);

    expect((await form(revoke, { token: second.body.refresh_token, client_id: clientId })).status).toBe(200);
    expect(await mcpStatus(second.body.access_token)).toBe(401);
    expect((await refresh(clientId, second.body.refresh_token)).body.error).toBe("invalid_grant");
    expect(listTokens()).toHaveLength(0);
    expect(listRevokedTokens()).toHaveLength(1);
  });

  it("stores no code or token as it is", async () => {
    const { clientId, code } = await getCode();
    const { body } = await swap({ clientId, code });
    const stored = JSON.stringify([oauthCodes, oauthTokens, apiTokens].map((table) => getDb().select().from(table).all()));
    for (const secret of [code, body.access_token, body.refresh_token]) expect(stored).not.toContain(secret);
  });

  it("refusing sends the app an error and no code", async () => {
    const clientId = (await registerApp()).body.client_id;
    const back = new URL(refuse(await consent(authorizeParams(clientId))));
    expect(back.searchParams.get("error")).toBe("access_denied");
    expect(back.searchParams.has("code")).toBe(false);
  });

  it("keeps personal tokens working on /mcp next to it", async () => {
    await connect();
    expect(await mcpStatus(newToken("write"))).toBe(200);
  });
});

describe("where it may send people", () => {
  const bad = [
    "https://evil.example.test/callback",
    "http://claude.ai/api/mcp/auth_callback",
    "https://claude.ai.evil.example.test/callback",
    "https://claude.ai@evil.example.test/callback",
    "https://user@claude.ai/callback",
    "https://claude.ai:8443/callback",
    "https://claude.ai/callback#part",
    "http://localhost:3118/callback",
    "javascript:alert(1)",
    "not an address",
  ];

  it.each(bad)("refuses to register %s", async (uri) => {
    expect(await registerApp({ redirect_uris: [uri] })).toMatchObject({ status: 400, body: { error: "invalid_redirect_uri" } });
    expect((await registerApp({ redirect_uris: [CALLBACK, uri] })).status).toBe(400);
    expect(getDb().select().from(oauthClients).all()).toHaveLength(0);
  });

  it("never sends an unknown app or address back", async () => {
    const clientId = (await registerApp()).body.client_id;
    expect(await readAuthorizeRequest(authorizeParams("unknown"))).toHaveProperty("refused");
    expect(await readAuthorizeRequest(authorizeParams(clientId, { client_id: undefined }))).toHaveProperty("refused");
    for (const uri of [...bad, `${CALLBACK}/`, `${CALLBACK}?x=1`, "https://claude.ai/other"]) {
      expect(await readAuthorizeRequest(authorizeParams(clientId, { redirect_uri: uri })), uri).toHaveProperty("refused");
    }
  });

  it("checks the allowlist again after registration", async () => {
    const clientId = (await registerApp()).body.client_id;
    vi.stubEnv("OAUTH_REDIRECT_HOSTS", "claude.com");
    expect(await readAuthorizeRequest(authorizeParams(clientId))).toHaveProperty("refused");
  });

  it.each([
    ["invalid_request", { code_challenge: undefined }],
    ["invalid_request", { code_challenge_method: "plain" }],
    ["invalid_request", { code_challenge_method: undefined }],
    ["unsupported_response_type", { response_type: "token" }],
    ["invalid_target", { resource: "https://other.example.test/mcp" }],
    ["invalid_scope", { scope: "read admin" }],
  ])("tells the app about %s (%o)", async (error, extra) => {
    const clientId = (await registerApp()).body.client_id;
    const result = await readAuthorizeRequest(authorizeParams(clientId, extra));
    const back = new URL("redirect" in result ? result.redirect : "about:blank");
    expect(back.origin + back.pathname).toBe(CALLBACK);
    expect(Object.fromEntries(back.searchParams)).toMatchObject({ error, state: "a state", iss: APP });
  });

  it("cleans the name that's shown, and stops a flood of registrations for a day", async () => {
    expect((await registerApp({ client_name: "  Cla‮ude\n" })).body.client_name).toBe("Claude");
    expect((await registerApp({ client_name: undefined })).body.client_name).toBe("Unnamed app");
    await connect();
    for (let i = 0; i < 48; i++) expect((await registerApp()).status).toBe(201);
    expect((await registerApp()).status).toBe(503);
    wait(DAY + MINUTE);
    expect((await registerApp()).status).toBe(201);
    // The connected app is still known, the unused ones are gone.
    expect(getDb().select().from(oauthClients).all()).toHaveLength(2);
  });
});

describe("apps that describe themselves", () => {
  const description = { client_id: DOCUMENT, client_name: "Claude", redirect_uris: [CALLBACK], token_endpoint_auth_method: "none" };
  const serve = (body: unknown, status = 200) => {
    const fetched = vi.fn<typeof fetch>(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
    vi.stubGlobal("fetch", fetched);
    return fetched;
  };

  it("fetches the document, connects, and doesn't fetch it again at once", async () => {
    const fetched = serve(description);
    const request = await consent(authorizeParams(DOCUMENT));
    expect(request.clientName).toBe("Claude");
    await consent(authorizeParams(DOCUMENT));
    expect(fetched).toHaveBeenCalledOnce();
    expect(fetched.mock.calls[0][1]).toMatchObject({ redirect: "error" });

    const code = new URL(approve(request, "write")).searchParams.get("code")!;
    const { status, body } = await swap({ clientId: DOCUMENT, code });
    expect(status).toBe(200);
    expect(await mcpStatus(body.access_token)).toBe(200);

    wait(6 * MINUTE);
    serve({ ...description, client_name: "Claude again" });
    expect((await consent(authorizeParams(DOCUMENT))).clientName).toBe("Claude again");
    expect(await mcpStatus(body.access_token)).toBe(200);
  });

  it.each([
    "https://evil.example.test/client",
    "https://claude.ai/",
    "https://claude.ai:8443/client",
    "https://user@claude.ai/client",
    "https://claude.ai@internal.example.test/client",
    `https://claude.ai/${"a".repeat(500)}`,
  ])("never fetches %s", async (id) => {
    const fetched = serve({ ...description, client_id: id });
    expect(await readAuthorizeRequest(authorizeParams(id))).toHaveProperty("refused");
    expect(fetched).not.toHaveBeenCalled();
  });

  it.each([
    ["names another app", { ...description, client_id: `${DOCUMENT}2` }],
    ["has no name", { ...description, client_name: undefined }],
    ["wants to use a secret", { ...description, token_endpoint_auth_method: "client_secret_post" }],
    ["isn't JSON", "<html>"],
    ["is too long", { ...description, client_uri: "x".repeat(30_000) }],
  ])("refuses a document that %s", async (_, body) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    serve(body);
    expect(await readAuthorizeRequest(authorizeParams(DOCUMENT))).toHaveProperty("refused");
  });

  it("refuses when the document can't be had, or lists another address", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    serve(description, 500);
    expect(await readAuthorizeRequest(authorizeParams(DOCUMENT))).toHaveProperty("refused");
    serve({ ...description, redirect_uris: ["https://evil.example.test/callback"] });
    expect(await readAuthorizeRequest(authorizeParams(DOCUMENT))).toHaveProperty("refused");
    expect(await readAuthorizeRequest(authorizeParams(DOCUMENT, { redirect_uri: "https://evil.example.test/callback" }))).toHaveProperty("refused");
  });
});

describe("scope", () => {
  it("a read connection only sees the read tools and stays that way", async () => {
    const { clientId, access, refresh: refreshToken } = await connect("read");
    for (const raw of [access, (await refresh(clientId, refreshToken, { scope: "read write" })).body.access_token]) {
      const { tools } = await (await mcpClient(raw)).listTools();
      expect(tools.map((tool) => tool.name)).toContain("get_today");
      expect(tools.map((tool) => tool.name)).not.toContain("add_task");
    }
  });

  it("never gives more than the app asked for", async () => {
    const grant = await getCode("write", { scope: "read" });
    expect((await swap(grant)).body.scope).toBe("read");
    expect(listTokens()[0].scope).toBe("read");
  });

  it("its tokens are for /mcp only", async () => {
    const { access, refresh: refreshToken } = await connect();
    expect((await rest("GET", "/today", { token: access })).status).toBe(401);
    expect(await mcpStatus(refreshToken)).toBe(401);
  });
});

describe("codes", () => {
  it.each([
    ["the wrong verifier", { code_verifier: "x".repeat(43) }],
    ["another address", { redirect_uri: "https://claude.ai/other" }],
    ["a made-up code", { code: "hoc_nope" }],
  ])("refuses %s", async (_, extra) => {
    expect(await swap(await getCode(), extra)).toMatchObject({ status: 400, body: { error: "invalid_grant" } });
    expect(listTokens()).toHaveLength(0);
  });

  it("refuses a missing verifier, another app, another resource and an old code", async () => {
    const grant = await getCode();
    const other = (await registerApp()).body.client_id;
    expect((await form(token, { grant_type: "authorization_code", client_id: grant.clientId, code: grant.code })).body.error).toBe("invalid_grant");
    expect((await swap({ ...grant, clientId: other })).body.error).toBe("invalid_grant");
    expect((await swap(grant, { resource: "https://other.example.test/mcp" })).body.error).toBe("invalid_target");
    expect(await swap({ ...grant, clientId: "unknown" })).toMatchObject({ status: 401, body: { error: "invalid_client" } });
    wait(3 * MINUTE);
    expect((await swap(grant)).body.error).toBe("invalid_grant");
  });

  it("a code used twice ends the connection it made", async () => {
    const grant = await getCode();
    const { body } = await swap(grant);
    expect((await swap(grant)).body.error).toBe("invalid_grant");
    expect(await mcpStatus(body.access_token)).toBe(401);
    expect(listTokens()).toHaveLength(0);
  });
});

describe("refreshing and ending", () => {
  it("allows a quick repeat, but a refresh token used again later ends the connection", async () => {
    const { clientId, refresh: old } = await connect();
    const next = (await refresh(clientId, old)).body;
    wait(30_000);
    expect((await refresh(clientId, old)).status).toBe(200);
    wait(2 * MINUTE);
    expect((await refresh(clientId, old)).body.error).toBe("invalid_grant");
    expect(await mcpStatus(next.access_token)).toBe(401);
    expect((await refresh(clientId, next.refresh_token)).body.error).toBe("invalid_grant");
  });

  it("only the app it belongs to can refresh or revoke", async () => {
    const { access, refresh: refreshToken } = await connect();
    const other = (await registerApp()).body.client_id;
    expect((await refresh(other, refreshToken)).body.error).toBe("invalid_grant");
    expect((await form(revoke, { token: refreshToken, client_id: other })).status).toBe(200);
    expect(await mcpStatus(access)).toBe(200);
  });

  it("revoking in Settings ends it at once", async () => {
    const { clientId, access, refresh: refreshToken } = await connect();
    revokeToken(listTokens()[0].id);
    expect(await mcpStatus(access)).toBe(401);
    expect((await refresh(clientId, refreshToken)).body.error).toBe("invalid_grant");
  });

  it("connecting the same app again replaces the connection", async () => {
    const { clientId, access } = await connect();
    const code = new URL(approve(await consent(authorizeParams(clientId)), "read")).searchParams.get("code")!;
    await swap({ clientId, code });
    expect(await mcpStatus(access)).toBe(401);
    expect(listTokens()).toMatchObject([{ name: "Claude", scope: "read" }]);
  });

  it("a connection left alone for 30 days ends, and personal tokens don't", async () => {
    newToken("read", "Widget");
    const { clientId, refresh: refreshToken } = await connect();
    wait(29 * DAY);
    tidyConnections();
    expect(listTokens()).toHaveLength(2);
    wait(2 * DAY);
    tidyConnections();
    expect(listTokens()).toMatchObject([{ name: "Widget", signedIn: false }]);
    expect((await refresh(clientId, refreshToken)).body.error).toBe("invalid_grant");
    expect(getDb().select().from(oauthTokens).all()).toHaveLength(0);
  });
});

describe("badly formed requests", () => {
  it("answers in the words of the specs", async () => {
    expect((await post(register, "not json")).body.error).toBe("invalid_client_metadata");
    expect((await post(register, JSON.stringify({ redirect_uris: [] }))).body.error).toBe("invalid_client_metadata");
    expect((await post(token, "grant_type=refresh_token&grant_type=refresh_token")).body.error).toBe("invalid_request");
    expect((await post(token, "a".repeat(30_000))).body.error).toBe("invalid_request");
    expect((await form(token, {})).body.error).toBe("invalid_request");
    const clientId = (await registerApp()).body.client_id;
    expect((await form(token, { grant_type: "password", client_id: clientId })).body.error).toBe("unsupported_grant_type");
    expect((await form(token, { grant_type: "toString", client_id: clientId })).body.error).toBe("unsupported_grant_type");
    expect((await form(revoke, {})).body.error).toBe("invalid_request");
    expect((await form(revoke, { token: "unknown" })).status).toBe(200);
  });
});
