import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { GET as apiGet, POST as apiPost, PUT as apiPut, PATCH as apiPatch, DELETE as apiDelete } from "@/app/api/v1/[...path]/route";
import { POST as mcpPost, GET as mcpGet, DELETE as mcpDelete } from "@/app/mcp/route";
import { getDb } from "@/db/client";
import { createAppPassword, createToken } from "@/server/services/tokens";

type Globals = { habitDb?: { $client: { close(): void } }; apiRequests?: Map<number, number[]>; wrongAppPasswords?: Map<string, unknown>; oauthClientsFetched?: Map<string, number> };

/** Call in beforeEach: an empty, migrated in-memory database and a clean rate limiter. */
export function freshDb() {
  const g = globalThis as unknown as Globals;
  process.env.DATABASE_PATH = ":memory:";
  g.habitDb?.$client.close();
  delete g.habitDb;
  g.apiRequests?.clear();
  g.wrongAppPasswords?.clear();
  g.oauthClientsFetched?.clear();
  getDb();
}

export function newToken(scope: "read" | "write", name = `${scope} token`): string {
  return createToken({ name, scope }).token;
}

export function newAppPassword(name = "iPhone"): string {
  return createAppPassword(name).password;
}

const handlers = { GET: apiGet, POST: apiPost, PUT: apiPut, PATCH: apiPatch, DELETE: apiDelete };

export async function rest(
  method: keyof typeof handlers,
  path: string,
  options: { token?: string; body?: unknown; rawBody?: string; headers?: Record<string, string> } = {},
) {
  const [pathname, query] = path.split("?");
  const segments = pathname.split("/").filter(Boolean);
  const headers: Record<string, string> = { ...options.headers };
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  const raw = options.rawBody ?? (options.body === undefined ? undefined : JSON.stringify(options.body));
  if (raw !== undefined) headers["content-type"] = "application/json";
  const request = new Request(`http://localhost:3000/api/v1${pathname}${query ? `?${query}` : ""}`, {
    method,
    headers,
    body: raw,
  });
  const response = await handlers[method](request, { params: Promise.resolve({ path: segments }) });
  const text = await response.text();
  let body: any = text; // eslint-disable-line @typescript-eslint/no-explicit-any
  try {
    body = JSON.parse(text);
  } catch {
    /* keep text */
  }
  return { status: response.status, headers: response.headers, body };
}

export async function mcpClient(token?: string) {
  const transport = new StreamableHTTPClientTransport(new URL("http://localhost:3000/mcp"), {
    requestInit: token ? { headers: { authorization: `Bearer ${token}` } } : undefined,
    fetch: async (input, init) => {
      const request = new Request(input as string | URL, init);
      if (request.method === "GET") return mcpGet();
      if (request.method === "DELETE") return mcpDelete();
      return mcpPost(request);
    },
  });
  const client = new Client({ name: "test", version: "1" });
  await client.connect(transport);
  return client;
}

export async function mcpRaw(method: "POST" | "GET" | "DELETE", headers: Record<string, string> = {}) {
  const request = new Request("http://localhost:3000/mcp", {
    method,
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: method === "POST" ? JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) : undefined,
  });
  if (method === "GET") return mcpGet();
  if (method === "DELETE") return mcpDelete();
  return mcpPost(request);
}
