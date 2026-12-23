// What the four routes of the Chrome extension share. Their answers are the old journal's, word for word,
// because the extension reads them: { error: "unauthorized" } for any token that doesn't work, and so on.
import type { z } from "zod";
import type { ApiToken } from "@/db/schema";
import { retryAfter } from "@/server/auth/api-token";
import { reportError } from "@/server/report-error";
import { recordActivity } from "@/server/services/activity";
import { ServiceError } from "@/server/services/errors";
import { verifyExtensionToken } from "@/server/services/tokens";

export const answer = (body: unknown, status = 200, headers?: HeadersInit) => Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });

/** Checks the token, then answers. Nothing about why a token was refused is ever said. */
export async function forExtension(request: Request, handle: (token: ApiToken) => Response | Promise<Response>): Promise<Response> {
  const [, raw] = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "") ?? [];
  const token = raw ? verifyExtensionToken(raw) : null;
  if (!token) return answer({ error: "unauthorized" }, 401);
  const wait = retryAfter(token.id, Date.now());
  if (wait > 0) return answer({ error: "rate_limited" }, 429, { "Retry-After": String(wait) });
  try {
    return await handle(token);
  } catch (error) {
    if (error instanceof ServiceError) return answer({ error: "invalid", issues: [{ path: "", message: error.message }] }, 400);
    reportError("[extension] request failed", error);
    return answer({ error: "internal" }, 500);
  }
}

/** The body if it fits the schema, else what to answer. One wrong item refuses the whole batch. */
export async function readBody<S extends z.ZodType>(request: Request, schema: S): Promise<{ data: z.output<S> } | { refused: Response }> {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (parsed.success) return { data: parsed.data };
  const issues = parsed.error.issues.slice(0, 20).map(({ path, message }) => ({ path: path.join("."), message }));
  return { refused: answer({ error: "invalid", issues }, 400) };
}

export function logExtension(token: ApiToken, action: string, summary: string): void {
  recordActivity({ source: "api", tokenId: token.id, action, entity: "solana", entityId: null, summary });
}
