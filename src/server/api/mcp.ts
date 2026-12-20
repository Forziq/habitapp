import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { ApiToken } from "@/db/schema";
import { authenticate, errorResponse } from "@/server/auth/api-token";
import { env } from "@/server/env";
import { ServiceError } from "@/server/services/errors";
import { ALL_SCOPES, resourceMetadataUrl, verifyAccessToken } from "@/server/services/oauth";
import { verifyToken } from "@/server/services/tokens";
import { operations, type Operation } from "./operations";
import { reportError } from "@/server/report-error";

const INSTRUCTIONS =
  "The user's habit tracker and task planner. Dates are YYYY-MM-DD and times HH:MM, both in Europe/Dublin. The app's day can end after midnight, so get today's date from get_today before working out relative dates. Egor queues work for Claude (splitting tasks, sorting his inbox): see list_ai_queue.";

function callTool(operation: Operation, input: unknown, token: ApiToken): CallToolResult {
  try {
    const result = operation.call(input, { token, source: "mcp" });
    return { content: [{ type: "text", text: JSON.stringify(result) }] };
  } catch (error) {
    if (!(error instanceof ServiceError)) reportError(`[mcp] ${operation.name} failed`, error);
    const message = error instanceof ServiceError ? error.message : "Something went wrong.";
    return { isError: true, content: [{ type: "text", text: message }] };
  }
}

/** A server with the tools this token may use. */
function serverFor(token: ApiToken): McpServer {
  const server = new McpServer({ name: "habit", title: "Habit", version: "1.0.0" }, { instructions: INSTRUCTIONS });
  for (const operation of operations) {
    if (operation.scope === "write" && token.scope !== "write") continue;
    server.registerTool(
      operation.name,
      {
        title: operation.title,
        description: operation.description,
        inputSchema: operation.input,
        annotations: {
          readOnlyHint: operation.scope === "read",
          destructiveHint: operation.destructive ?? false,
          idempotentHint: operation.scope === "read" || (operation.idempotent ?? false),
          openWorldHint: false,
        },
      },
      (input: unknown) => callTool(operation, input, token),
    );
  }
  return server;
}

/** Tells an app without a working token where to find out how to sign in. */
function challenge(wrongToken: boolean): string {
  return `Bearer ${wrongToken ? 'error="invalid_token", ' : ""}resource_metadata="${resourceMetadataUrl()}", scope="${ALL_SCOPES}"`;
}

/** Answers one MCP request. Stateless: nothing is kept between requests. */
export async function handleMcp(request: Request): Promise<Response> {
  // Browsers always send Origin on a POST. Only this site's own pages may call from one.
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(env.appUrl).origin) return errorResponse(403, "forbidden", "Origin not allowed.");

  const token = authenticate(request, { verify: (raw) => verifyToken(raw) ?? verifyAccessToken(raw), challenge });
  if (token instanceof Response) return token;
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  await serverFor(token).connect(transport);
  return transport.handleRequest(request);
}
