// The HTTP side of src/server/services/oauth.ts.
import { reportError } from "@/server/report-error";
import { OAuthError, type AuthorizeParams } from "./services/oauth";

const MAX_BODY_CHARS = 20_000;
const HEADERS = { "Cache-Control": "no-store", Pragma: "no-cache" };

export function oauthJson(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: HEADERS });
}

/** Reads a form body. A parameter given twice isn't allowed. */
export async function readForm(request: Request): Promise<AuthorizeParams> {
  const text = await request.text();
  const entries = [...new URLSearchParams(text.slice(0, MAX_BODY_CHARS + 1))];
  const params = Object.fromEntries(entries);
  if (text.length > MAX_BODY_CHARS || Object.keys(params).length !== entries.length) {
    throw new OAuthError("invalid_request", "The request is too long or repeats a parameter.");
  }
  return params;
}

export async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  try {
    return text.length > MAX_BODY_CHARS ? null : JSON.parse(text);
  } catch {
    return null;
  }
}

/** Runs an endpoint and turns an OAuthError into the reply the specs ask for. */
export async function oauthReply(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof OAuthError) {
      const status = { invalid_client: 401, temporarily_unavailable: 503 }[error.code as string] ?? 400;
      return oauthJson({ error: error.code, error_description: error.message }, status);
    }
    reportError("[oauth] failed", error);
    return oauthJson({ error: "server_error" }, 500);
  }
}
