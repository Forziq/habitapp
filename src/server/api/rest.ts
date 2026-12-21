import { z } from "zod";
import type { ApiToken } from "@/db/schema";
import { authenticate, errorResponse } from "@/server/auth/api-token";
import { invalid, ServiceError, type ServiceErrorCode } from "@/server/services/errors";
import { operations, type Operation } from "./operations";
import { reportError } from "@/server/report-error";

const STATUS: Record<ServiceErrorCode, number> = { invalid: 400, forbidden: 403, not_found: 404, conflict: 409 };

/** Path parameters if the path fits the operation's pattern, else null. */
function matchPath(pattern: string, segments: string[]): Record<string, string> | null {
  const parts = pattern.split("/").filter(Boolean);
  if (parts.length !== segments.length) return null;
  const params: Record<string, string> = {};
  for (const [i, part] of parts.entries()) {
    if (part.startsWith("{")) params[part.slice(1, -1)] = segments[i];
    else if (part !== segments[i]) return null;
  }
  return params;
}

/** URLs only carry text: turn it into the number or boolean the schema expects. */
function fromText(operation: Operation, values: Record<string, string>): Record<string, unknown> {
  const { properties = {} } = z.toJSONSchema(operation.input, { io: "input" });
  return Object.fromEntries(
    Object.entries(values).map(([key, text]) => {
      const property = properties[key];
      const type = typeof property === "object" ? property.type : undefined;
      if (type === "integer" && /^\d+$/.test(text)) return [key, Number(text)];
      if (type === "boolean" && (text === "true" || text === "false")) return [key, text === "true"];
      return [key, text];
    }),
  );
}

async function readBody(request: Request): Promise<object> {
  const text = await request.text();
  if (text.trim() === "") return {};
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw invalid("The body isn't valid JSON.");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw invalid("The body must be a JSON object.");
  return body;
}

async function run(operation: Operation, request: Request, params: Record<string, string>, token: ApiToken) {
  const given =
    operation.method === "GET" || operation.method === "DELETE"
      ? fromText(operation, Object.fromEntries(new URL(request.url).searchParams))
      : await readBody(request);
  return operation.call({ ...given, ...fromText(operation, params) }, { token, source: "api" });
}

/** Shortcuts and Siri ask for text/plain to get a sentence they can read out. */
function wantsText(request: Request): boolean {
  return /\btext\/plain\b/i.test(request.headers.get("accept") ?? "");
}

function textResponse(text: string, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "text/plain; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  return new Response(text, { ...init, headers });
}

/** An error as its message alone, so Siri says what went wrong. */
async function errorAsText(response: Response): Promise<Response> {
  const body = (await response.json()) as { error?: { message?: string } };
  return textResponse(body.error?.message ?? "Something went wrong.", { status: response.status, headers: response.headers });
}

/** Answers any /api/v1 request. segments: the path after /api/v1, split on "/". */
export async function handleRest(request: Request, segments: string[]): Promise<Response> {
  const response = await answer(request, segments);
  return wantsText(request) && !response.ok ? errorAsText(response) : response;
}

async function answer(request: Request, segments: string[]): Promise<Response> {
  const token = authenticate(request);
  if (token instanceof Response) return token;

  const matches = operations.flatMap((operation) => {
    const params = matchPath(operation.path, segments);
    return params ? [{ operation, params }] : [];
  });
  // A fixed path wins over one with a parameter: /trades/stats isn't the trade "stats".
  matches.sort((a, b) => Object.keys(a.params).length - Object.keys(b.params).length);
  if (matches.length === 0) return errorResponse(404, "not_found", "No such endpoint.");
  const match = matches.find((m) => m.operation.method === request.method);
  if (!match) {
    const allow = [...new Set(matches.map((m) => m.operation.method))].join(", ");
    return errorResponse(405, "method_not_allowed", `Use ${allow}.`, { Allow: allow });
  }

  try {
    const result = await run(match.operation, request, match.params, token);
    if (match.operation.say && wantsText(request)) return textResponse(match.operation.say(result));
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof ServiceError) return errorResponse(STATUS[error.code], error.code, error.message);
    reportError(`[api] ${match.operation.name} failed`, error);
    return errorResponse(500, "internal", "Something went wrong.");
  }
}
