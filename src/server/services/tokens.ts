import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, isNotNull, isNull, type SQL } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { apiTokens, type ApiToken } from "@/db/schema";
import { notFound, parseInput } from "./errors";

export type TokenScope = ApiToken["scope"];
export type TokenItem = {
  id: number;
  name: string;
  scope: TokenScope;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
};

const TOKEN_PREFIX = "habit_";
/** last_used_at is only written this often, so a burst of requests isn't a burst of writes. */
const LAST_USED_STEP_MS = 60_000;

const tokenInput = z.object({
  name: z.string().trim().min(1, "Give the token a name.").max(60),
  scope: z.enum(["read", "write"]),
});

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

function selectTokens(where: SQL): TokenItem[] {
  return getDb()
    .select()
    .from(apiTokens)
    .where(where)
    .orderBy(desc(apiTokens.id))
    .all()
    .map((t) => ({
      id: t.id,
      name: t.name,
      scope: t.scope,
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

/** The working token row for a raw token, or null. Records that it was used. */
export function verifyToken(token: string, now = new Date()): ApiToken | null {
  if (!token.startsWith(TOKEN_PREFIX)) return null;
  const db = getDb();
  const row = db
    .select()
    .from(apiTokens)
    .where(and(eq(apiTokens.tokenHash, hashToken(token)), isNull(apiTokens.revokedAt)))
    .get();
  if (!row) return null;
  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() >= LAST_USED_STEP_MS) {
    db.update(apiTokens).set({ lastUsedAt: now }).where(eq(apiTokens.id, row.id)).run();
  }
  return row;
}
