import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CallToolRequestSchema, ErrorCode, McpError, type CallToolResult, type ImageContent, type TextContent } from "@modelcontextprotocol/sdk/types.js";
import type { ApiToken } from "@/db/schema";
import { authenticate, errorResponse } from "@/server/auth/api-token";
import { env } from "@/server/env";
import { readImages } from "@/server/media";
import { drawnOver } from "@/server/services/trading-shared";
import { ServiceError } from "@/server/services/errors";
import { ALL_SCOPES, resourceMetadataUrl, verifyAccessToken } from "@/server/services/oauth";
import { verifyToken } from "@/server/services/tokens";
import { operations, type Operation, type Picture } from "./operations";
import { reportError } from "@/server/report-error";

const INSTRUCTIONS =
  "The user's habit tracker and task planner. Dates are YYYY-MM-DD and times HH:MM, both in Europe/Dublin. The app's day can end after midnight, so get today's date from get_today before working out relative dates. Egor queues work for Claude (splitting tasks, sorting his inbox, reviewing trades, planned trades and trading days, reading money screenshots, drafting lessons, expanding ideas, describing perfumes, drawing the backgrounds of his titles' pages, designing pages): see list_ai_queue. What he writes about the books he reads is in get_reading_log; his films, shows, books and games are in list_media, and the themes and collections they belong to in list_collections: save_collection makes or changes a whole one. Any of those pages, or a tab of Media, can have a design of its own: get_page_design, then save_page_design. His perfumes, and how he wants one suggested, are in get_perfume_taste. Who he knows is found with search_people, several queries at once. His ideas, lessons and memories are found with search_brain. How a week or month went is in get_weekly_review and get_monthly_review, and a year's highlights in get_wrapped.";

/** Screenshots, photos and posters as image content, at most 1600 px. One with a caption has it in front, so it's never taken for another. */
async function imageContent(pictures: Picture[]): Promise<(ImageContent | TextContent)[]> {
  const named = pictures.map((one) => (typeof one === "string" ? { key: one, caption: null } : one));
  const keys = named.map(({ key }) => key);
  const loaded = await readImages(keys, drawnOver(keys));
  return loaded.flatMap((bytes, i) => {
    const { caption } = named[i];
    const words: TextContent[] = caption === null ? [] : [{ type: "text", text: bytes ? caption : `${caption} it couldn't be loaded.` }];
    return bytes ? [...words, { type: "image" as const, data: bytes.toString("base64"), mimeType: "image/webp" }] : words;
  });
}

async function callTool(operation: Operation, input: unknown, token: ApiToken): Promise<CallToolResult> {
  try {
    const result = await operation.call(input, { token, source: "mcp" });
    const images = await imageContent(operation.images?.(result) ?? []);
    return { content: [{ type: "text", text: JSON.stringify(result) }, ...images] };
  } catch (error) {
    if (!(error instanceof ServiceError)) reportError(`[mcp] ${operation.name} failed`, error);
    const message = error instanceof ServiceError ? error.message : "Something went wrong.";
    return { isError: true, content: [{ type: "text", text: message }] };
  }
}

/** A server with the tools this token may use. */
function serverFor(token: ApiToken): McpServer {
  const server = new McpServer({ name: "habit", title: "Habit", version: "1.0.0" }, { instructions: INSTRUCTIONS });
  const allowed = operations.filter((operation) => operation.scope === "read" || token.scope === "write");
  for (const operation of allowed) {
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
  // Calls skip the SDK's own parsing: operations parse their input, and times and money can't be parsed twice.
  server.server.setRequestHandler(CallToolRequestSchema, ({ params }) => {
    const operation = allowed.find(({ name }) => name === params.name);
    if (!operation) throw new McpError(ErrorCode.InvalidParams, `Tool ${params.name} not found`);
    return callTool(operation, params.arguments ?? {}, token);
  });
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
