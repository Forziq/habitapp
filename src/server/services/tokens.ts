import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { and, desc, eq, inArray, isNotNull, isNull, type SQL } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { apiTokens, type ApiToken } from "@/db/schema";
import { notFound, parseInput } from "./errors";

const API_SCOPES = ["read", "write"] as const;
export type TokenScope = (typeof API_SCOPES)[number];
export type TokenItem = {
  id: number;
  name: string;
  scope: TokenScope;
  /** Made by signing in from an app such as Claude, rather than by hand. */
  signedIn: boolean;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
};

/** A password for Apple Reminders, or a token for the Chrome extension. */
export type AppPasswordItem = Pick<TokenItem, "id" | "name" | "createdAt" | "lastUsedAt">;

const TOKEN_PREFIX = "habit_";
const WIDGET_PREFIX = "countdowns_";
const MT5_PREFIX = "mt5_";
// No look-alikes (0 O, 1 l I), because it may have to be typed by hand.
const PASSWORD_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const PASSWORD_GROUPS = 5;
const PASSWORD_GROUP_LENGTH = 4;
/** last_used_at is only written this often, so a burst of requests isn't a burst of writes. */
const LAST_USED_STEP_MS = 60_000;

const tokenInput = z.object({
  name: z.string().trim().min(1, "Give the token a name.").max(60),
  scope: z.enum(["read", "write"]),
});

const passwordName = z.string().trim().min(1, "Say which device it's for.").max(60);

export type TokenInput = z.input<typeof tokenInput>;

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Returns the raw token. It can't be shown again: only its hash is stored. */
export function createToken(input: TokenInput): { token: string } {
  const values = parseInput(tokenInput, input);
  const token = TOKEN_PREFIX + randomBytes(32).toString("base64url");
  getDb().insert(apiTokens).values({ ...values, tokenHash: hashToken(token) }).run();
  return { token };
}

/** Returns the app password, which like a token is shown once. About 99 bits, so a plain hash is enough. */
export function createAppPassword(name: string): { password: string } {
  const value = parseInput(passwordName, name);
  const group = () => Array.from({ length: PASSWORD_GROUP_LENGTH }, () => PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)]).join("");
  const password = Array.from({ length: PASSWORD_GROUPS }, group).join("-");
  getDb().insert(apiTokens).values({ name: value, scope: "caldav", tokenHash: hashToken(password) }).run();
  return { password };
}

/** Exactly 32 random bytes and no prefix: the extension checks a token's shape before it sends it. */
export function createExtensionToken(): { token: string } {
  const token = randomBytes(32).toString("base64url");
  getDb().insert(apiTokens).values({ name: "Chrome extension", scope: "extension", tokenHash: hashToken(token) }).run();
  return { token };
}

/** For the countdown widget: it reads the countdowns and nothing else, so it can stand in the script. */
export function createWidgetToken(): { token: string } {
  const token = WIDGET_PREFIX + randomBytes(32).toString("base64url");
  getDb().insert(apiTokens).values({ name: "Countdown widget", scope: "countdowns", tokenHash: hashToken(token) }).run();
  return { token };
}

/** For MetaTrader 5: it can send closed trades and nothing else. */
export function createMt5Token(): { token: string } {
  const token = MT5_PREFIX + randomBytes(32).toString("base64url");
  getDb().insert(apiTokens).values({ name: "MetaTrader 5", scope: "metatrader", tokenHash: hashToken(token) }).run();
  return { token };
}

/** App passwords that still work, newest first. */
export function listAppPasswords(): AppPasswordItem[] {
  return workingOnes("caldav");
}

export function listExtensionTokens(): AppPasswordItem[] {
  return workingOnes("extension");
}

/** Those in a countdown widget's script. */
export function listWidgetTokens(): AppPasswordItem[] {
  return workingOnes("countdowns");
}

export function listMt5Tokens(): AppPasswordItem[] {
  return workingOnes("metatrader");
}

function workingOnes(scope: "caldav" | "extension" | "countdowns" | "metatrader"): AppPasswordItem[] {
  return getDb()
    .select()
    .from(apiTokens)
    .where(and(eq(apiTokens.scope, scope), isNull(apiTokens.revokedAt)))
    .orderBy(desc(apiTokens.id))
    .all()
    .map(({ id, name, createdAt, lastUsedAt }) => ({
      id,
      name,
      createdAt: createdAt.toISOString(),
      lastUsedAt: lastUsedAt?.toISOString() ?? null,
    }));
}

function selectTokens(where: SQL): TokenItem[] {
  return getDb()
    .select()
    .from(apiTokens)
    .where(and(where, inArray(apiTokens.scope, API_SCOPES)))
    .orderBy(desc(apiTokens.id))
    .all()
    .map((t) => ({
      id: t.id,
      name: t.name,
      scope: t.scope as TokenScope,
      signedIn: t.clientId !== null,
      createdAt: t.createdAt.toISOString(),
      lastUsedAt: t.lastUsedAt?.toISOString() ?? null,
      revokedAt: t.revokedAt?.toISOString() ?? null,
    }));
}

/** Tokens that still work, newest first. */
export function listTokens(): TokenItem[] {
  return selectTokens(isNull(apiTokens.revokedAt));
}

export function listRevokedTokens(): TokenItem[] {
  return selectTokens(isNotNull(apiTokens.revokedAt));
}

/** The row stays, so past activity keeps the token's name. */
export function revokeToken(tokenId: number): void {
  const result = getDb()
    .update(apiTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiTokens.id, tokenId), isNull(apiTokens.revokedAt)))
    .run();
  if (result.changes === 0) throw notFound("Unknown token.");
}

/** The working row for a raw API token, or null. Records that it was used. */
export function verifyToken(token: string, now = new Date()): ApiToken | null {
  return token.startsWith(TOKEN_PREFIX) ? verify(token, inArray(apiTokens.scope, API_SCOPES), now) : null;
}

/** The same for an app password. */
export function verifyAppPassword(password: string, now = new Date()): ApiToken | null {
  return password === "" ? null : verify(password, eq(apiTokens.scope, "caldav"), now);
}

/** The same for the Chrome extension's token. */
export function verifyExtensionToken(token: string, now = new Date()): ApiToken | null {
  return /^[A-Za-z0-9_-]{43}$/.test(token) ? verify(token, eq(apiTokens.scope, "extension"), now) : null;
}

/** The same for a countdown widget's. */
export function verifyWidgetToken(token: string, now = new Date()): ApiToken | null {
  return token.startsWith(WIDGET_PREFIX) ? verify(token, eq(apiTokens.scope, "countdowns"), now) : null;
}

/** The same for MetaTrader's. */
export function verifyMt5Token(token: string, now = new Date()): ApiToken | null {
  return token.startsWith(MT5_PREFIX) ? verify(token, eq(apiTokens.scope, "metatrader"), now) : null;
}

function verify(secret: string, kind: SQL, now: Date): ApiToken | null {
  const db = getDb();
  const hash = hashToken(secret);
  const row = db
    .select()
    .from(apiTokens)
    .where(and(eq(apiTokens.tokenHash, hash), kind, isNull(apiTokens.revokedAt)))
    .get();
  if (!row || !timingSafeEqual(Buffer.from(row.tokenHash), Buffer.from(hash))) return null;
  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() >= LAST_USED_STEP_MS) {
    db.update(apiTokens).set({ lastUsedAt: now }).where(eq(apiTokens.id, row.id)).run();
  }
  return row;
}
