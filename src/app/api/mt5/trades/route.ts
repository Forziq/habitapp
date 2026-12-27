import { answer, readBody } from "@/server/api/extension";
import { retryAfter } from "@/server/auth/api-token";
import { env } from "@/server/env";
import { reportError } from "@/server/report-error";
import { recordActivity } from "@/server/services/activity";
import { mt5Batch, takeMt5Trades } from "@/server/services/mt5";
import { verifyMt5Token } from "@/server/services/tokens";

/** Closed trades from MetaTrader 5, up to 50 at a time. Its token opens this and nothing else. */
export async function POST(request: Request) {
  const [, raw] = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "") ?? [];
  const token = raw && !env.demo ? verifyMt5Token(raw) : null;
  if (!token) return answer({ error: "unauthorized" }, 401);
  const wait = retryAfter(token.id, Date.now());
  if (wait > 0) return answer({ error: "rate_limited" }, 429, { "Retry-After": String(wait) });
  try {
    const body = await readBody(request, mt5Batch);
    if ("refused" in body) return body.refused;
    const result = takeMt5Trades(body.data);
    const saved = result.added + result.filled;
    if (saved > 0) recordActivity({ source: "api", tokenId: token.id, action: "import", entity: "trade", entityId: null, summary: `MetaTrader sent ${saved} ${saved === 1 ? "trade" : "trades"}` });
    return answer(result);
  } catch (error) {
    reportError("[mt5] saving trades failed", error);
    return answer({ error: "internal" }, 500);
  }
}
