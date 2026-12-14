// Signing in to connect an app such as Claude to /mcp: OAuth 2.1 for one user. Claude says who it
// is, sends the user here to agree, and swaps the code it gets back for short-lived tokens.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq, gt, inArray, isNotNull, isNull, lt, notInArray } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { apiTokens, oauthClients, oauthCodes, oauthTokens, type ApiToken } from "@/db/schema";
import { env } from "@/server/env";
import type { TokenScope } from "./tokens";

const CODE_TTL_MS = 2 * 60_000;
const ACCESS_TTL_MS = 60 * 60_000;
const REFRESH_TTL_MS = 30 * 86_400_000;
/** A reply can get lost, or two refreshes cross. A refresh token used twice this quickly isn't theft. */
const REFRESH_GRACE_MS = 60_000;
/** An app that registered but never connected is forgotten after this. */
const UNUSED_CLIENT_TTL_MS = 86_400_000;
const MAX_UNUSED_CLIENTS = 50;
const LAST_USED_STEP_MS = 60_000;
const METADATA_TIMEOUT_MS = 5_000;
const MAX_METADATA_CHARS = 20_000;
/** How long an app's own description is trusted before it's fetched again. */
const METADATA_TTL_MS = 5 * 60_000;

type ErrorCode =
  | "invalid_request"
  | "invalid_client"
  | "invalid_grant"
  | "invalid_scope"
  | "invalid_target"
  | "invalid_redirect_uri"
  | "invalid_client_metadata"
  | "unsupported_grant_type"
  | "unsupported_response_type"
  | "temporarily_unavailable";

/** A problem in the words of the OAuth specs. The app that asked reads it, not the user. */
export class OAuthError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "OAuthError";
  }
}

const hash = (secret: string) => createHash("sha256").update(secret).digest("hex");
const newSecret = (prefix: string) => `${prefix}_${randomBytes(32).toString("base64url")}`;

export const issuer = () => new URL(env.appUrl).origin;
export const mcpUrl = () => new URL("/mcp", env.appUrl).href;
export const resourceMetadataUrl = () => new URL("/.well-known/oauth-protected-resource/mcp", env.appUrl).href;

/** What a scope allows, in the words tokens use: writing includes reading. */
const scopeText = (scope: TokenScope) => (scope === "write" ? "read write" : "read");
export const ALL_SCOPES = scopeText("write");

export function resourceMetadata() {
  return {
    resource: mcpUrl(),
    authorization_servers: [issuer()],
    scopes_supported: ["read", "write"],
    bearer_methods_supported: ["header"],
    resource_name: "Habit",
  };
}

export function serverMetadata() {
  const at = (path: string) => new URL(path, env.appUrl).href;
  return {
    issuer: issuer(),
    authorization_endpoint: at("/oauth/authorize"),
    token_endpoint: at("/oauth/token"),
    client_id_metadata_document_supported: true,
    registration_endpoint: at("/oauth/register"),
    revocation_endpoint: at("/oauth/revoke"),
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    scopes_supported: ["read", "write", "offline_access"],
    authorization_response_iss_parameter_supported: true,
  };
}

function isAllowedAddress(address: string): boolean {
  const url = URL.parse(address);
  return (
    url !== null &&
    url.protocol === "https:" &&
    env.oauthRedirectHosts.includes(url.host) &&
    url.username === "" &&
    url.password === "" &&
    !address.includes("#")
  );
}

/** Control and direction characters could make the name on the consent page read as something else. */
const cleanName = (name = "") => name.replace(/[\p{Cc}\p{Cf}]/gu, "").trim().slice(0, 60) || "Unnamed app";

const registration = z.object({
  client_name: z.string().trim().max(200).optional(),
  redirect_uris: z.array(z.string().max(500)).min(1).max(5),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
});

/**
 * Dynamic client registration (RFC 7591), for apps that don't publish a description of themselves.
 * Anyone can call it, but only for addresses that belong to allowed hosts.
 */
export function registerClient(input: unknown) {
  const parsed = registration.safeParse(input);
  if (!parsed.success) throw new OAuthError("invalid_client_metadata", "redirect_uris is missing or not valid.");
  const { client_name: name, redirect_uris: redirectUris, grant_types: grants, response_types: responses } = parsed.data;
  if (!redirectUris.every(isAllowedAddress)) throw new OAuthError("invalid_redirect_uri", "That redirect URI isn't allowed here.");
  if (grants && !grants.includes("authorization_code")) throw new OAuthError("invalid_client_metadata", "Only authorization_code is supported.");
  if (responses && !responses.includes("code")) throw new OAuthError("invalid_client_metadata", "Only the code response type is supported.");

  const db = getDb();
  const connected = db.select({ id: apiTokens.clientId }).from(apiTokens).where(isNotNull(apiTokens.clientId));
  const unused = notInArray(oauthClients.id, connected);
  db.delete(oauthClients).where(and(lt(oauthClients.createdAt, new Date(Date.now() - UNUSED_CLIENT_TTL_MS)), unused)).run();
  if (db.select({ id: oauthClients.id }).from(oauthClients).where(unused).all().length >= MAX_UNUSED_CLIENTS) throw new OAuthError("temporarily_unavailable", "Too many registrations. Try again tomorrow.");

  const client = db
    .insert(oauthClients)
    .values({ id: randomBytes(16).toString("base64url"), name: cleanName(name), redirectUris, createdAt: new Date() })
    .returning()
    .get();
  return {
    client_id: client.id,
    client_id_issued_at: Math.floor(client.createdAt.getTime() / 1000),
    client_name: client.name,
    redirect_uris: client.redirectUris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  };
}

type Client = typeof oauthClients.$inferSelect;

const globalForClients = globalThis as unknown as { oauthClientsFetched?: Map<string, number> };
const fetchedAt = (globalForClients.oauthClientsFetched ??= new Map<string, number>());

const findClient = (id: string) => getDb().select().from(oauthClients).where(eq(oauthClients.id, id)).get();

/**
 * The app behind a client ID. Claude's is the address of a document that describes it (a client ID
 * metadata document), which is only ever fetched from the allowed hosts.
 */
async function resolveClient(id: string): Promise<Client | undefined> {
  if (!id.startsWith("https://")) return findClient(id);
  if (id.length > 500 || !isAllowedAddress(id) || new URL(id).pathname === "/") return undefined;
  if (Date.now() - (fetchedAt.get(id) ?? 0) < METADATA_TTL_MS) {
    const known = findClient(id);
    if (known) return known;
  }

  const document = await fetchMetadata(id);
  const parsed = registration
    .extend({ client_id: z.literal(id), client_name: z.string().max(200), token_endpoint_auth_method: z.literal("none").optional() })
    .safeParse(document);
  if (!parsed.success) return undefined;
  const values = { name: cleanName(parsed.data.client_name), redirectUris: parsed.data.redirect_uris, createdAt: new Date() };
  const client = getDb().insert(oauthClients).values({ id, ...values }).onConflictDoUpdate({ target: oauthClients.id, set: values }).returning().get();
  fetchedAt.set(id, Date.now());
  return client;
}

/** null when it can't be had. A redirect could lead to a host that isn't allowed, so it isn't followed. */
async function fetchMetadata(address: string): Promise<unknown> {
  try {
    const response = await fetch(address, {
      redirect: "error",
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(METADATA_TIMEOUT_MS),
    });
    const text = await response.text();
    if (!response.ok || text.length > MAX_METADATA_CHARS) throw new Error(`status ${response.status}, ${text.length} characters`);
    return JSON.parse(text);
  } catch (error) {
    console.error(`[oauth] no client metadata from ${address}`, error);
    return null;
  }
}

export type AuthorizeParams = Record<string, string | undefined>;
export type ConsentRequest = {
  clientId: string;
  clientName: string;
  redirectUri: string;
  redirectHost: string;
  /** The most the app may be given. The user can give less. */
  scope: TokenScope;
  codeChallenge: string;
  state?: string;
};

/** The address to send the browser back to, with the answer in it. */
function backTo({ redirectUri, state }: Pick<ConsentRequest, "redirectUri" | "state">, answer: Record<string, string>): string {
  const url = new URL(redirectUri);
  for (const [key, value] of Object.entries(answer)) url.searchParams.set(key, value);
  if (state !== undefined) url.searchParams.set("state", state);
  url.searchParams.set("iss", issuer());
  return url.href;
}

/**
 * Checks what an app asks for. An unknown app or address is for the user to see and never goes
 * back there (`refused`); any other mistake is the app's to hear about (`redirect`).
 */
export async function readAuthorizeRequest(
  params: AuthorizeParams,
): Promise<{ request: ConsentRequest } | { refused: string } | { redirect: string }> {
  const client = params.client_id && (await resolveClient(params.client_id));
  if (!client) return { refused: "Habit couldn't check which app this is. Go back to the app, remove Habit there and connect it again." };
  const redirectUri = params.redirect_uri ?? (client.redirectUris.length === 1 ? client.redirectUris[0] : undefined);
  // The allowlist is checked again, because it can have changed since the app registered.
  if (!redirectUri || !client.redirectUris.includes(redirectUri) || !isAllowedAddress(redirectUri)) {
    return { refused: `${client.name} asked to send you to an address that isn't allowed.` };
  }

  const back = { redirectUri, state: params.state };
  const wrong = (error: ErrorCode, description: string) => ({ redirect: backTo(back, { error, error_description: description }) });
  if (params.response_type !== "code") return wrong("unsupported_response_type", "Use response_type=code.");
  if (params.code_challenge_method !== "S256" || !/^[\w-]{43}$/.test(params.code_challenge ?? "")) {
    return wrong("invalid_request", "PKCE with S256 is required.");
  }
  if (!isThisServer(params.resource)) return wrong("invalid_target", `The resource has to be ${mcpUrl()}.`);
  const asked = (params.scope ?? ALL_SCOPES).split(" ").filter((scope) => scope && scope !== "offline_access");
  if (asked.some((scope) => scope !== "read" && scope !== "write")) return wrong("invalid_scope", "Use read and write.");

  return {
    request: {
      ...back,
      clientId: client.id,
      clientName: client.name,
      redirectHost: new URL(redirectUri).host,
      scope: asked.length === 0 || asked.includes("write") ? "write" : "read",
      codeChallenge: params.code_challenge!,
    },
  };
}

/** Tokens are only for /mcp. Naming nothing means that too. */
function isThisServer(resource: string | undefined): boolean {
  return resource === undefined || resource.replace(/\/$/, "") === mcpUrl();
}

/** The user agreed: where to send them, with a code the app can swap for tokens. */
export function approve(request: ConsentRequest, scope: TokenScope): string {
  const code = newSecret("hoc");
  getDb()
    .insert(oauthCodes)
    .values({
      hash: hash(code),
      clientId: request.clientId,
      redirectUri: request.redirectUri,
      codeChallenge: request.codeChallenge,
      scope: request.scope === "write" ? scope : "read",
      expiresAt: new Date(Date.now() + CODE_TTL_MS),
    })
    .run();
  return backTo(request, { code });
}

export function refuse(request: ConsentRequest): string {
  return backTo(request, { error: "access_denied", error_description: "The user said no." });
}

type TokenResponse = { access_token: string; token_type: "Bearer"; expires_in: number; refresh_token: string; scope: string };

function issueTokens(connection: ApiToken): TokenResponse {
  const access = newSecret("hoa");
  const refresh = newSecret("hor");
  const now = Date.now();
  getDb()
    .insert(oauthTokens)
    .values([
      { hash: hash(access), connectionId: connection.id, kind: "access", expiresAt: new Date(now + ACCESS_TTL_MS) },
      { hash: hash(refresh), connectionId: connection.id, kind: "refresh", expiresAt: new Date(now + REFRESH_TTL_MS) },
    ])
    .run();
  return {
    access_token: access,
    token_type: "Bearer",
    expires_in: ACCESS_TTL_MS / 1000,
    refresh_token: refresh,
    scope: scopeText(connection.scope as TokenScope),
  };
}

function endConnections(ids: number[]): void {
  if (ids.length === 0) return;
  const db = getDb();
  db.delete(oauthTokens).where(inArray(oauthTokens.connectionId, ids)).run();
  db.update(apiTokens)
    .set({ revokedAt: new Date() })
    .where(and(inArray(apiTokens.id, ids), isNull(apiTokens.revokedAt)))
    .run();
}

/** Forgets codes and tokens that ran out, and ends connections that have none left to come back with. */
export function tidyConnections(): void {
  const db = getDb();
  const now = new Date();
  db.delete(oauthCodes).where(lt(oauthCodes.expiresAt, now)).run();
  db.delete(oauthTokens).where(lt(oauthTokens.expiresAt, now)).run();
  const alive = db.select({ id: oauthTokens.connectionId }).from(oauthTokens).where(eq(oauthTokens.kind, "refresh"));
  const dead = db
    .select({ id: apiTokens.id })
    .from(apiTokens)
    .where(and(isNotNull(apiTokens.clientId), isNull(apiTokens.revokedAt), notInArray(apiTokens.id, alive)))
    .all();
  endConnections(dead.map(({ id }) => id));
}

const deadGrant = (what: string) => new OAuthError("invalid_grant", `The ${what} is wrong, used or has run out.`);

/** Answers the token endpoint. */
export function exchange(params: AuthorizeParams): TokenResponse {
  if (!isThisServer(params.resource)) throw new OAuthError("invalid_target", `The resource has to be ${mcpUrl()}.`);
  if (!params.client_id) throw new OAuthError("invalid_request", "client_id is missing.");
  const client = findClient(params.client_id);
  if (!client) throw new OAuthError("invalid_client", "Unknown client.");

  const grantType = params.grant_type;
  if (grantType !== "authorization_code" && grantType !== "refresh_token") {
    throw new OAuthError("unsupported_grant_type", "Use authorization_code or refresh_token.");
  }
  const take = grantType === "authorization_code" ? takeCode : takeRefreshToken;
  tidyConnections();
  // The connection is ended before the error goes out, so the transaction has to finish first.
  const tokens = getDb().transaction(() => take(client, params));
  if (tokens instanceof OAuthError) throw tokens;
  return tokens;
}

function takeCode(client: Client, params: AuthorizeParams): TokenResponse | OAuthError {
  const db = getDb();
  const code = params.code && db.select().from(oauthCodes).where(eq(oauthCodes.hash, hash(params.code))).get();
  if (!code || code.clientId !== client.id) return deadGrant("code");
  if (code.connectionId !== null) {
    // Someone has this code as well as the app: neither should keep access.
    endConnections([code.connectionId]);
    return deadGrant("code");
  }
  if (params.redirect_uri !== undefined && params.redirect_uri !== code.redirectUri) return deadGrant("code");
  const challenge = createHash("sha256").update(params.code_verifier ?? "").digest("base64url");
  if (!timingSafeEqual(Buffer.from(challenge), Buffer.from(code.codeChallenge))) return deadGrant("code verifier");

  // Connecting again replaces the earlier connection of the same app.
  const earlier = db.select({ id: apiTokens.id }).from(apiTokens).where(and(eq(apiTokens.clientId, client.id), isNull(apiTokens.revokedAt))).all();
  endConnections(earlier.map(({ id }) => id));
  const connection = db
    .insert(apiTokens)
    .values({ name: client.name, scope: code.scope, clientId: client.id, tokenHash: hash(newSecret("unused")) })
    .returning()
    .get();
  db.update(oauthCodes).set({ connectionId: connection.id }).where(eq(oauthCodes.hash, code.hash)).run();
  return issueTokens(connection);
}

function takeRefreshToken(client: Client, params: AuthorizeParams): TokenResponse | OAuthError {
  const db = getDb();
  const found = params.refresh_token
    ? db
        .select({ token: oauthTokens, connection: apiTokens })
        .from(oauthTokens)
        .innerJoin(apiTokens, eq(apiTokens.id, oauthTokens.connectionId))
        .where(and(eq(oauthTokens.hash, hash(params.refresh_token)), eq(oauthTokens.kind, "refresh"), isNull(apiTokens.revokedAt)))
        .get()
    : undefined;
  if (!found || found.connection.clientId !== client.id) return deadGrant("refresh token");
  const { token, connection } = found;
  if (token.usedAt && Date.now() - token.usedAt.getTime() > REFRESH_GRACE_MS) {
    endConnections([connection.id]);
    return deadGrant("refresh token");
  }
  if (!token.usedAt) db.update(oauthTokens).set({ usedAt: new Date() }).where(eq(oauthTokens.hash, token.hash)).run();
  return issueTokens(connection);
}

/** Ends the connection a token belongs to. An unknown token is fine (RFC 7009). */
export function revokeConnection(params: AuthorizeParams): void {
  if (!params.token) throw new OAuthError("invalid_request", "token is missing.");
  const found = getDb()
    .select({ id: apiTokens.id, clientId: apiTokens.clientId })
    .from(oauthTokens)
    .innerJoin(apiTokens, eq(apiTokens.id, oauthTokens.connectionId))
    .where(eq(oauthTokens.hash, hash(params.token)))
    .get();
  if (found && (params.client_id === undefined || params.client_id === found.clientId)) endConnections([found.id]);
}

/** The connection an access token belongs to, or null. Records that it was used. */
export function verifyAccessToken(token: string, now = new Date()): ApiToken | null {
  if (!token.startsWith("hoa_")) return null;
  const db = getDb();
  const row = db
    .select({ connection: apiTokens })
    .from(oauthTokens)
    .innerJoin(apiTokens, eq(apiTokens.id, oauthTokens.connectionId))
    .where(and(eq(oauthTokens.hash, hash(token)), eq(oauthTokens.kind, "access"), gt(oauthTokens.expiresAt, now), isNull(apiTokens.revokedAt)))
    .get()?.connection;
  if (!row) return null;
  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() >= LAST_USED_STEP_MS) {
    db.update(apiTokens).set({ lastUsedAt: now }).where(eq(apiTokens.id, row.id)).run();
  }
  return row;
}
