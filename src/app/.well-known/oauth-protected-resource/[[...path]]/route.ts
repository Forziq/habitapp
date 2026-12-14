import { resourceMetadata } from "@/server/services/oauth";

export const dynamic = "force-dynamic";

/** Clients ask with the path of the MCP server behind it, or without. */
export async function GET(_request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
  const { path = ["mcp"] } = await params;
  if (path.join("/") !== "mcp") return new Response("Not found", { status: 404 });
  return Response.json(resourceMetadata());
}
